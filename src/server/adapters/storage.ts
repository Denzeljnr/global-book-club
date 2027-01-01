import { randomUUID } from 'node:crypto';
import { StorageClient } from '@supabase/storage-js';
import { env } from '../env';
import { MAX_FILE_BYTES } from '../books/limits';
import { logError } from '../log';

/**
 * Original book files. In production they live in a private Supabase Storage bucket, reached only
 * with the secret key or a short-lived signed address. Without Supabase (local development and
 * tests) the bytes are kept in the database instead.
 */
export const BUCKET = 'book-files';
const SIGNED_SECONDS = 60;

export const usesStorage = () => Boolean(env().SUPABASE_URL && env().SUPABASE_SECRET_KEY);

function client() {
  const key = env().SUPABASE_SECRET_KEY!;
  return new StorageClient(`${env().SUPABASE_URL!.replace(/\/$/, '')}/storage/v1`, {
    apikey: key,
    Authorization: `Bearer ${key}`,
  });
}

const bucket = () => client().from(BUCKET);

function unwrap<T>(result: { data: T | null; error: Error | null }, action: string): T {
  if (result.error || result.data === null) throw new Error(`Storage could not ${action}: ${result.error?.message}`);
  return result.data;
}

/** Creates the private bucket if it is missing, and makes sure it is not public. */
export async function ensureBucket(): Promise<void> {
  if (!usesStorage()) return;
  const options = { public: false, fileSizeLimit: MAX_FILE_BYTES };
  const existing = await client().getBucket(BUCKET);
  if (!existing.data) unwrap(await client().createBucket(BUCKET, options), 'create the bucket');
  else if (existing.data.public) unwrap(await client().updateBucket(BUCKET, options), 'make the bucket private');
}

export async function putObject(path: string, bytes: Uint8Array, contentType: string): Promise<void> {
  unwrap(await bucket().upload(path, new Blob([new Uint8Array(bytes)], { type: contentType }), { contentType, upsert: true }), 'store a file');
}

export async function getObject(path: string): Promise<Buffer | null> {
  const { data } = await bucket().download(path);
  return data ? Buffer.from(await data.arrayBuffer()) : null;
}

/** Failing to tidy up must not fail the request that already succeeded. */
export async function removeObjects(paths: string[]): Promise<void> {
  if (!paths.length || !usesStorage()) return;
  const { error } = await bucket().remove(paths);
  if (error) logError('storage remove', error);
}

/** `filename` makes the browser save the file under that name; without it the file is shown. */
export async function signedDownload(path: string, filename?: string): Promise<string> {
  return unwrap(await bucket().createSignedUrl(path, SIGNED_SECONDS, filename ? { download: filename } : undefined), 'sign a download').signedUrl;
}

/** An address the browser can PUT one new file to. Supabase expires it after two hours. */
export async function signedUpload(path: string): Promise<string> {
  return unwrap(await bucket().createSignedUploadUrl(path), 'sign an upload').signedUrl;
}

export const bookPath = (bookId: string, extension: string) => `books/${bookId}/${randomUUID()}.${extension}`;
export const incomingPath = (uploadId: string) => `incoming/${uploadId}`;
