import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, Prisma } from '@/generated/prisma/client';
import { env } from './env';
import { connectionOptions } from './database-url';

// Only failures to connect: retrying after a dropped connection could repeat a write that happened.
const CONNECTION_ERRORS = /ECONNREFUSED|timeout exceeded when trying to connect|connection timeout|Can't reach database/i;

function create() {
  const adapter = new PrismaPg({
    ...connectionOptions(env().DATABASE_URL),
    max: env().DB_POOL_MAX,
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 10_000,
  });
  // A hosted database that is waking up can refuse the first connection.
  return new PrismaClient({ adapter, transactionOptions: { maxWait: 15_000, timeout: 60_000 } }).$extends({
    query: {
      async $allOperations({ args, query }) {
        for (let attempt = 1; ; attempt++) {
          try {
            return await query(args);
          } catch (error) {
            const message = error instanceof Error ? error.message : '';
            if (attempt >= 3 || !CONNECTION_ERRORS.test(message)) throw error;
            await new Promise((resolve) => setTimeout(resolve, attempt * 500));
          }
        }
      },
    },
  });
}

export type Db = ReturnType<typeof create>;
export type Tx = Omit<Db, '$transaction' | '$connect' | '$disconnect' | '$extends' | '$on' | '$use'>;

const store = globalThis as unknown as { gbcDb?: Db };

export function db(): Db {
  return (store.gbcDb ??= create());
}

export async function disconnectDb(): Promise<void> {
  await store.gbcDb?.$disconnect();
  store.gbcDb = undefined;
}

export function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}
