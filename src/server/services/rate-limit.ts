import { db } from '../db';
import { AppError } from '../errors';

/** Fixed-window limit kept in the database, so it works across serverless instances. */
export async function rateLimit(key: string, limit: number, windowSeconds: number): Promise<void> {
  const now = new Date();
  const expired = new Date(now.getTime() - windowSeconds * 1000);
  // Prisma stores timestamps as UTC in "timestamp without time zone" columns.
  const rows = await db().$queryRaw<{ count: number }[]>`
    INSERT INTO app."RateLimit" ("key", "count", "windowStart") VALUES (${key}, 1, ${now}::timestamp)
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE WHEN "RateLimit"."windowStart" <= ${expired}::timestamp THEN 1 ELSE "RateLimit"."count" + 1 END,
      "windowStart" = CASE WHEN "RateLimit"."windowStart" <= ${expired}::timestamp THEN ${now}::timestamp ELSE "RateLimit"."windowStart" END
    RETURNING "count"`;
  if ((rows[0]?.count ?? 0) > limit) {
    throw new AppError(429, 'Too many attempts. Please wait a little and try again.', 'rate_limited');
  }
  if (Math.random() < 0.01) {
    await db().rateLimit.deleteMany({ where: { windowStart: { lt: new Date(now.getTime() - 86_400_000) } } });
  }
}
