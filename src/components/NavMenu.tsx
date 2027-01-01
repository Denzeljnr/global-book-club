'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/api';

export function NavMenu({ links }: { links: { href: string; label: string }[] }) {
  const path = usePathname();
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === path;

  async function logOut() {
    await api('/api/auth/logout', { method: 'POST' });
    // A full load on purpose: it drops everything cached for the previous session state.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign('/');
  }

  return (
    <nav aria-label="Main" onKeyDown={(e) => e.key === 'Escape' && setOpenOn(null)}>
      <button type="button" className="btn btn-quiet md:hidden" aria-expanded={open} aria-controls="menu" onClick={() => setOpenOn(open ? null : path)}>
        Menu
      </button>
      <ul
        id="menu"
        className={`${open ? 'flex' : 'hidden'} absolute inset-x-0 top-full z-30 flex-col border-b border-rule bg-leaf px-4 py-2 md:static md:flex md:flex-row md:items-center md:gap-1 md:border-0 md:p-0`}
      >
        {links.map((link) => {
          const here = path === link.href || path.startsWith(`${link.href}/`);
          return (
            <li key={link.href}>
              <Link
                href={link.href}
                aria-current={here ? 'page' : undefined}
                onClick={() => setOpenOn(null)}
                className={`flex min-h-11 items-center px-3 font-semibold no-underline ${here ? 'text-ink underline decoration-walnut decoration-4' : ''}`}
              >
                {link.label}
              </Link>
            </li>
          );
        })}
        <li>
          <button type="button" className="linkish px-3" onClick={logOut}>Log out</button>
        </li>
      </ul>
    </nav>
  );
}
