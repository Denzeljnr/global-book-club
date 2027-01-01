import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const BINS: Record<string, [string, string]> = {
  next: ['next', 'dist/bin/next'],
  prisma: ['prisma', 'build/index.js'],
  tsx: ['tsx', 'dist/cli.mjs'],
};

/** Runs a Node-based CLI without a shell, so it behaves the same on every platform. */
export function run(command: string, args: string[], env: NodeJS.ProcessEnv = process.env): Promise<number> {
  const bin = BINS[command];
  if (!bin) throw new Error(`Unknown command: ${command}`);
  const script = path.join(path.dirname(require.resolve(`${bin[0]}/package.json`)), bin[1]);
  const child = spawn(process.execPath, [script, ...args], { stdio: 'inherit', env });
  return new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('exit', (code) => resolve(code ?? 0));
  });
}
