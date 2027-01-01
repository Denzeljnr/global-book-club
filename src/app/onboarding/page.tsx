import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { ActionButton } from '@/components/ActionButton';
import { Page } from '@/components/Page';
import { PreferencesForm } from '@/components/PreferencesForm';
import { requireUser } from '@/lib/server-user';
import { getPreferences, listGenres } from '@/server/services/onboarding';

export const metadata: Metadata = { title: 'Your reading tastes' };

export default async function OnboardingPage() {
  const user = await requireUser({ withoutPreferences: true });
  if ((await getPreferences(user.id))?.completedAt) redirect('/dashboard');
  return (
    <Page narrow>
      <h1 className="mb-2">Welcome, {user.name}</h1>
      <p className="mb-6">Four short questions so we can choose your book.</p>
      <PreferencesForm genres={await listGenres()} stepped />
      <div className="section mt-8">
        <p className="mb-2">Only here for a private club? You can join the general club later from your profile.</p>
        <ActionButton action="/api/general" method="PUT" body={{ takePart: false }} label="Skip the general club" goTo="/dashboard" quiet />
      </div>
    </Page>
  );
}
