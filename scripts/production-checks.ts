// The tests run by setup:production.
import { RealtimeClient } from '@supabase/realtime-js';
import { Client, type ClientConfig } from 'pg';
import { realtime } from '@/server/adapters/realtime';
import { BUCKET, getObject, putObject, removeObjects, signedDownload } from '@/server/adapters/storage';
import { env } from '@/server/env';
import type { db as database } from '@/server/db';

type Check = [string, () => Promise<void>];

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

export function checks({ db, runId, direct }: { db: typeof database; runId: string; direct: ClientConfig }): Check[] {
  const url = env().SUPABASE_URL!.replace(/\/$/, '');
  const publishable = env().SUPABASE_PUBLISHABLE_KEY!;
  const publicHeaders = { apikey: publishable };
  const path = `setup-check/${runId}.txt`;

  async function query<T extends object>(sql: string): Promise<T[]> {
    const client = new Client(direct);
    await client.connect();
    try {
      return (await client.query<T>(sql)).rows;
    } finally {
      await client.end();
    }
  }
  const tables = () =>
    query<{ schema: string; name: string }>(
      `SELECT schemaname AS schema, tablename AS name FROM pg_tables WHERE schemaname IN ('app', 'public')`,
    );

  return [
    ['database through the transaction pooler', async () => {
      assert((await db().book.count()) > 0, 'no books found');
    }],
    ['row level security on every table, with no policies or API privileges', async () => {
      const open = await query<{ name: string }>(
        `SELECT n.nspname || '.' || c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname IN ('app', 'public') AND c.relkind = 'r' AND (
           NOT c.relrowsecurity
           OR EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid)
           OR EXISTS (SELECT 1 FROM pg_roles r WHERE r.rolname IN ('anon', 'authenticated')
                      AND has_schema_privilege(r.rolname, n.oid, 'USAGE')
                      AND has_table_privilege(r.rolname, c.oid, 'SELECT, INSERT, UPDATE, DELETE')))`,
      );
      assert(!open.length, `not locked down: ${open.map((t) => t.name).join(', ')}`);
    }],
    ['the public key cannot read any table', async () => {
      for (const { schema, name } of await tables()) {
        const response = await fetch(`${url}/rest/v1/${encodeURIComponent(name)}?select=*&limit=1`, {
          headers: { ...publicHeaders, 'Accept-Profile': schema },
          signal: AbortSignal.timeout(10_000),
        });
        assert(!response.ok, `${schema}.${name} answered ${response.status}`);
      }
    }],
    ['private file storage', async () => {
      const content = Buffer.from(`setup check ${runId}`);
      await putObject(path, content, 'text/plain');
      try {
        assert((await getObject(path))?.equals(content), 'the file did not come back unchanged');
        const signed = await fetch(await signedDownload(path), { signal: AbortSignal.timeout(10_000) });
        assert(signed.ok && (await signed.text()) === content.toString(), 'the signed address did not work');
        for (const address of [`${url}/storage/v1/object/public/${BUCKET}/${path}`, `${url}/storage/v1/object/${BUCKET}/${path}`]) {
          const open = await fetch(address, { headers: publicHeaders, signal: AbortSignal.timeout(10_000) });
          assert(!open.ok, 'the file can be read without permission');
        }
      } finally {
        await removeObjects([path]);
      }
    }],
    ['live signals', async () => {
      const group = `setup-check-${runId}`;
      const source = realtime().client(group);
      assert(source.driver === 'supabase', 'Supabase settings are incomplete');
      const client = new RealtimeClient(`${url.replace(/^http/, 'ws')}/realtime/v1`, { params: { apikey: source.key } });
      let timer: NodeJS.Timeout | undefined;
      let resend: NodeJS.Timeout | undefined;
      try {
        await new Promise<void>((resolve, reject) => {
          timer = setTimeout(() => reject(new Error('no signal arrived. Check Realtime allows public access')), 15_000);
          client
            .channel(source.topic)
            .on('broadcast', { event: 'message.created' }, () => resolve())
            .subscribe((status) => {
              if (status !== 'SUBSCRIBED' || resend) return;
              const send = () => void realtime().publish(group, { type: 'message.created', id: runId });
              send();
              resend = setInterval(send, 3000);
            });
        });
      } finally {
        clearTimeout(timer);
        clearInterval(resend);
        await client.disconnect();
      }
    }],
  ];
}
