import type { Metadata } from 'next';
import { Page } from '@/components/Page';

export const metadata: Metadata = { title: 'Privacy' };

export default function PrivacyPage() {
  return (
    <Page>
      <article className="prose-page">
        <h1>Privacy</h1>
        <p className="notice">Draft for the site owner to review before launch. It is not legal advice.</p>
        <h2>What we keep</h2>
        <ul>
          <li>Your name, email address and a scrambled (hashed) form of your password.</li>
          <li>Your reading preferences, the books you were assigned, your reading position and your ratings.</li>
          <li>Messages you send in your group, and any reports you make.</li>
        </ul>
        <h2>Who can see it</h2>
        <p>People in your group see your name and your messages. The site admin can see member details and group chats in order to run the club and handle reports.</p>
        <h2>Cookies</h2>
        <p>We set one cookie to keep you logged in. There are no advertising or tracking cookies.</p>
        <h2>Services we rely on</h2>
        <p>The site is hosted on Vercel and its data is stored with Supabase. If email is switched on, password messages are sent through Brevo.</p>
        <h2>Deleting your data</h2>
        <p>You can delete your account from the Profile page. Your messages remain in their groups without your name.</p>
        <h2>Contact</h2>
        <p>Contact the site admin with any question about your data.</p>
      </article>
    </Page>
  );
}
