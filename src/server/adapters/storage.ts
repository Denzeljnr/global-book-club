import { db, type Tx } from '../db';
import type { FileType } from '@/generated/prisma/client';

export type StoredFile = { fileType: FileType; filename: string; size: number; bytes: Uint8Array };

/**
 * Book files live in PostgreSQL because serverless hosts have no lasting disk. To move to
 * S3-compatible storage, implement this interface (see docs/DEPLOY.md).
 */
export interface FileStorage {
  put(bookId: string, file: Omit<StoredFile, 'size'>, tx?: Tx): Promise<void>;
  get(bookId: string): Promise<StoredFile | null>;
}

export const storage: FileStorage = {
  async put(bookId, { fileType, filename, bytes }, tx = db()) {
    const data = { fileType, filename, size: bytes.length, bytes: new Uint8Array(bytes) };
    await tx.bookFile.upsert({ where: { bookId }, create: { bookId, ...data }, update: data, select: { id: true } });
  },
  async get(bookId) {
    return db().bookFile.findUnique({
      where: { bookId },
      select: { fileType: true, filename: true, size: true, bytes: true },
    });
  },
};
