import type { Metadata } from 'next';
import Link from 'next/link';
import { ApiForm, Field } from '@/components/Form';
import { Page } from '@/components/Page';
import { requireUser } from '@/lib/server-user';
import { getSettings } from '@/server/services/cycles';

export const metadata: Metadata = { title: 'Start a club' };

export default async function NewClubPage() {
  await requireUser();
  const { autoApproveClubs } = await getSettings();
  return (
    <Page narrow>
      <h1 className="mb-2">Start a club</h1>
      <p className="mb-5">
        A private club reads one book together. Only people with your invite link can join.
        {autoApproveClubs ? ' Your club opens straight away.' : ' The site owner checks each new club before it opens.'}
      </p>
      <ApiForm action="/api/clubs" submit="Start the club">
        <Field label="Club name" name="name" required minLength={3} maxLength={60} />
        <div className="field">
          <label htmlFor="description">What is it about?</label>
          <textarea id="description" name="description" className="input" rows={3} required minLength={10} maxLength={500} />
          <span className="hint">Anyone with your invite link can read this.</span>
        </div>
        <section className="sheet" aria-labelledby="rules">
          <h2 id="rules" className="!text-lg">Host rules</h2>
          <ul className="list-disc pl-5">
            <li>Share only books you have the right to share.</li>
            <li>Keep your club within the <Link href="/guidelines">Community Guidelines</Link>.</li>
            <li>Act on problems your members raise.</li>
            <li>The site owner can warn, pause or close a club that breaks these rules.</li>
          </ul>
        </section>
        <label className="check">
          <input type="checkbox" name="acceptRules" required />
          I accept the Host rules
        </label>
      </ApiForm>
    </Page>
  );
}
