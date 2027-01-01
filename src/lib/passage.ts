// Finding a quoted passage again. Positions count every character except white space, so they are
// the same for the server's copy of a chapter and for the one on screen, however it is laid out.

export const QUOTE_MAX = 300;

export const squash = (text: string) => text.replace(/\s+/g, '');
export const collapse = (text: string) => text.replace(/\s+/g, ' ').trim();

export type Quote = {
  bookId: string;
  text: string;
  /** Chapter number and name; for a PDF, the page. */
  chapter: number | null;
  chapterTitle: string | null;
  page: number | null;
  start: number;
  length: number;
  /** How far through the chapter the passage begins, 0 to 1. */
  fraction: number;
  /** False once the book's file no longer contains the passage. */
  available: boolean;
};

/** Is the passage beyond what this reader has reached? `position` is their saved reading place. */
export function isAhead(quote: Pick<Quote, 'chapter' | 'page' | 'fraction'>, position: string | null): boolean {
  const [at = 0, fraction = 0] = (position ?? '0').split(':').map(Number);
  if (quote.page !== null) return quote.page > Math.max(at, 1);
  const chapter = quote.chapter ?? 0;
  // A screenful beyond the saved place has already been seen.
  return chapter > at || (chapter === at && quote.fraction > fraction + 0.1);
}

function textNodes(root: Node): Text[] {
  const walker = root.ownerDocument!.createTreeWalker(root, 4 /* text */);
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  return nodes;
}

/** The position, counted as above, of a point inside `root`. */
export function positionIn(root: Node, node: Node, offset: number): number {
  const range = root.ownerDocument!.createRange();
  range.setStart(root, 0);
  range.setEnd(node, offset);
  return squash(range.cloneContents().textContent ?? '').length;
}

/** Wraps the passage's text in elements made by `create`, one per piece of text it covers. */
export function wrapPassage(root: Node, start: number, length: number, create: () => HTMLElement): HTMLElement[] {
  const wrapped: HTMLElement[] = [];
  let seen = 0;
  for (const node of textNodes(root)) {
    const text = node.data;
    let from = -1;
    let to = -1;
    for (let i = 0; i < text.length; i++) {
      if (/\s/.test(text[i]!)) continue;
      if (seen >= start && seen < start + length) {
        if (from < 0) from = i;
        to = i + 1;
      }
      seen += 1;
    }
    if (from >= 0) {
      const piece = node.splitText(from);
      piece.splitText(to - from);
      const element = create();
      piece.replaceWith(element);
      element.append(piece);
      wrapped.push(element);
    }
    if (seen >= start + length) break;
  }
  return wrapped;
}
