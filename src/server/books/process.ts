import { badRequest } from '../errors';
import { detectFileType } from './detect';
import { parseEpub } from './epub';
import { parseTxt } from './txt';
import { checkPdfSafety } from './pdf-safety';
import { MAX_FILE_BYTES } from './limits';
import type { Chapter } from './sanitise';

export async function processBookFile(bytes: Uint8Array, filename: string) {
  if (bytes.length > MAX_FILE_BYTES) throw badRequest('Files can be at most 15 MB.');
  const fileType = detectFileType(bytes, filename);
  if (fileType === 'pdf') checkPdfSafety(bytes);
  let chapters: Chapter[] = [];
  if (fileType === 'epub') chapters = await parseEpub(bytes);
  if (fileType === 'txt') chapters = parseTxt(new TextDecoder().decode(bytes));
  return { fileType, chapters };
}
