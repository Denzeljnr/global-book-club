import { createHmac } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { env } from '../env';
import { db } from '../db';
import { logError } from '../log';

/**
 * Live updates carry an event type and a message id, nothing else. Clients then fetch messages over
 * the REST API, where membership is checked, so no text or names travel through a realtime channel.
 */
export type Signal = { type: 'message.created' | 'message.deleted'; id: string } | { type: 'group.archived' };

export interface Realtime {
  publish(groupId: string, signal: Signal): Promise<void>;
  client(groupId: string, epoch?: number): { driver: 'sse' } | { driver: 'supabase'; url: string; key: string; topic: string };
}

const store = globalThis as unknown as { gbcBus?: EventEmitter };
export const bus = (store.gbcBus ??= new EventEmitter().setMaxListeners(0));

/** A club's channel name changes when someone loses access, so they can no longer listen in. */
export const topicFor = (groupId: string, epoch = 0) =>
  `group-${createHmac('sha256', env().JWT_SECRET).update(epoch ? `${groupId}:${epoch}` : groupId).digest('hex').slice(0, 40)}`;

async function epochOf(groupId: string): Promise<number> {
  const group = await db().group.findUnique({
    where: { id: groupId },
    select: { cycle: { select: { club: { select: { realtimeEpoch: true } } } } },
  });
  return group?.cycle.club?.realtimeEpoch ?? 0;
}

const local: Realtime = {
  async publish(groupId, signal) {
    bus.emit(groupId, signal);
  },
  client: () => ({ driver: 'sse' }),
};

const supabase: Realtime = {
  async publish(groupId, { type, ...payload }) {
    try {
      const response = await fetch(`${env().SUPABASE_URL}/realtime/v1/api/broadcast`, {
        method: 'POST',
        headers: { apikey: env().SUPABASE_SECRET_KEY!, 'content-type': 'application/json' },
        body: JSON.stringify({ messages: [{ topic: topicFor(groupId, await epochOf(groupId)), event: type, payload }] }),
        signal: AbortSignal.timeout(4000),
      });
      if (!response.ok) throw new Error(`Realtime answered ${response.status}`);
    } catch (error) {
      // The message is already saved; clients also poll, so a lost signal only delays it.
      logError('realtime publish', error);
    }
  },
  client: (groupId, epoch) => ({
    driver: 'supabase',
    url: env().SUPABASE_URL!,
    key: env().SUPABASE_PUBLISHABLE_KEY!,
    topic: topicFor(groupId, epoch),
  }),
};

export function realtime(): Realtime {
  const { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, SUPABASE_SECRET_KEY } = env();
  return SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY && SUPABASE_SECRET_KEY ? supabase : local;
}
