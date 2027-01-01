import { createServer } from 'node:http';

/** Knows one book. */
export async function startFakeOpenLibrary(port: number) {
  const server = createServer((request, response) => {
    const title = new URL(request.url!, 'http://localhost').searchParams.get('title');
    const docs = title === 'Middlemarch' ? [{ title, author_name: ['George Eliot'], first_publish_year: 1871, subject: ['Love stories', 'Courtship'] }] : [];
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify({ docs }));
  });
  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${port}`, stop: () => new Promise<void>((resolve) => server.close(() => resolve())) };
}
