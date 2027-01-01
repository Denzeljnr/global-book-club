import { cache } from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { ClubBadge } from '@/components/ClubBadge';
import { ApiForm } from '@/components/Form';
import { Page } from '@/components/Page';
import { currentUser } from '@/lib/server-user';
import { AppError } from '@/server/errors';
import { findInvite } from '@/server/services/clubs';

/** Looked up once per visit, for both the page and its preview text. */
const invite = cache(findInvite);

export async function generateMetadata({ params }: { params: Promise<{ code: string }> }): Promise<Metadata> {
  const { code } = await params;
  const ip = (await headers()).get('x-forwarded-for')?.split(',')[0]?.trim() || 'local';
  const club = /^[A-Za-z0-9_-]{6,40}$/.test(code) ? await invite(code, ip).catch(() => null) : null;
  const title = club ? `Join ${club.name}` : 'Join a club';
  const description = club?.description ?? 'A private book club.';
  // The picture comes from opengraph-image.tsx beside this page.
  return { title, description, robots: { index: false }, openGraph: { title, description }, twitter: { card: 'summary_large_image', title, description } };
}

export default async function JoinPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  if (!/^[A-Za-z0-9_-]{6,40}$/.test(code)) notFound();
  const ip = (await headers()).get('x-forwarded-for')?.split(',')[0]?.trim() || 'local';
  let club;
  try {
    club = await invite(code, ip);
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    return (
      <Page narrow>
        <h1>Please wait a little</h1>
        <p className="mt-3">{error.message}</p>
      </Page>
    );
  }
  if (!club) notFound();
  const user = await currentUser();
  // Only what an invitation may reveal: name, description, colour and emblem.
  return (
    <Page narrow>
      <p className="mb-3">You are invited to a private book club.</p>
      <div className="sheet club-card" style={{ borderTopColor: club.colour }}>
        <ClubBadge club={club} size={56} />
        <h1 className="mt-3 [overflow-wrap:anywhere]">{club.name}</h1>
        <p className="mt-2 [overflow-wrap:anywhere]">{club.description}</p>
      </div>
      <div className="mt-5">
        {club.status !== 'active' ? (
          <p className="notice">This club is paused and cannot take new members at the moment.</p>
        ) : user ? (
          <ApiForm action={`/api/join/${code}`} submit="Join this club">{null}</ApiForm>
        ) : (
          <div className="flex flex-wrap gap-3">
            <Link href={`/signup?next=/join/${code}`} className="btn">Sign up to join</Link>
            <Link href={`/login?next=/join/${code}`} className="btn btn-quiet">Log in to join</Link>
          </div>
        )}
      </div>
    </Page>
  );
}
