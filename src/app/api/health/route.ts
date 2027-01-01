// Deliberately does not query the database, so uptime checks do not wake it.
export function GET() {
  return Response.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
}
