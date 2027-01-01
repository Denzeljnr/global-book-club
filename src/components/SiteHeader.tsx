import Link from 'next/link';
import { currentUser } from '@/lib/server-user';
import { NavMenu } from './NavMenu';

export async function SiteHeader() {
  const user = await currentUser();
  const links = user
    ? [
        { href: '/dashboard', label: 'Dashboard' },
        { href: '/discussion', label: 'Discussion' },
        { href: '/profile', label: 'Profile' },
        ...(user.role === 'admin' ? [{ href: '/admin', label: 'Admin' }] : []),
      ]
    : [];
  return (
    <header className="border-b border-rule bg-leaf">
      <div className="wrap relative flex min-h-16 items-center justify-between gap-3">
        <Link href={user ? '/dashboard' : '/'} className="flex min-h-11 items-center font-serif text-lg font-semibold text-ink no-underline">
          Global Book Club
        </Link>
        {user ? (
          <NavMenu links={links} />
        ) : (
          <nav aria-label="Account" className="flex items-center gap-2">
            <Link href="/login" className="btn btn-quiet">Log in</Link>
            <Link href="/signup" className="btn">Sign up</Link>
          </nav>
        )}
      </div>
    </header>
  );
}
