// A small stand-in for the parts of Supabase the app uses, so they can be tested without an account.
// Behaviour that matters here is copied: private objects, signed addresses, the Data API switched off.
import { createServer, type IncomingMessage } from 'node:http';
import { randomUUID } from 'node:crypto';
import { WebSocketServer, type WebSocket } from 'ws';

export const FAKE_KEYS = { publishable: 'sb_publishable_test', secret: 'sb_secret_test' };

type StoredObject = { bytes: Buffer; type: string };

export async function startFakeSupabase(port = 0) {
  const buckets = new Map<string, { public: boolean; fileSizeLimit?: number }>();
  const objects = new Map<string, StoredObject>();
  const tokens = new Map<string, string>();
  const topics = new Map<string, Set<WebSocket>>();
  const broadcasts: { topic: string; event: string; payload: unknown }[] = [];
  /** "METHOD /path key" for every request, so tests can see which key was used. */
  const requests: string[] = [];

  async function body(request: IncomingMessage): Promise<{ bytes: Buffer; type: string }> {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const bytes = Buffer.concat(chunks);
    const type = request.headers['content-type'] ?? 'application/octet-stream';
    if (!type.startsWith('multipart/form-data')) return { bytes, type };
    const form = await new Response(bytes, { headers: { 'content-type': type } }).formData();
    const file = [...form.values()].find((v) => typeof v !== 'string') as File;
    return { bytes: Buffer.from(await file.arrayBuffer()), type: file.type };
  }

  const server = createServer(async (request, response) => {
    const url = new URL(request.url!, 'http://fake');
    const path = decodeURIComponent(url.pathname);
    const key = request.headers.apikey;
    const secret = key === FAKE_KEYS.secret;
    requests.push(`${request.method} ${path} ${secret ? 'secret' : key === FAKE_KEYS.publishable ? 'publishable' : 'none'}`);
    response.setHeader('Access-Control-Allow-Origin', '*');
    response.setHeader('Access-Control-Allow-Headers', '*');
    response.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    const send = (status: number, data: unknown, headers: Record<string, string> = {}) => {
      const raw = Buffer.isBuffer(data);
      response.writeHead(status, { 'content-type': 'application/json', ...headers });
      response.end(raw ? data : JSON.stringify(data));
    };
    const refuse = (status = 400, message = 'Not allowed') => send(status, { statusCode: String(status), error: message, message });
    if (request.method === 'OPTIONS') return send(204, {});

    if (path.startsWith('/rest/v1')) return refuse(503, 'The Data API is disabled');

    if (path === '/realtime/v1/api/broadcast' && request.method === 'POST') {
      if (!secret) return refuse(401);
      const { messages } = JSON.parse((await body(request)).bytes.toString()) as { messages: typeof broadcasts };
      for (const m of messages) {
        broadcasts.push(m);
        for (const socket of topics.get(`realtime:${m.topic}`) ?? []) {
          socket.send(JSON.stringify([null, null, `realtime:${m.topic}`, 'broadcast', { type: 'broadcast', event: m.event, payload: m.payload }]));
        }
      }
      return send(202, {});
    }

    const storage = /^\/storage\/v1\/(.*)$/.exec(path)?.[1];
    if (storage === undefined) return refuse(404);
    let match: RegExpExecArray | null;

    if ((match = /^bucket(?:\/(.+))?$/.exec(storage))) {
      if (!secret) return refuse(401);
      if (request.method === 'GET') {
        const found = buckets.get(match[1]!);
        return found ? send(200, { id: match[1], name: match[1], public: found.public }) : refuse(404, 'Bucket not found');
      }
      const input = JSON.parse((await body(request)).bytes.toString()) as { id?: string; name?: string; public: boolean; file_size_limit?: number };
      const name = match[1] ?? input.id ?? input.name!;
      buckets.set(name, { public: input.public, fileSizeLimit: input.file_size_limit });
      return send(200, { name });
    }

    const store = (object: string, value: StoredObject) => {
      const bucket = buckets.get(object.split('/')[0]!);
      if (!bucket) return refuse(404, 'Bucket not found');
      if (bucket.fileSizeLimit && value.bytes.length > bucket.fileSizeLimit) return refuse(413, 'Too large');
      objects.set(object, value);
      return send(200, { Key: object, Id: randomUUID() });
    };

    if ((match = /^object\/upload\/sign\/(.+)$/.exec(storage))) {
      const object = match[1]!;
      if (request.method === 'POST') {
        if (!secret) return refuse(401);
        const token = randomUUID();
        tokens.set(token, `upload:${object}`);
        return send(200, { url: `/object/upload/sign/${object}?token=${token}` });
      }
      if (tokens.get(url.searchParams.get('token') ?? '') !== `upload:${object}` || objects.has(object)) return refuse();
      return store(object, await body(request));
    }

    if ((match = /^object\/sign\/(.+)$/.exec(storage))) {
      const object = match[1]!;
      if (request.method === 'POST') {
        if (!secret) return refuse(401);
        if (!objects.has(object)) return refuse(404, 'Object not found');
        const token = randomUUID();
        tokens.set(token, `download:${object}`);
        return send(200, { signedURL: `/object/sign/${object}?token=${token}` });
      }
      const found = objects.get(object);
      if (tokens.get(url.searchParams.get('token') ?? '') !== `download:${object}` || !found) return refuse();
      const name = url.searchParams.get('download');
      return send(200, found.bytes, {
        'content-type': found.type,
        ...(name ? { 'content-disposition': `attachment; filename="${name}"` } : {}),
      });
    }

    if (!secret) return refuse(401);
    if ((match = /^object\/([^/]+)$/.exec(storage)) && request.method === 'DELETE') {
      const { prefixes } = JSON.parse((await body(request)).bytes.toString()) as { prefixes: string[] };
      for (const name of prefixes) objects.delete(`${match[1]}/${name}`);
      return send(200, prefixes.map((name) => ({ name })));
    }
    if ((match = /^object\/(.+)$/.exec(storage))) {
      const object = match[1]!;
      if (request.method === 'GET') {
        const found = objects.get(object);
        return found ? send(200, found.bytes, { 'content-type': found.type }) : refuse(404, 'Object not found');
      }
      return store(object, await body(request));
    }
    return refuse(404);
  });

  const sockets = new WebSocketServer({ server });
  sockets.on('connection', (socket) => {
    socket.on('message', (data) => {
      const [joinRef, ref, topic, event] = JSON.parse(String(data)) as [string, string, string, string];
      if (event === 'phx_join') topics.set(topic, (topics.get(topic) ?? new Set()).add(socket));
      if (event === 'phx_leave') topics.get(topic)?.delete(socket);
      socket.send(JSON.stringify([joinRef, ref, topic, 'phx_reply', { status: 'ok', response: { postgres_changes: [] } }]));
    });
    socket.on('close', () => topics.forEach((set) => set.delete(socket)));
  });

  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
  const address = server.address() as { port: number };
  return {
    url: `http://127.0.0.1:${address.port}`,
    buckets,
    objects,
    broadcasts,
    requests,
    async stop() {
      for (const socket of sockets.clients) socket.terminate();
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
