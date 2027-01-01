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
          <li>If you join or host private clubs: which clubs, and any books a Host uploads, with who uploaded them and when.</li>
        </ul>
        <h2>Who can see it</h2>
        <p>People in your group see your name and your messages. The site admin can see member details and group chats in order to run the club and handle reports.</p>
        <h2>Password reset links from the admin</h2>
        <p>
          The site admin can create a one-time password reset link for a member, for example when someone cannot get back in.
          Whoever holds the link can set a new password and so sign in to that account, including its private clubs. The admin
          must give a reason each time, which is kept in an audit log, and you are shown a notice with the date the next time
          you use the site, until you dismiss it.
        </p>
        <h2>Private clubs</h2>
        <p>
          A private club’s members, books, chats and files are shown only to that club’s members. The site’s admin screens do not
          show private chats. If someone reports a message, the site owner sees that message, who sent it, when, and the reason
          given. The owner can open books and cover pictures uploaded to a club to check reports or rule breaking, and each opening is
          logged. Hidden photo details, such as where a picture was taken, are removed from every cover.
        </p>
        <p>
          Private chats are <strong>not end-to-end encrypted</strong>. Whoever operates the site controls the database and could
          technically read what is stored in it. Do not share anything there that must stay secret.
        </p>
        <p>Anyone holding a club’s invite link can see its name, description, colour and emblem, and nothing else.</p>
        <h2>Cookies</h2>
        <p>We set one cookie to keep you logged in, and one to remember your choice of day or evening colours. There are no advertising or tracking cookies.</p>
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
