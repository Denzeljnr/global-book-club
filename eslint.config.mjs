import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores(['.next/**', 'src/generated/**', 'public/pdfjs/**', 'next-env.d.ts', '.data/**', 'playwright-report/**', 'test-results/**']),
]);
