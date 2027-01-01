import yauzl from 'yauzl';
import { badRequest } from '../errors';
import { MAX_ENTRY_BYTES, MAX_UNPACKED_BYTES, MAX_ZIP_ENTRIES } from './limits';

const unsafe = () => badRequest('This EPUB is not safe to open.');

export function isSafeZipPath(name: string): boolean {
  return !name.startsWith('/') && !name.includes('\\') && !/^[a-z]:/i.test(name) && !name.split('/').includes('..');
}

/** Lists a zip from memory, refusing oversized archives and escaping paths. Nothing is written to disk. */
export async function openZip(bytes: Uint8Array) {
  const zip = await new Promise<yauzl.ZipFile>((resolve, reject) => {
    yauzl.fromBuffer(Buffer.from(bytes), { lazyEntries: true }, (error, file) =>
      error || !file ? reject(badRequest('This EPUB file is damaged.')) : resolve(file),
    );
  });
  const entries = new Map<string, yauzl.Entry>();
  await new Promise<void>((resolve, reject) => {
    let total = 0;
    let count = 0;
    zip.on('entry', (entry: yauzl.Entry) => {
      total += entry.uncompressedSize;
      count += 1;
      if (count > MAX_ZIP_ENTRIES || entry.uncompressedSize > MAX_ENTRY_BYTES || total > MAX_UNPACKED_BYTES) {
        return reject(badRequest('This EPUB is too large once unpacked.'));
      }
      if (!isSafeZipPath(entry.fileName)) return reject(unsafe());
      entries.set(entry.fileName, entry);
      zip.readEntry();
    });
    zip.on('end', resolve);
    // yauzl itself reports traversal paths and inconsistent sizes as errors.
    zip.on('error', () => reject(unsafe()));
    zip.readEntry();
  });

  return {
    has: (name: string) => entries.has(name),
    read(name: string): Promise<Buffer> {
      const entry = entries.get(name);
      if (!entry) return Promise.reject(badRequest('This EPUB is missing some of its files.'));
      return new Promise((resolve, reject) => {
        zip.openReadStream(entry, (error, stream) => {
          if (error || !stream) return reject(unsafe());
          const chunks: Buffer[] = [];
          let size = 0;
          stream.on('data', (chunk: Buffer) => {
            size += chunk.length;
            if (size > MAX_ENTRY_BYTES) stream.destroy(unsafe());
            else chunks.push(chunk);
          });
          stream.on('error', () => reject(unsafe()));
          stream.on('end', () => resolve(Buffer.concat(chunks)));
        });
      });
    },
  };
}
