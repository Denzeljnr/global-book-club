// Reads an EPUB's own details in the browser. Only the few parts needed are taken from the file.
import { DomUtils, parseDocument } from 'htmlparser2';

const MAX_PART = 2 * 1024 * 1024;

async function readEntry(file: Blob, wanted: string): Promise<string | null> {
  const tailStart = Math.max(0, file.size - 65_557);
  const tail = new DataView(await file.slice(tailStart).arrayBuffer());
  let end = tail.byteLength - 22;
  while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) return null;
  const size = tail.getUint32(end + 12, true);
  const offset = tail.getUint32(end + 16, true);
  if (size > MAX_PART) return null;
  const directory = new DataView(await file.slice(offset, offset + size).arrayBuffer());
  for (let at = 0; at + 46 <= directory.byteLength && directory.getUint32(at, true) === 0x02014b50; ) {
    const method = directory.getUint16(at + 10, true);
    const packed = directory.getUint32(at + 20, true);
    const unpacked = directory.getUint32(at + 24, true);
    const nameLength = directory.getUint16(at + 28, true);
    const name = new TextDecoder().decode(new Uint8Array(directory.buffer, at + 46, nameLength));
    if (name === wanted) {
      if (unpacked > MAX_PART || packed > MAX_PART) return null;
      const local = directory.getUint32(at + 42, true);
      const header = new DataView(await file.slice(local, local + 30).arrayBuffer());
      const start = local + 30 + header.getUint16(26, true) + header.getUint16(28, true);
      const data = file.slice(start, start + packed);
      if (method === 0) return data.text();
      if (method !== 8) return null;
      return new Response(data.stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
    }
    at += 46 + nameLength + directory.getUint16(at + 30, true) + directory.getUint16(at + 32, true);
  }
  return null;
}

export async function epubDetails(file: Blob): Promise<{ title?: string; author?: string; subjects: string[] }> {
  const xml = async (name: string) => {
    const text = await readEntry(file, name);
    return text === null ? null : parseDocument(text, { xmlMode: true });
  };
  const container = await xml('META-INF/container.xml');
  if (!container) return { subjects: [] };
  const local = (name: string) => name.split(':').pop()!.toLowerCase();
  const path = DomUtils.findAll((el) => local(el.name) === 'rootfile', container.children)[0]?.attribs['full-path'];
  const opf = path ? await xml(path) : null;
  if (!opf) return { subjects: [] };
  const all = (name: string) =>
    DomUtils.findAll((el) => el.name.toLowerCase() === `dc:${name}`, opf.children)
      .map((el) => DomUtils.textContent(el).replace(/\s+/g, ' ').trim())
      .filter(Boolean);
  const creators = all('creator');
  return { title: all('title')[0]?.slice(0, 200), author: creators.slice(0, 2).join(' and ').slice(0, 200) || undefined, subjects: all('subject').slice(0, 30) };
}
