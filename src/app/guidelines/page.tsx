import type { Metadata } from 'next';
import { Page } from '@/components/Page';

export const metadata: Metadata = { title: 'Community Guidelines' };

export default function GuidelinesPage() {
  return (
    <Page>
      <article className="prose-page">
        <h1>Community Guidelines</h1>
        <p className="notice">Draft for the site owner to review before launch.</p>
        <h2>Talk about the book generously</h2>
        <p>Disagree with ideas, not with people. Assume the other reader means well.</p>
        <h2>Protect the ending</h2>
        <p>Use the spoiler option for anything that gives away what happens later in the book.</p>
        <h2>Not allowed</h2>
        <ul>
          <li>Harassment, hate or threats.</li>
          <li>Sharing anyone’s private information.</li>
          <li>Advertising, spam, or links to pirated books.</li>
        </ul>
        <h2>Private clubs and Hosts</h2>
        <ul>
          <li>Hosts upload only books they have the right to share, and confirm it for each one.</li>
          <li>Hosts keep their club within these guidelines and act on problems members raise.</li>
          <li>PDF files that contain scripts, start programs or carry other files are refused.</li>
          <li>The site owner may warn a Host, pause or close a club, change its Host, remove books or ban an account.</li>
        </ul>
        <h2>If something is wrong</h2>
        <p>
          Use “Report” on the message, or “Report this book”. A book reported by two different members is hidden until it has been
          reviewed. The site owner reviews reports and may remove books, delete messages or suspend accounts.
        </p>
      </article>
    </Page>
  );
}
