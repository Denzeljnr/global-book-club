import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { Client } from 'pg';
import { LOCAL_PASSWORD, LOCAL_PORT, localDatabaseUrl } from './local-db-url';

const root = path.resolve(import.meta.dirname, '..');
const dataDir = path.join(root, '.data', 'postgres');
const logFile = path.join(root, '.data', 'postgres.log');

type Binaries = { pg_ctl: string; initdb: string };

async function binaries(): Promise<Binaries> {
  const platform = os.platform() === 'win32' ? 'windows' : os.platform();
  return (await import(`@embedded-postgres/${platform}-${os.arch()}`)) as Binaries;
}

function run(file: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    // stdio is ignored for pg_ctl start, otherwise the server keeps the pipes open on Windows.
    const child = execFile(file, args, { windowsHide: true }, () => undefined);
    let output = '';
    child.stdout?.on('data', (d) => (output += d));
    child.stderr?.on('data', (d) => (output += d));
    child.on('exit', (code) => {
      child.stdout?.destroy();
      child.stderr?.destroy();
      if (code === 0) resolve();
      else reject(new Error(`${path.basename(file)} failed (${code}). See ${logFile}\n${output}`));
    });
    child.on('error', reject);
  });
}

function isListening(): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ port: LOCAL_PORT, host: '127.0.0.1' });
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
  });
}

async function ensureDatabase(name: string): Promise<void> {
  const client = new Client({ connectionString: localDatabaseUrl('postgres') });
  await client.connect();
  try {
    const found = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
    if (found.rowCount === 0) await client.query(`CREATE DATABASE ${client.escapeIdentifier(name)}`);
  } finally {
    await client.end();
  }
}

/**
 * Starts the project's own PostgreSQL if it is not already running.
 * Returns a function that stops it (a no-op if another process started it).
 */
export async function startLocalDatabase(databases = ['gbc']): Promise<() => Promise<void>> {
  let started = false;
  if (!(await isListening())) {
    const { pg_ctl, initdb } = await binaries();
    await mkdir(path.dirname(dataDir), { recursive: true });
    if (!existsSync(path.join(dataDir, 'PG_VERSION'))) {
      const pwFile = path.join(root, '.data', 'pwfile');
      await writeFile(pwFile, `${LOCAL_PASSWORD}\n`);
      try {
        await run(initdb, ['-D', dataDir, '-U', 'postgres', `--pwfile=${pwFile}`, '--auth=scram-sha-256', '--encoding=UTF8', '--locale=C']);
      } finally {
        await rm(pwFile, { force: true });
      }
    }
    const socketOption = os.platform() === 'win32' ? '' : ` -k "${os.tmpdir()}"`;
    await run(pg_ctl, ['start', '-w', '-D', dataDir, '-l', logFile, '-o', `-p ${LOCAL_PORT} -h 127.0.0.1${socketOption}`]);
    started = true;
  }
  for (const name of databases) await ensureDatabase(name);
  return async () => {
    if (!started) return;
    started = false;
    const { pg_ctl } = await binaries();
    await run(pg_ctl, ['stop', '-w', '-m', 'fast', '-D', dataDir]);
  };
}

/** Stops the project's PostgreSQL, whichever process started it. */
export async function stopLocalDatabase(): Promise<void> {
  const { pg_ctl } = await binaries();
  await run(pg_ctl, ['stop', '-w', '-m', 'fast', '-D', dataDir]);
}

export const isDatabaseRunning = isListening;
