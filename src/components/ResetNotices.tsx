import { resetNotices } from '@/server/services/notices';
import { ActionButton } from './ActionButton';

const date = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' });

/** Shown on every page with the site header until the member dismisses it. */
export async function ResetNotices({ userId }: { userId: string }) {
  const notices = await resetNotices(userId);
  return notices.map((notice) => (
    <section key={notice.id} aria-label="Account security notice" className="wrap py-3">
      <div className="notice flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-[60ch]">
          The site admin created a password reset link for your account on {date.format(notice.createdAt)}. Whoever has the
          link can set a new password. If you did not ask for it, change your password on your Profile page and contact the
          admin.
        </p>
        <ActionButton action={`/api/account/notices/${notice.id}`} method="DELETE" label="Dismiss" quiet />
      </div>
    </section>
  ));
}
