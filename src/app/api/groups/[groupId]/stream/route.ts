import { z } from 'zod';
import { route } from '@/server/http';
import { requireGroup } from '@/server/services/access';
import { bus, type Signal } from '@/server/adapters/realtime';
import { readCookie, SESSION_COOKIE, userFromToken } from '@/server/auth/session';

export const dynamic = 'force-dynamic';
const HEARTBEAT_MS = 20_000;

/** Local live updates (Server-Sent Events). In production Supabase Realtime is used instead. */
export const GET = route({ access: 'member' }, async ({ request, params, user }) => {
  const group = await requireGroup(user, z.uuid().parse(params.groupId));
  const token = readCookie(request.headers.get('cookie'), SESSION_COOKIE);
  const encoder = new TextEncoder();
  let close = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (text: string) => controller.enqueue(encoder.encode(text));
      // The same thing Supabase Realtime carries in production: an event type and a message id.
      // Access is checked again each time, so someone removed from a club hears nothing more.
      const changed = async (signal: Signal) => {
        const allowed = await requireGroup(user, group.id).then(() => true, () => false);
        if (!allowed) close();
        else if (!closed) send(`data: ${JSON.stringify(signal)}\n\n`);
      };
      // Suspension or a password change ends an open connection at the next heartbeat.
      const heartbeat = setInterval(async () => {
        if (await userFromToken(token).catch(() => null)) send(': keep-alive\n\n');
        else close();
      }, HEARTBEAT_MS);
      let closed = false;
      close = () => {
        if (closed) return;
        closed = true;
        clearInterval(heartbeat);
        bus.off(group.id, changed);
        try {
          controller.close();
        } catch {
          // Already closed by the client.
        }
      };
      bus.on(group.id, changed);
      request.signal.addEventListener('abort', close);
      send('retry: 2000\n\n');
    },
    cancel: () => close(),
  });
  return new Response(stream, {
    headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' },
  });
});
