import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Page } from '@/components/Page';
import { currentUser } from '@/lib/server-user';
import { FirstPassword } from './FirstPassword';

export const metadata: Metadata = { title: 'Change your password' };

export default async function ChangePasswordPage() {
  const user = await currentUser();
  if (!user) redirect('/login');
  if (!user.mustChangePassword) redirect('/profile');
  return (
    <Page narrow>
      <h1 className="mb-3">Change your password</h1>
      <p className="mb-6">You signed in with a temporary password. Choose your own to continue.</p>
      <FirstPassword />
    </Page>
  );
}
