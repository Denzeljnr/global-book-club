import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { db, disconnectDb } from '@/server/db';
import { parseEnv, resetEnvCache } from '@/server/env';
import { BUCKET, ensureBucket } from '@/server/adapters/storage';
import { connectionOptions, databaseUrlProblems } from '@/server/database-url';
import { attachFile, deleteBook } from '@/server/services/books';
import { startCycle } from '@/server/services/cycles';
import { seedBooks } from '@/server/seed';
import { GET as fileRoute } from '@/app/api/books/[bookId]/file/route';
import { POST as startUploadRoute } from '@/app/api/admin/uploads/route';
import { POST as finishRoute } from '@/app/api/admin/uploads/[uploadId]/finish/route';
import { GET as realtimeRoute } from '@/app/api/groups/[groupId]/realtime/route';
import { backup, restore } from '../../scripts/backup-lib';
import { checks } from '../../scripts/production-checks';
import { NO_ENV_FILES, run } from '../../scripts/run';
import { startFakeSupabase, FAKE_KEYS } from '../fake-supabase';
import { createBooks, createMember, cookieFor, params, request, resetDatabase } from '../helpers';
import { pdf } from '../fixtures';

let fake: Awaited<ReturnType<typeof startFakeSupabase>>;
let folder: string;

const useSupabase = (on: boolean) => {
  Object.assign(process.env, {
    SUPABASE_URL: on ? fake.url : '',
    SUPABASE_PUBLISHABLE_KEY: on ? FAKE_KEYS.publishable : '',
    SUPABASE_SECRET_KEY: on ? FAKE_KEYS.secret : '',
  });
  resetEnvCache();
};

beforeAll(async () => {
  fake = await startFakeSupabase();
});
beforeEach(async () => {
  await resetDatabase();
  fake.objects.clear();
  fake.buckets.clear();
  fake.requests.length = 0;
  useSupabase(true);
  await ensureBucket();
  folder = await mkdtemp(path.join(os.tmpdir(), 'gbc-backup-'));
});
afterEach(async () => {
  useSupabase(false);
  await rm(folder, { recursive: true, force: true });
});
afterAll(async () => {
  await fake.stop();
  await disconnectDb();
});

async function shareable() {
  const [book] = await createBooks('mystery', 1);
  return db().book.update({ where: { id: book!.id }, data: { rightsBasis: 'public_domain' } });
}
const stored = () => [...fake.objects.keys()];

describe('private schema', () => {
  it('keeps every table out of the Data API schemas, with RLS, no policies and no API privileges', async () => {
    const inPublic = await db().$queryRaw<{ name: string }[]>`
      SELECT tablename::text AS name FROM pg_tables WHERE schemaname = 'public'`;
    expect(inPublic.map((t) => t.name)).toEqual(['_prisma_migrations']);
    const unsafe = await db().$queryRaw<{ name: string }[]>`
      SELECT n.nspname || '.' || c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname IN ('app', 'public') AND c.relkind = 'r' AND (
        NOT c.relrowsecurity
        OR EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid)
        OR has_table_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE, DELETE')
        OR has_table_privilege('authenticated', c.oid, 'SELECT, INSERT, UPDATE, DELETE'))`;
    expect(unsafe).toEqual([]);
    const [access] = await db().$queryRaw<{ anon: boolean; authenticated: boolean }[]>`
      SELECT has_schema_privilege('anon', 'app', 'USAGE') AS anon,
             has_schema_privilege('authenticated', 'app', 'USAGE') AS authenticated`;
    expect(access).toEqual({ anon: false, authenticated: false });
  });
});

