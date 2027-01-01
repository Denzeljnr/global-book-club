// Refuses PDFs that can run scripts, start programs or carry other files inside them.
import { inflateSync } from 'node:zlib';
import { badRequest } from '../errors';

const FORBIDDEN = /\/(JavaScript|JS|Launch|EmbeddedFiles?)(?![A-Za-z0-9])/;
const MAX_UNPACKED = 20 * 1024 * 1024;

/** PDF names may spell letters as #xx; undo that before looking for them. */
const names = (text: string) => text.replace(/#([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));

export function checkPdfSafety(bytes: Uint8Array): void {
  const source = Buffer.from(bytes).toString('latin1');
  const refuse = (why: string) => badRequest(`This PDF cannot be accepted: ${why}.`);
  const outside: string[] = [];
  let unpacked = 0;
  let from = 0;
  // Look at everything except the contents of streams, which are pictures and page drawings,
  // but do open object streams: they hold ordinary objects in compressed form.
  const stream = /stream\r?\n/g;
  for (let match = stream.exec(source); match; match = stream.exec(source)) {
    if (source.slice(match.index - 3, match.index) === 'end') continue;
    const end = source.indexOf('endstream', stream.lastIndex);
    if (end < 0) break;
    const head = source.slice(from, match.index);
    outside.push(head);
    const dictionary = names(head.slice(head.lastIndexOf(' obj')));
    if (/\/ObjStm(?![A-Za-z])/.test(dictionary)) {
      const filter = /\/Filter\s*\[?\s*\/(\w+)/.exec(dictionary)?.[1];
      let body = source.slice(stream.lastIndex, end);
      if (filter === 'FlateDecode' && !/\/DecodeParms/.test(dictionary)) {
        try {
          const inflated = inflateSync(Buffer.from(body, 'latin1'), { maxOutputLength: MAX_UNPACKED - unpacked });
          unpacked += inflated.length;
          body = inflated.toString('latin1');
        } catch {
          throw refuse('part of it could not be checked');
        }
      } else if (filter) {
        throw refuse('part of it could not be checked');
      }
      outside.push(body);
    }
    from = end + 'endstream'.length;
    stream.lastIndex = from;
  }
  outside.push(source.slice(from));
  const text = names(outside.join('\n'));
  if (/\/Encrypt(?![A-Za-z])/.test(text)) throw refuse('it is password protected, so it cannot be checked');
  const found = FORBIDDEN.exec(text)?.[1];
  if (found) {
    throw refuse(found === 'Launch' ? 'it can start other programs' : found.startsWith('Embedded') ? 'it has other files inside it' : 'it contains scripts');
  }
}
