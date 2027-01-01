import type { Metadata } from 'next';
import { ApiForm, Field } from '@/components/Form';
import { Page } from '@/components/Page';
import { PreferencesForm } from '@/components/PreferencesForm';
import { requireUser } from '@/lib/server-user';
import { ActionButton } from '@/components/ActionButton';
import { db } from '@/server/db';
import { getPreferences, listGenres } from '@/server/services/onboarding';

export const metadata: Metadata = { title: 'Profile' };

export default async function ProfilePage() {
  const user = await requireUser();
  const [preferences, genres, { inGeneralClub: takePart }] = await Promise.all([
    getPreferences(user.id),
    listGenres(),
    db().user.findUniqueOrThrow({ where: { id: user.id }, select: { inGeneralClub: true } }),
  ]);
  return (
    <Page>
      <div className="max-w-xl">
        <h1 className="mb-6">Profile</h1>
        <section className="section">
          <h2 className="mb-3">Your name</h2>
          <ApiForm action="/api/account" method="PATCH" submit="Save name">
            <Field label="Name" name="name" defaultValue={user.name} required maxLength={80} />
          </ApiForm>
          <p className="hint mt-3">Email: {user.email}</p>
        </section>
        <section className="section">
          <h2 className="mb-2">The general club</h2>
          <p className="mb-3">
            {takePart ? 'You are taking part: one book every month.' : 'You are not taking part.'}
          </p>
          <ActionButton
            action="/api/general"
            method="PUT"
            body={{ takePart: !takePart }}
            label={takePart ? 'Stop taking part' : 'Join the general club'}
            confirm={takePart ? 'Stop getting a book each month? You keep the books you already have.' : undefined}
            quiet={takePart}
          />
        </section>
        <section className="section">
          <h2 className="mb-2">Reading preferences</h2>
          <p className="notice mb-4">Changes apply from the next read. Your current book stays the same.</p>
          <PreferencesForm
            genres={genres}
            stepped={false}
            initial={
              preferences
                ? {
                    genreIds: preferences.genres.map((g) => g.id),
                    readingFrequency: preferences.readingFrequency,
                    format: preferences.format,
                    favourites: preferences.favourites ?? '',
                  }
                : undefined
            }
          />
        </section>
        <section className="section">
          <h2 className="mb-3">Change password</h2>
          <ApiForm action="/api/account/password" method="PUT" submit="Change password" resetOnSuccess>
            <Field label="Current password" name="currentPassword" type="password" autoComplete="current-password" required />
            <Field label="New password" name="newPassword" type="password" autoComplete="new-password" required minLength={8} hint="At least 8 characters. Other devices will be signed out." />
          </ApiForm>
        </section>
        {user.role === 'member' ? (
          <section className="section">
            <h2 className="mb-2">Delete account</h2>
            <p className="mb-3">
              This removes your profile, preferences, history and ratings, and cannot be undone. Messages you sent stay in their
              groups and show as “Former member”.
            </p>
            <details>
              <summary className="linkish">I want to delete my account</summary>
              <div className="mt-3">
                <ApiForm action="/api/account" method="DELETE" submit="Delete my account" danger>
                  <Field label="Your password" name="password" type="password" autoComplete="current-password" required />
                </ApiForm>
              </div>
            </details>
          </section>
        ) : null}
      </div>
    </Page>
  );
}
