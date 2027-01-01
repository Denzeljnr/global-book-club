import Link from 'next/link';
import { SiteHeader } from './SiteHeader';

export function Page({ children, narrow = false }: { children: React.ReactNode; narrow?: boolean }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader />
      <main id="main" className={`wrap flex-1 py-8 ${narrow ? 'narrow' : ''}`}>{children}</main>
      <footer className="border-t border-rule">
        <div className="wrap flex flex-wrap gap-x-5 py-3">
          <Link href="/privacy" className="linkish">Privacy</Link>
          <Link href="/guidelines" className="linkish">Community Guidelines</Link>
        </div>
      </footer>
    </div>
  );
}
