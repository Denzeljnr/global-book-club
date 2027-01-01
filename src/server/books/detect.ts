import { badRequest } from '../errors';
import type { FileType } from '@/generated/prisma/client';

const startsWith = (bytes: Uint8Array, magic: number[], at = 0) => magic.every((value, i) => bytes[at + i] === value);

function isPlainText(bytes: Uint8Array): boolean {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return false;
  }
  // Binary formats contain control characters that prose never does.
  return text.trim().length > 0 && !/[\u0000-\u0008\u000e-\u001a\u001c-\u001f]/.test(text);
}

/** The type according to the content. The file name must agree with it. */
export function detectFileType(bytes: Uint8Array, filename: string): FileType {
  const extension = filename.toLowerCase().split('.').pop();
  let type: FileType | null = null;
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) type = 'pdf';
  else if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])) type = 'epub';
  else if (isPlainText(bytes)) type = 'txt';
  if (!type) throw badRequest('Upload an EPUB, PDF or plain UTF-8 text file.');
  if (type !== extension) {
    throw badRequest(`The file name ends in ".${extension}" but the content is not that type.`);
  }
  return type;
}

export function detectImageType(bytes: Uint8Array): 'image/png' | 'image/jpeg' | 'image/webp' | null {
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47])) return 'image/png';
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)) return 'image/webp';
  return null;
}
