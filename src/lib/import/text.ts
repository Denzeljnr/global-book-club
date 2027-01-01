// Working out a title and author from file names, text files and pasted lists.
export type Guess = { title: string; author: string };

const JUNK = /z-?lib|libgen|library genesis|anna'?s archive|e-?book|epub|\bpdf\b|mobi|retail|www\.|https?:|\.(com|org|net)\b|^\s*\d{1,3}\s*$|^\s*copy\s*$/i;

const tidy = (value: string) => value.replace(/\s+/g, ' ').replace(/^[\s\-–—_.,;:|]+|[\s\-–—_,;:|]+$/g, '').trim();

/** "Stoker, Bram" becomes "Bram Stoker". Anything else is left as it is. */
export function tidyAuthor(value: string): string {
  const name = tidy(value);
  const parts = name.split(',').map((p) => p.trim());
  const [last, first] = parts;
  if (parts.length !== 2 || !last || !first || /^(jr|sr|ii|iii|iv)\.?$/i.test(first)) return name;
  return last.split(' ').length <= 2 ? `${first} ${last}` : name;
}

/** Whether this reads like a person's name, such as "Mary Shelley" or "H. G. Wells". */
export function looksLikeName(value: string): boolean {
  const words = value.trim().split(/\s+/);
  if (words.length < 2 || words.length > 5) return false;
  return words.every((w) => /^(\p{Lu}[\p{L}'’.-]*|de|van|von|le|la|du|da|di|del|der)$/u.test(w)) && !/^(the|a|an)$/i.test(words[0]!);
}

const capitalise = (value: string) =>
  value === value.toLowerCase() || (value === value.toUpperCase() && value.length > 4)
    ? value.toLowerCase().replace(/(^|[\s([-])(\p{Ll})/gu, (_, before: string, letter: string) => before + letter.toUpperCase())
    : value;

export function fromFileName(filename: string): Guess {
  let name = filename.replace(/\.(epub|pdf|txt)$/i, '');
  name = name.replace(/[([{]([^)\]}]*)[)\]}]/g, (whole, inside: string) => (whole.startsWith('[') || JUNK.test(inside) ? ' ' : whole));
  name = name.replace(/\b(z-?lib(\.org)?|libgen(\.\w+)?|retail|ebook)\b/gi, ' ');
  // Names written_like_this or like-this carry no spaces of their own.
  name = name.replace(/__+/g, ' - ').replace(/_/g, ' ');
  if (!name.trim().includes(' ')) name = name.replace(/[-.+]/g, ' ');
  name = tidy(name);

  let title = name;
  let author = '';
  const dashed = name.split(/\s+[-–—]\s+/).map(tidy).filter(Boolean);
  if (dashed.length >= 2) {
    const [first, last] = [dashed[0]!, dashed.at(-1)!];
    // "Surname, Forename - Title", otherwise "Title - Author", which is what most libraries write.
    if (first.includes(',') && looksLikeName(tidyAuthor(first))) [author, title] = [first, dashed.slice(1).join(' - ')];
    else if (looksLikeName(tidyAuthor(last)) || !looksLikeName(first)) [title, author] = [dashed.slice(0, -1).join(' - '), last];
    else [author, title] = [first, dashed.slice(1).join(' - ')];
  } else {
    const by = /^(.+?)\s+by\s+(.+)$/i.exec(name);
    if (by && looksLikeName(capitalise(by[2]!))) [title, author] = [by[1]!, by[2]!];
  }
  return { title: capitalise(tidy(title)).slice(0, 200), author: capitalise(tidyAuthor(author)).slice(0, 200) };
}

/** One title per line, with an optional author: "Title - Author", "Title by Author" or "Title | Author". */
export function fromList(text: string): Guess[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(\d{1,3}[.)]\s+|[-*•]\s+)/, '').trim())
    .filter(Boolean)
    .map((line) => {
      let title = line;
      let author = '';
      const marked = /^(.+?)(?:\t+|\s*\|\s*|\s*;\s*|\s+[-–—]\s+)([^\t|;]+)$/.exec(line);
      const by = /^(.+)\s+by\s+(.+)$/i.exec(line);
      if (marked) [title, author] = [marked[1]!, marked[2]!];
      else if (by && looksLikeName(tidyAuthor(by[2]!))) [title, author] = [by[1]!, by[2]!];
      return { title: tidy(title.replace(/^["“](.*)["”]$/, '$1')).slice(0, 200), author: tidyAuthor(author).slice(0, 200) };
    })
    .filter((guess) => guess.title);
}

/** The "Title:" and "Author:" lines at the head of a text file, as Project Gutenberg writes them. */
export function fromTextHead(head: string): Partial<Guess> {
  const line = (label: string) => new RegExp(`^\\uFEFF?${label}:[ \\t]*(.+)$`, 'im').exec(head)?.[1]?.trim();
  const title = line('Title');
  const author = line('Author');
  return { ...(title ? { title: title.slice(0, 200) } : {}), ...(author ? { author: tidyAuthor(author).slice(0, 200) } : {}) };
}

/** Titles that programs put in a file by themselves, which say nothing about the book. */
export const isJunkTitle = (value: string) =>
  value.trim().length < 2 || /^(untitled|title|document\d*|unknown|cover)$|^microsoft (word|powerpoint)|\.(docx?|indd|pdf|tex|qxd|rtf|odt)$/i.test(value.trim());
export const isJunkAuthor = (value: string) => value.trim().length < 2 || /^(unknown( author)?|admin|administrator|user|owner|anonymous user|pc|windows user)$/i.test(value.trim());
