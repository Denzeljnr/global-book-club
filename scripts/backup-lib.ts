// Backs up and restores the app's database rows and stored files, without pg_dump.
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip, createGzip } from 'node:zlib';
import { Client, type ClientConfig } from 'pg';
import { ensureBucket, getObject, putObject, usesStorage } from '@/server/adapters/storage';
import { MIME } from '@/server/books/mime';

type Manifest = { version: 1; createdAt: string; migrations: string[]; tables: Record<string, number>; files: string[] };

const PAGE = 100;

async function connect(config: ClientConfig) {
  const client = new Client(config);
  await client.connect();
  return client;
}

const names = async (client: Client, sql: string) => (await client.query<{ name: string }>(sql)).rows.map((r) => r.name);
const appTables = (client: Client) => names(client, `SELECT tablename AS name FROM pg_tables WHERE schemaname = 'app' ORDER BY 1`);
const appliedMigrations = (client: Client) =>
  names(client, `SELECT migration_name AS name FROM public._prisma_migrations WHERE finished_at IS NOT NULL ORDER BY 1`);
const table = (client: Client, name: string) => `app.${client.escapeIdentifier(name)}`;

/** Where a stored file goes inside a backup. Refuses paths that would leave the folder. */
function fileIn(directory: string, storagePath: string): string {
  const root = path.resolve(directory, 'files');
  const target = path.resolve(root, storagePath);
  if (!target.startsWith(root + path.sep)) throw new Error(`Unsafe file path in backup: ${storagePath}`);
  return target;
}

export async function backup(config: ClientConfig, directory: string): Promise<Manifest> {
  // Personal data: readable only by its owner (on Windows the folder's own permissions apply).
  await mkdir(path.join(directory, 'tables'), { recursive: true, mode: 0o700 });
  const client = await connect(config);
  try {
    // One snapshot, so the tables agree with each other even while the site is in use.
    await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const manifest: Manifest = {
      version: 1,
      createdAt: new Date().toISOString(),
      migrations: await appliedMigrations(client),
      tables: {},
      files: [],
    };
    for (const name of await appTables(client)) {
      let count = 0;
      async function* rows() {
        for (;;) {
          const page = await client.query<{ row: string }>(
            `SELECT to_jsonb(t)::text AS row FROM ${table(client, name)} t ORDER BY t.ctid LIMIT ${PAGE} OFFSET ${count}`,
          );
          count += page.rows.length;
          for (const { row } of page.rows) yield `${row}\n`;
          if (page.rows.length < PAGE) return;
        }
      }
      await pipeline(Readable.from(rows()), createGzip(), createWriteStream(path.join(directory, 'tables', `${name}.jsonl.gz`), { mode: 0o600 }));
      manifest.tables[name] = count;
    }
    manifest.files = await names(client, `SELECT "storagePath" AS name FROM app."BookFile" WHERE "storagePath" IS NOT NULL`);
    await client.query('COMMIT');
    if (manifest.files.length && !usesStorage()) {
      throw new Error('The database refers to files in Supabase Storage. Set SUPABASE_URL and SUPABASE_SECRET_KEY.');
    }
    for (const storagePath of manifest.files) {
      const bytes = await getObject(storagePath);
      if (!bytes) throw new Error(`Missing from storage: ${storagePath}`);
      const target = fileIn(directory, storagePath);
      await mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
      await writeFile(target, bytes, { mode: 0o600 });
    }
    // Written last: a folder with a manifest is a complete backup.
    await writeFile(path.join(directory, 'manifest.json'), JSON.stringify(manifest, null, 2), { mode: 0o600 });
    return manifest;
  } finally {
    await client.end();
  }
}

/** Parents before children, worked out from the foreign keys. */
async function insertOrder(client: Client): Promise<string[]> {
  const links = (
    await client.query<{ child: string; parent: string }>(
      `SELECT c.relname AS child, p.relname AS parent FROM pg_constraint k
       JOIN pg_class c ON c.oid = k.conrelid JOIN pg_class p ON p.oid = k.confrelid
       WHERE k.contype = 'f' AND k.connamespace = 'app'::regnamespace AND c.oid <> p.oid`,
    )
  ).rows;
  const order: string[] = [];
  let waiting = await appTables(client);
  while (waiting.length) {
    const ready = waiting.filter((t) => !links.some((l) => l.child === t && waiting.includes(l.parent)));
    if (!ready.length) throw new Error('The tables refer to each other in a circle.');
    order.push(...ready);
    waiting = waiting.filter((t) => !ready.includes(t));
  }
  return order;
}

/** Replaces everything in a migrated database with the backup's contents. */
export async function restore(config: ClientConfig, directory: string): Promise<Manifest> {
  const manifest = JSON.parse(await readFile(path.join(directory, 'manifest.json'), 'utf8')) as Manifest;
  const client = await connect(config);
  try {
    const applied = await appliedMigrations(client);
    const newer = manifest.migrations.filter((m) => !applied.includes(m));
    if (newer.length) throw new Error(`The backup is from a newer version of the app (${newer.join(', ')}).`);

    // Files first, so that restored rows never point at something missing.
    if (manifest.files.length && usesStorage()) {
      await ensureBucket();
      for (const storagePath of manifest.files) {
        const type = MIME[path.extname(storagePath).slice(1) as keyof typeof MIME] ?? 'application/octet-stream';
        await putObject(storagePath, await readFile(fileIn(directory, storagePath)), type);
      }
    }

    await client.query('BEGIN');
    const order = await insertOrder(client);
    await client.query(`TRUNCATE ${order.map((t) => table(client, t)).join(', ')} CASCADE`);
    for (const name of order) {
      if (!(name in manifest.tables)) continue;
      let batch: string[] = [];
      let count = 0;
      const insert = async () => {
        if (!batch.length) return;
        // Only the columns the backup has, so that columns added since then take their defaults.
        const columns = Object.keys(JSON.parse(batch[0]!) as object).map((c) => client.escapeIdentifier(c)).join(', ');
        await client.query(
          `INSERT INTO ${table(client, name)} (${columns})
           SELECT ${columns} FROM jsonb_populate_recordset(NULL::${table(client, name)}, $1::jsonb)`,
          [`[${batch.join(',')}]`],
        );
        count += batch.length;
        batch = [];
      };
      const input = createReadStream(path.join(directory, 'tables', `${name}.jsonl.gz`)).pipe(createGunzip());
      for await (const line of createInterface({ input, crlfDelay: Infinity })) {
        let row = line;
        // Without Supabase, file contents go back into the database.
        if (name === 'BookFile' && !usesStorage()) {
          const file = JSON.parse(line) as { storagePath: string | null; bytes: string | null };
          if (file.storagePath) {
            file.bytes = `\\x${(await readFile(fileIn(directory, file.storagePath))).toString('hex')}`;
            file.storagePath = null;
            row = JSON.stringify(file);
          }
        }
        batch.push(row);
        if (batch.length >= PAGE) await insert();
      }
      await insert();
      if (count !== manifest.tables[name]) throw new Error(`${name}: expected ${manifest.tables[name]} rows, found ${count}`);
    }
    await client.query('COMMIT');
    return manifest;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    await client.end();
  }
}
