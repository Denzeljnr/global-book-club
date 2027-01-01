// Reading PDFs on the server. The browser build of PDF.js is not used here.
type PdfJs = typeof import('pdfjs-dist');

async function load(): Promise<PdfJs> {
  // PDF.js expects these from a browser; text extraction never draws, so stand-ins are enough.
  const globals = globalThis as unknown as Record<string, unknown>;
  globals.DOMMatrix ??= class {};
  // Loading the worker here means PDF.js does not go looking for its file at run time.
  globals.pdfjsWorker ??= await import('pdfjs-dist/legacy/build/pdf.worker.mjs' as string);
  return (await import('pdfjs-dist/legacy/build/pdf.mjs' as string)) as PdfJs;
}

export async function openPdf(bytes: Uint8Array) {
  const pdfjs = await load();
  // A copy: PDF.js takes ownership of the buffer it is given.
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes), disableFontFace: true, verbosity: 0 });
  return { task, document: await task.promise };
}

/** The text of every page, in order. */
export async function pdfPages(bytes: Uint8Array): Promise<string[]> {
  const { task, document } = await openPdf(bytes);
  try {
    const pages: string[] = [];
    for (let number = 1; number <= document.numPages; number++) {
      const page = await document.getPage(number);
      const content = await page.getTextContent();
      pages.push(content.items.map((item) => ('str' in item ? item.str + (item.hasEOL ? '\n' : '') : '')).join(''));
    }
    return pages;
  } finally {
    await task.destroy();
  }
}
