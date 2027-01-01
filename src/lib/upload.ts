import { api, ApiError } from './api';

/** Gives up if nothing moves for this long, so that a silently lost connection is retried. */
const STALL_MS = 90_000;

/** fetch() cannot say how much has been sent, so this uses the older request object. */
function put(url: string, headers: Record<string, string>, file: File, progress: (percent: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const request = new XMLHttpRequest();
    let stalled: ReturnType<typeof setTimeout>;
    const watch = () => {
      clearTimeout(stalled);
      stalled = setTimeout(() => request.abort(), STALL_MS);
    };
    const fail = (status: number) => {
      clearTimeout(stalled);
      reject(new ApiError('The file did not upload. Check your connection and try again.', status));
    };
    request.open('PUT', url);
    for (const [name, value] of Object.entries(headers)) request.setRequestHeader(name, value);
    request.upload.onprogress = (event) => {
      watch();
      if (event.lengthComputable) progress(Math.round((event.loaded / event.total) * 100));
    };
    request.onload = () => {
      if (request.status < 200 || request.status >= 300) return fail(request.status);
      clearTimeout(stalled);
      resolve();
    };
    request.onerror = request.onabort = () => fail(0);
    watch();
    request.send(file);
  });
}

/** Sends a file straight to storage and returns the upload's id, ready to be checked. */
export async function sendFile(startUrl: string, file: File, progress: (percent: number) => void = () => {}): Promise<string> {
  const target = await api<{ uploadId: string; url: string; headers: Record<string, string> }>(startUrl, {
    method: 'POST',
    body: { filename: file.name.slice(-200), size: file.size, rightsConfirmed: true },
  });
  // Straight to storage: this request does not pass through the site's size limit.
  await put(target.url, target.headers, file, progress);
  return target.uploadId;
}

export const MAX_COVER_BYTES = 5 * 1024 * 1024;

/** Sends a cover picture and asks the server to check and use it. */
export async function sendCover(startUrl: string, coverUrl: string, file: File): Promise<void> {
  const uploadId = await sendFile(startUrl, file);
  await api(coverUrl, { method: 'POST', body: { uploadId } });
}
