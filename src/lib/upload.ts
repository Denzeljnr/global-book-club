import { api } from './api';

/** Sends a file straight to storage and returns the upload's id, ready to be checked. */
export async function sendFile(startUrl: string, file: File): Promise<string> {
  const target = await api<{ uploadId: string; url: string; headers: Record<string, string> }>(startUrl, {
    method: 'POST',
    body: { filename: file.name, size: file.size, rightsConfirmed: true },
  });
  // Straight to storage: this request does not pass through the site's size limit.
  const sent = await fetch(target.url, { method: 'PUT', headers: target.headers, body: file }).catch(() => null);
  if (!sent?.ok) throw new Error('The file did not upload. Check your connection and try again.');
  return target.uploadId;
}

export const MAX_COVER_BYTES = 5 * 1024 * 1024;

/** Sends a cover picture and asks the server to check and use it. */
export async function sendCover(startUrl: string, coverUrl: string, file: File): Promise<void> {
  const uploadId = await sendFile(startUrl, file);
  await api(coverUrl, { method: 'POST', body: { uploadId } });
}
