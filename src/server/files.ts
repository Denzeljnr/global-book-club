const CHUNK = 512 * 1024;

/** Streams the bytes (hosts cap the size of non-streamed responses) and honours one byte range. */
export function fileResponse(request: Request, bytes: Uint8Array, headers: Record<string, string>): Response {
  let start = 0;
  let end = bytes.length - 1;
  let status = 200;
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') ?? '');
  if (range && (range[1] || range[2])) {
    start = range[1] ? Number(range[1]) : Math.max(bytes.length - Number(range[2]), 0);
    end = range[1] && range[2] ? Math.min(Number(range[2]), end) : end;
    if (start > end || start >= bytes.length) {
      return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${bytes.length}` } });
    }
    status = 206;
  }
  let offset = start;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      const next = Math.min(offset + CHUNK, end + 1);
      controller.enqueue(new Uint8Array(bytes.subarray(offset, next)));
      offset = next;
      if (offset > end) controller.close();
    },
  });
  return new Response(body, {
    status,
    headers: {
      ...headers,
      'Accept-Ranges': 'bytes',
      'Content-Length': String(end - start + 1),
      'X-Content-Type-Options': 'nosniff',
      ...(status === 206 ? { 'Content-Range': `bytes ${start}-${end}/${bytes.length}` } : {}),
    },
  });
}
