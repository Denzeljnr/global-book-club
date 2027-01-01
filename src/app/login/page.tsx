import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ApiForm, Field } from '@/components/Form';
import { Page } from '@/components/Page';
import { currentUser } from '@/lib/server-user';

export const metadata: Metadata = { title: 'Log in' };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ reset?: string }> }) {
  if (await currentUser()) redirect('/dashboard');
  const { reset } = await searchParams;
  return (
    <Page narrow>
      <h1 className="mb-6">Log in</h1>
      {reset ? <p className="notice mb-4">Your password has been changed. Log in with the new one.</p> : null}
      <ApiForm action="/api/auth/login" submit="Log in">
        <Field label="Email" name="email" type="email" autoComplete="email" required />
        <Field label="Password" name="password" type="password" autoComplete="current-password" required />
      </ApiForm>
      <p className="mt-4"><Link href="/forgot-password" className="linkish">Forgot your password?</Link></p>
      <p>New here? <Link href="/signup">Sign up</Link>.</p>
    </Page>
  );
}
