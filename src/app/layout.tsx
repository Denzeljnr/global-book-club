import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import '@fontsource-variable/source-serif-4';
import '@fontsource-variable/source-sans-3';
import './globals.css';

const description = 'A monthly book club: get one book, read it, and talk about it with a small group.';

export async function generateMetadata(): Promise<Metadata> {
  const host = (await headers()).get('host') ?? 'localhost:3000';
  const base = process.env.APP_URL || `${host.startsWith('localhost') ? 'http' : 'https'}://${host}`;
  return {
    metadataBase: new URL(base),
    title: { default: 'Global Book Club', template: '%s | Global Book Club' },
    description,
    openGraph: { title: 'Global Book Club', description, siteName: 'Global Book Club', type: 'website', images: ['/og.png'] },
    twitter: { card: 'summary_large_image', title: 'Global Book Club', description, images: ['/og.png'] },
  };
}

export const viewport: Viewport = { themeColor: '#245039' };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Reading the headers makes every page dynamic, which the per-request CSP nonce requires.
  await headers();
  return (
    <html lang="en">
      <body>
        <a href="#main" className="btn sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50">
          Skip to content
        </a>
        {children}
      </body>
    </html>
  );
}