describe('book files in Supabase Storage', () => {
  it('creates the bucket private with the 15 MB limit', () => {
    expect(fake.buckets.get(BUCKET)).toEqual({ public: false, fileSizeLimit: 15 * 1024 * 1024 });
  });

  it('takes an upload on a signed address, checks it, and stores it outside the database', async () => {
    const admin = await createMember({ role: 'admin' });
    const cookie = await cookieFor(admin);
    const book = await shareable();
    const upload = async (bytes: Buffer) => {
      const started = await startUploadRoute(
        request('POST', '/x', { cookie, body: { filename: 'b.pdf', size: bytes.length, rightsConfirmed: true } }),
      );
      const target = (await started.json()) as { uploadId: string; url: string; headers: Record<string, string> };
      expect(target.url).toMatch(new RegExp(`^${fake.url}/storage/v1/object/upload/sign/.+token=`));
      expect(JSON.stringify(target)).not.toContain(FAKE_KEYS.secret);
      // What the admin's browser does.
      expect((await fetch(target.url, { method: 'PUT', headers: target.headers, body: new Uint8Array(bytes) })).ok).toBe(true);
      return finishRoute(request('POST', '/x', { cookie, body: { bookId: book.id } }), params({ uploadId: target.uploadId }));
    };

    expect((await upload(Buffer.from('not a pdf'))).status).toBe(400);
    expect(stored()).toEqual([]);

    expect((await upload(pdf(2))).status).toBe(200);
    const row = await db().bookFile.findUniqueOrThrow({ where: { bookId: book.id } });
    expect(row.bytes).toBeNull();
    expect(stored()).toEqual([`${BUCKET}/${row.storagePath}`]);
    expect(fake.objects.get(stored()[0]!)!.type).toBe('application/pdf');

    // Replacing removes the old object; deleting the book removes the new one.
    expect((await upload(pdf(3))).status).toBe(200);
    expect(stored()).toHaveLength(1);
    expect(stored()[0]).not.toContain(row.storagePath);
    await deleteBook(admin.id, book.id);
    expect(stored()).toEqual([]);
  });

  it('signs a short-lived download only after the access check', async () => {
    const book = await shareable();
    await attachFile(book.id, pdf(1), 'b.pdf');
    const owner = await createMember({ genres: ['mystery'] });
    await startCycle();
    const get = async (cookie: string, query = '') =>
      fileRoute(request('GET', `/api/books/${book.id}/file${query}`, { cookie }), params({ bookId: book.id }));
    const signings = () => fake.requests.filter((r) => r.startsWith('POST /storage/v1/object/sign/')).length;

    expect((await get(await cookieFor(await createMember()))).status).toBe(404);
    expect(signings()).toBe(0);

    const download = await get(await cookieFor(owner));
    expect(download.status).toBe(302);
    const file = await fetch(download.headers.get('location')!);
    expect(file.headers.get('content-disposition')).toBe('attachment; filename="mystery-1.pdf"');
    expect(Buffer.from(await file.arrayBuffer()).equals(pdf(1))).toBe(true);
    const view = await get(await cookieFor(owner), '?view=1');
    expect(view.headers.get('location')).not.toContain('download=');
  });

  it('seeds the starter books into the bucket', async () => {
    expect((await seedBooks()).files).toBe(24);
    expect(stored()).toHaveLength(24);
    expect(await db().bookFile.count({ where: { bytes: null } })).toBe(24);
  });
});

describe('keys', () => {
  it('never gives a browser the secret key', async () => {
    const member = await createMember({ genres: ['mystery'] });
    await createBooks('mystery', 1);
    await startCycle();
    const groupId = (await db().group.findFirstOrThrow()).id;
    const response = await realtimeRoute(request('GET', '/x', { cookie: await cookieFor(member) }), params({ groupId }));
    const text = await response.text();
    expect(text).toContain(FAKE_KEYS.publishable);
    expect(text).not.toContain(FAKE_KEYS.secret);
  });

  it('refuses a secret key where the publishable key belongs', () => {
    const base = { DATABASE_URL: 'postgresql://x', JWT_SECRET: 'x'.repeat(40), CRON_SECRET: 'y'.repeat(40) };
    const jwt = `a.${Buffer.from('{"role":"service_role"}').toString('base64url')}.b`;
    for (const key of ['sb_secret_abc', jwt]) {
      expect(() => parseEnv({ ...base, SUPABASE_PUBLISHABLE_KEY: key })).toThrow(/secret key/);
    }
  });
});

