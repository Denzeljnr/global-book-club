import type { Metadata } from 'next';
import { ApiForm, Field } from '@/components/Form';
import { Page } from '@/components/Page';

export const metadata: Metadata = { title: 'Forgot password' };

export default function ForgotPasswordPage() {
  return (
    <Page narrow>
      <h1 className="mb-3">Reset your password</h1>
      <p className="mb-6">Enter the email you signed up with.</p>
      <ApiForm action="/api/auth/forgot-password" submit="Send reset link">
        <Field label="Email" name="email" type="email" autoComplete="email" required />
      </ApiForm>
    </Page>
  );
}
