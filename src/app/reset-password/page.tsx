import type { Metadata } from 'next';
import { Page } from '@/components/Page';
import { ResetForm } from './ResetForm';

export const metadata: Metadata = { title: 'Choose a new password' };

export default function ResetPasswordPage() {
  return (
    <Page narrow>
      <h1 className="mb-6">Choose a new password</h1>
      <ResetForm />
    </Page>
  );
}