describe('hosted database settings', () => {
  const pooler = (port: number) => `postgresql://postgres.ref:pw@aws-0-eu-west-2.pooler.supabase.com:${port}/postgres`;

  it('wants the two poolers and refuses the IPv6 direct connection', () => {
    expect(databaseUrlProblems(pooler(6543), pooler(5432))).toEqual([]);
    expect(databaseUrlProblems(pooler(5432), pooler(6543))).toHaveLength(2);
    const direct = 'postgresql://postgres:pw@db.ref.supabase.co:5432/postgres';
    expect(databaseUrlProblems(direct, direct).join()).toMatch(/IPv6/);
    expect(connectionOptions('postgresql://localhost/x')).toEqual({ connectionString: 'postgresql://localhost/x' });
  });

  it('verifies the server when the Supabase certificate is there', async () => {
    const { writeFile } = await import('node:fs/promises');
    const certificate = path.join(folder, 'ca.crt');
    const address = `${pooler(6543)}?sslmode=require&sslrootcert=other`;
    expect(() => connectionOptions(address, certificate)).toThrow(/supabase-ca\.crt is missing/);
    process.env.DATABASE_TLS_UNVERIFIED = '1';
    try {
      expect(connectionOptions(address, certificate)).toEqual({ connectionString: pooler(6543), ssl: { rejectUnauthorized: false } });
    } finally {
      delete process.env.DATABASE_TLS_UNVERIFIED;
    }
    await writeFile(certificate, 'CERT');
    expect(connectionOptions(address, certificate)).toEqual({ connectionString: pooler(6543), ssl: { ca: 'CERT', rejectUnauthorized: true } });
  });

  it('never migrates or seeds from a preview build', async () => {
    const env = { ...process.env, VERCEL: '1', VERCEL_ENV: 'preview', DATABASE_URL: 'postgresql://u:p@127.0.0.1:1/x', DIRECT_URL: '' };
    expect(await run('tsx', ['scripts/deploy-database.ts'], env)).toBe(0);
  });

  it('stops Next.js from reading .env.production.local', async () => {
    const require = createRequire(import.meta.url);
    const { writeFile } = await import('node:fs/promises');
    await writeFile(path.join(folder, '.env.production.local'), 'GBC_CANARY=leaked\n');
    const script = path.join(folder, 'load.cjs');
    await writeFile(script, `require(${JSON.stringify(require.resolve('@next/env', { paths: [require.resolve('next')] }))}).loadEnvConfig(${JSON.stringify(folder)}, false); console.log(process.env.GBC_CANARY ?? 'not loaded');`);
    const { execFileSync } = await import('node:child_process');
    const clean = { ...process.env, NODE_ENV: 'production' } as NodeJS.ProcessEnv;
    delete clean.__NEXT_PROCESSED_ENV;
    const load = (env: NodeJS.ProcessEnv) => execFileSync(process.execPath, [script], { env, encoding: 'utf8' }).trim();
    expect(load(clean)).toContain('leaked'); // the risk is real
    expect(load({ ...clean, ...NO_ENV_FILES })).toContain('not loaded');
  });
});

describe('production checks', () => {
  it('all pass against a correctly set up project', async () => {
    await attachFile((await shareable()).id, pdf(1), 'b.pdf');
    const direct = { connectionString: process.env.DATABASE_URL! };
    for (const [name, check] of checks({ db, runId: 'run', direct })) await expect(check(), name).resolves.toBeUndefined();
    expect(stored()).toHaveLength(1);
  });
});

describe('backup and restore', () => {
  async function fill() {
    const book = await shareable();
    await attachFile(book.id, pdf(2), 'b.pdf');
    const member = await createMember({ genres: ['mystery'], name: 'Zoë "Z" O\'Neil' });
    await startCycle();
    const group = await db().group.findFirstOrThrow();
    await db().message.create({ data: { groupId: group.id, userId: member.id, content: 'line one\nline two 📚', clientId: 'c' } });
    return { book };
  }
  const snapshot = async () => ({
    users: await db().user.findMany({ orderBy: { id: 'asc' } }),
    preferences: await db().preference.findMany({ include: { genres: { orderBy: { id: 'asc' } } } }),
    messages: await db().message.findMany(),
    groups: await db().group.findMany(),
    chapters: await db().bookChapter.count(),
    files: await db().bookFile.findMany(),
  });
  const connection = () => ({ connectionString: process.env.DATABASE_URL! });

  it('brings back every row and stored file', async () => {
    await fill();
    const before = await snapshot();
    const objects = new Map(fake.objects);
    const manifest = await backup(connection(), folder);
    expect(manifest.files).toHaveLength(1);

    await resetDatabase();
    fake.objects.clear();
    fake.buckets.clear();
    await restore(connection(), folder);
    expect(await snapshot()).toEqual(before);
    expect(fake.objects).toEqual(objects);
  });

  it('puts files into the database when restoring where there is no Storage', async () => {
    const { book } = await fill();
    await backup(connection(), folder);
    await resetDatabase();
    useSupabase(false);
    await restore(connection(), folder);
    const file = await db().bookFile.findUniqueOrThrow({ where: { bookId: book.id } });
    expect(file.storagePath).toBeNull();
    expect(Buffer.from(file.bytes!).equals(pdf(2))).toBe(true);
  });

  it('changes nothing when the backup is damaged', async () => {
    await fill();
    const manifest = await backup(connection(), folder);
    const { writeFile, readFile } = await import('node:fs/promises');
    manifest.tables.User! += 1;
    await writeFile(path.join(folder, 'manifest.json'), JSON.stringify(manifest));
    const before = await snapshot();
    await expect(restore(connection(), folder)).rejects.toThrow(/expected/);
    expect(await snapshot()).toEqual(before);
    expect(await readFile(path.join(folder, 'manifest.json'), 'utf8')).toContain('tables');
  });
});
