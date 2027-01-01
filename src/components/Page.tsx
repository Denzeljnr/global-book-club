import Link from 'next/link';
import { cookies } from 'next/headers';
import { THEME_COOKIE, themeFrom } from '@/lib/theme';
import { SiteHeader } from './SiteHeader';
import { ThemeSwitch } from './ThemeSwitch';

export async function Page({ children, narrow = false }: { children: React.ReactNode; narrow?: boolean }) {
  const theme = themeFrom((await cookies()).get(THEME_COOKIE)?.value);
  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader />
      <main id="main" className={`wrap flex-1 py-8 ${narrow ? 'narrow' : ''}`}>{children}</main>
      <footer className="border-t border-rule">
        <div className="wrap flex flex-wrap items-center gap-x-5 py-3">
          <Link href="/privacy" className="linkish">Privacy</Link>
          <Link href="/guidelines" className="linkish">Community Guidelines</Link>
          <ThemeSwitch initial={theme} />
        </div>
      </footer>
    </div>
  );
}
