// Saving one book, and its file if it has one, coping with a connection that comes and goes.
import { ApiError } from '../api';

export type Draft = {
  id: string; title: string; author: string; genreId: string; externalUrl: string;
  rightsBasis: 'no_file' | 'public_domain' | 'licensed' | 'own_work';
};

export type Step =
  | { step: 'saving' | 'checking' }
  | { step: 'uploading'; percent: number }
  | { step: 'waiting'; seconds: number };

export type Tools = {
  create: (draft: Draft & { rightsConfirmed: boolean }) => Promise<unknown>;
  /** Sends the file and returns the upload's id. */
  send: (file: File, progress: (percent: number) => void) => Promise<string>;
  finish: (uploadId: string, bookId: string) => Promise<unknown>;
  /** Resolves when it is worth trying again: after the delay, or as soon as the connection returns. */
  pause: (seconds: number) => Promise<void>;
  stopped: () => boolean;
};

const DELAYS = [2, 5, 10, 20, 30];
const SERVER_TRIES = 3;

/**
 * A lost connection is waited out for as long as it lasts. A fault on the server is tried a few
 * times. A refusal (wrong type, too large, blocked, no room) is final.
 */
export async function withRetry<T>(work: () => Promise<T>, tools: Pick<Tools, 'pause' | 'stopped'>, report: (step: Step) => void): Promise<T> {
  let faults = 0;
  for (let attempt = 0; ; attempt++) {
    try {
      return await work();
    } catch (error) {
      const status = error instanceof ApiError ? error.status : -1;
      const lost = status === 0;
      const fault = status >= 500 || status === 429;
      if (tools.stopped() || (!lost && !(fault && ++faults < SERVER_TRIES))) throw error;
      const seconds = DELAYS[Math.min(attempt, DELAYS.length - 1)]!;
      report({ step: 'waiting', seconds });
      await tools.pause(seconds);
      if (tools.stopped()) throw error;
    }
  }
}

export async function saveBook(draft: Draft, file: File | null, tools: Tools, report: (step: Step) => void): Promise<void> {
  const withFile = file !== null && draft.rightsBasis !== 'no_file';
  await withRetry(async () => {
    report({ step: 'saving' });
    // The id was chosen here, so asking twice does not make two books.
    await tools.create({ ...draft, rightsConfirmed: withFile });
  }, tools, report);
  if (!withFile) return;
  // The whole trip is repeated: a half-sent file, or a lost answer, starts afresh.
  await withRetry(async () => {
    report({ step: 'uploading', percent: 0 });
    const uploadId = await tools.send(file, (percent) => report({ step: 'uploading', percent }));
    report({ step: 'checking' });
    await tools.finish(uploadId, draft.id);
  }, tools, report);
}
