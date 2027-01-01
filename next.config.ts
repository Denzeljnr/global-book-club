import type { NextConfig } from 'next';

const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
];

const config: NextConfig = {
  headers: async () => [{ source: '/:path*', headers: securityHeaders }],
  poweredByHeader: false,
  reactStrictMode: true,
  serverExternalPackages: ['@node-rs/argon2', 'pg', 'pdfjs-dist'],
  devIndicators: false,
  agentRules: false,
  // The database certificate is read at run time.
  outputFileTracingIncludes: {
    '/*': ['./certs/**'],
    // PDF text is read on the server; the worker is loaded by name.
    '/api/**': ['./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs'],
  },
  outputFileTracingExcludes: { '/*': ['./.data/**', './seed/books/**'] },
};

export default config;
