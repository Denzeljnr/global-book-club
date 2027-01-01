// What a chosen file says about itself. Nothing leaves the browser here.
import { epubDetails } from './epub';
import { fromFileName, fromTextHead, isJunkAuthor, isJunkTitle, tidyAuthor } from './text';

export type FileDetails = { title: string; author: string; subjects: string[]; fromName: boolean };

async function pdfDetails(file: File) {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.mjs';
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), verbosity: 0 });
  try {
    const info = (await (await task.promise).getMetadata()).info as { Title?: string; Author?: string; Subject?: string };
    return { title: info.Title, author: info.Author, subjects: info.Subject ? [info.Subject] : [] };
  } finally {
    await task.destroy();
  }
}

export async function readFileDetails(file: File, maxBytes: number): Promise<FileDetails> {
  const named = fromFileName(file.name);
  let found: { title?: string; author?: string; subjects?: string[] } = {};
  try {
    const name = file.name.toLowerCase();
    if (name.endsWith('.epub')) found = await epubDetails(file);
    else if (name.endsWith('.txt')) found = fromTextHead(await file.slice(0, 8192).text());
    // A very large PDF is not opened just to read its title: it cannot be uploaded anyway.
    else if (name.endsWith('.pdf') && file.size <= maxBytes * 2) found = await pdfDetails(file);
  } catch {
    // A damaged file still has a name; the server says what is wrong with it if it is uploaded.
  }
  const title = found.title && !isJunkTitle(found.title) ? found.title.trim().slice(0, 200) : '';
  const author = found.author && !isJunkAuthor(found.author) ? tidyAuthor(found.author).slice(0, 200) : '';
  return { title: title || named.title, author: author || named.author, subjects: found.subjects ?? [], fromName: !title };
}
