import Link from 'next/link';
import { currentUser } from '@/lib/server-user';
import { NavMenu } from './NavMenu';
import { ResetNotices } from './ResetNotices';

export async function SiteHeader() {
  const user = await currentUser();
  const links = user
    ? [
        { href: '/dashboard', label: 'Dashboard' },
        { href: '/clubs', label: 'My clubs' },
        { href: '/discussion', label: 'Discussion' },
        { href: '/profile', label: 'Profile' },
        ...(user.role === 'admin' ? [{ href: '/admin', label: 'Admin' }] : []),
      ]
    : [];
  return (
    <>
      <header className="border-b border-rule bg-leaf">
        <div className="wrap relative flex min-h-16 items-center justify-between gap-3">
          <Link href={user ? '/dashboard' : '/'} className="flex min-h-11 items-center font-serif text-base font-semibold text-ink no-underline sm:text-lg">
            Global Book Club
          </Link>
          {user ? (
            <NavMenu links={links} />
          ) : (
            <nav aria-label="Account" className="flex items-center gap-2">
              <Link href="/login" className="btn btn-quiet whitespace-nowrap !px-3">Log in</Link>
              <Link href="/signup" className="btn whitespace-nowrap !px-3">Sign up</Link>
            </nav>
          )}
        </div>
      </header>
    {user ? <ResetNotices userId={user.id} /> : null}
    </>
  );
}
