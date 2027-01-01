import { headers } from 'next/headers';
import { ImageResponse } from 'next/og';
import { findInvite } from '@/server/services/clubs';

export const alt = 'An invitation to a private book club';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

/** The preview shown when an invite link is shared. It reveals only what the invite page does. */
export default async function Image({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const ip = (await headers()).get('x-forwarded-for')?.split(',')[0]?.trim() || 'local';
  const club = /^[A-Za-z0-9_-]{6,40}$/.test(code) ? await findInvite(code, ip).catch(() => null) : null;
  const colour = club?.colour ?? '#17372a';
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'center', padding: 90, background: colour, color: '#f6efdc', borderBottom: '36px solid #6b4730' }}>
        <div style={{ fontSize: 34, color: '#f0d79f' }}>{club ? 'You are invited to a private book club' : 'Global Book Club'}</div>
        <div style={{ fontSize: 86, marginTop: 24, lineHeight: 1.1 }}>{club?.name ?? 'One book, read in good company'}</div>
        {club ? <div style={{ fontSize: 36, marginTop: 30, lineHeight: 1.35 }}>{club.description.slice(0, 160)}</div> : null}
      </div>
    ),
    size,
  );
}
