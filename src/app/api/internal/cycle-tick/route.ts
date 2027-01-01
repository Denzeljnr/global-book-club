import { timingSafeEqual } from 'node:crypto';
import { env } from '@/server/env';
import { logError } from '@/server/log';
import { ensureCycleIsCurrent } from '@/server/services/cycles';
import { ensureClubReads } from '@/server/services/club-reads';

function authorised(request: Request): boolean {
  const given = Buffer.from(request.headers.get('authorization') ?? '');
  const wanted = Buffer.from(`Bearer ${env().CRON_SECRET}`);
  return given.length === wanted.length && timingSafeEqual(given, wanted);
}

// No origin check: this is called by schedulers, not browsers, and needs the secret.
async function tick(request: Request) {
  if (!authorised(request)) return Response.json({ error: 'Not allowed.' }, { status: 401 });
  try {
    const result = await ensureCycleIsCurrent();
    await ensureClubReads();
    return Response.json({ result });
  } catch (error) {
    logError('cycle tick', error);
    return Response.json({ error: 'The cycle could not be updated.' }, { status: 500 });
  }
}

export const dynamic = 'force-dynamic';
export const GET = tick; // Vercel Cron
export const POST = tick; // GitHub Actions
