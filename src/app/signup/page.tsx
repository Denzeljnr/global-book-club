import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ApiForm, Field } from '@/components/Form';
import { Page } from '@/components/Page';
import { currentUser } from '@/lib/server-user';
import { safeNext } from '@/lib/clubs';

export const metadata: Metadata = { title: 'Sign up' };

export default async function SignUpPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNext((await searchParams).next);
  if (await currentUser()) redirect(next ?? '/dashboard');
  return (
    <Page narrow>
      <h1 className="mb-6">Join the book club</h1>
      <ApiForm action="/api/auth/signup" submit="Create account" extra={next ? { next } : undefined}>
        <Field label="Name" name="name" autoComplete="name" required maxLength={80} hint="Your group sees this name." />
        <Field label="Email" name="email" type="email" autoComplete="email" required />
        <Field label="Password" name="password" type="password" autoComplete="new-password" required minLength={8} hint="At least 8 characters." />
      </ApiForm>
      <p className="mt-4">
        By joining you agree to the <Link href="/guidelines">Community Guidelines</Link> and <Link href="/privacy">Privacy notice</Link>.
      </p>
      <p className="mt-2">Already a member? <Link href={next ? `/login?next=${next}` : '/login'}>Log in</Link>.</p>
    </Page>
  );
}
