import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api';
import { isDuplicate } from '@/lib/import/duplicates';
import { epubDetails } from '@/lib/import/epub';
import { suggestGenre } from '@/lib/import/genre';
import { saveBook, type Draft, type Tools } from '@/lib/import/save';
import { fromFileName, fromList, fromTextHead, isJunkAuthor, isJunkTitle } from '@/lib/import/text';
import { selectBooks, selectForLateJoiner, type SelectionMember } from '@/server/services/assignment';
import { zip } from '../fixtures';

describe('file names', () => {
  it.each([
    ['Dracula - Bram Stoker.epub', 'Dracula', 'Bram Stoker'],
    ['Bram Stoker - Dracula.epub', 'Dracula', 'Bram Stoker'],
    ['Stoker, Bram - Dracula.pdf', 'Dracula', 'Bram Stoker'],
    ['the_great_gatsby.txt', 'The Great Gatsby', ''],
    ['pride-and-prejudice (1).epub', 'Pride And Prejudice', ''],
    ['Emma by Jane Austen [retail] (z-lib.org).epub', 'Emma', 'Jane Austen'],
    ['Stand by Me.pdf', 'Stand by Me', ''],
    ['Frankenstein__Mary Shelley.epub', 'Frankenstein', 'Mary Shelley'],
  ])('%s', (name, title, author) => {
    expect(fromFileName(name)).toEqual({ title, author });
  });

  it('knows titles and authors that programs make up', () => {
    expect(['untitled', 'Microsoft Word - draft', 'scan.docx'].map(isJunkTitle)).toEqual([true, true, true]);
    expect(isJunkAuthor('Administrator')).toBe(true);
    expect(isJunkTitle('Emma')).toBe(false);
  });
});

describe('pasted lists and text files', () => {
  it('takes one book a line, with or without an author', () => {
    expect(fromList('1. Dracula - Bram Stoker\n\nEmma by Jane Austen\r\n- Stand by Me\nWalden | Thoreau, Henry David\n"Ulysses"')).toEqual([
      { title: 'Dracula', author: 'Bram Stoker' },
      { title: 'Emma', author: 'Jane Austen' },
      { title: 'Stand by Me', author: '' },
      { title: 'Walden', author: 'Henry David Thoreau' },
      { title: 'Ulysses', author: '' },
    ]);
  });

  it('reads the head of a Project Gutenberg text', () => {
    expect(fromTextHead('\uFEFFThe Project Gutenberg eBook\r\n\r\nTitle: Emma\r\nAuthor: Jane Austen\r\n')).toEqual({ title: 'Emma', author: 'Jane Austen' });
    expect(fromTextHead('Chapter 1')).toEqual({});
  });
});

it('reads an EPUB’s own title, author and subjects without opening the rest', async () => {
  const opf =
    '<package xmlns:dc="http://purl.org/dc/elements/1.1/"><metadata><dc:title>Dracula</dc:title><dc:creator>Bram Stoker</dc:creator><dc:subject>Vampires -- Fiction</dc:subject><dc:subject>Horror tales</dc:subject></metadata></package>';
  const book = await zip([
    ['mimetype', 'application/epub+zip'],
    ['META-INF/container.xml', '<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>'],
    ['OEBPS/content.opf', opf],
  ]);
  expect(await epubDetails(new Blob([new Uint8Array(book)]))).toEqual({ title: 'Dracula', author: 'Bram Stoker', subjects: ['Vampires -- Fiction', 'Horror tales'] });
  expect(await epubDetails(new Blob(['not a zip at all']))).toEqual({ subjects: [] });
});

describe('duplicates', () => {
  const same = (a: [string, string], b: [string, string]) => isDuplicate({ title: a[0], author: a[1] }, { title: b[0], author: b[1] });

  it('sees through spelling, articles, subtitles and name order', () => {
    expect(same(['Frankenstien', 'Mary Shelley'], ['Frankenstein', 'Shelley, Mary'])).toBe(true);
    expect(same(['The Brothers Karamazov', 'Fyodor Dostoevsky'], ['Brothers Karamazov', 'F. Dostoyevsky'])).toBe(true);
    expect(same(['Frankenstein: or, The Modern Prometheus', 'Mary Shelley'], ['Frankenstein', ''])).toBe(true);
    expect(same(['Les Misérables', 'Victor Hugo'], ['les miserables', 'Hugo'])).toBe(true);
  });

  it('keeps different books apart', () => {
    expect(same(['Emma', 'Jane Austen'], ['Emma', 'Charlotte Smith'])).toBe(false);
    expect(same(['Poems Volume 1', 'A. Poet'], ['Poems Volume 2', 'A. Poet'])).toBe(false);
    expect(same(['Dune', 'Frank Herbert'], ['Dubliners', 'James Joyce'])).toBe(false);
    expect(same(['Emma', ''], ['Erma', ''])).toBe(false);
  });
});

it('suggests a genre and says when it is guessing', () => {
  expect(suggestGenre('Dracula', ['Vampires -- Fiction', 'Horror tales'])).toEqual({ slug: 'gothic', sure: true });
  expect(suggestGenre('Selected Poems', [])).toEqual({ slug: 'poetry', sure: true });
  expect(suggestGenre('Something', ['Love stories', 'Detective and mystery stories']).sure).toBe(false);
  expect(suggestGenre('Something', [])).toEqual({ slug: 'drama', sure: false });
});

describe('saving over an unreliable connection', () => {
  const draft: Draft = { id: 'b', title: 't', author: 'a', genreId: 'g', externalUrl: '', rightsBasis: 'own_work' };
  const file = new File(['x'], 'x.txt');
  const tools = (over: Partial<Tools> = {}): Tools => ({
    create: vi.fn(async () => {}),
    send: vi.fn(async () => 'u'),
    finish: vi.fn(async () => {}),
    pause: vi.fn(async () => {}),
    stopped: () => false,
    ...over,
  });

  it('waits out a lost connection, however long, and starts the file again', async () => {
    let lost = 8;
    const t = tools({
      send: vi.fn(async () => {
        if (lost-- > 0) throw new ApiError('offline', 0);
        return 'u';
      }),
    });
    const steps: string[] = [];
    await saveBook(draft, file, t, (s) => steps.push(s.step));
    expect(t.send).toHaveBeenCalledTimes(9);
    expect(t.create).toHaveBeenCalledTimes(1);
    expect(steps).toContain('waiting');
    expect(t.finish).toHaveBeenCalledWith('u', 'b');
  });

  it('tries a server fault three times and a refusal once', async () => {
    const fault = tools({ finish: vi.fn(async () => { throw new ApiError('boom', 500); }) });
    await expect(saveBook(draft, file, fault, () => {})).rejects.toThrow('boom');
    expect(fault.finish).toHaveBeenCalledTimes(3);
    const refused = tools({ finish: vi.fn(async () => { throw new ApiError('blocked', 400); }) });
    await expect(saveBook(draft, file, refused, () => {})).rejects.toThrow('blocked');
    expect(refused.finish).toHaveBeenCalledTimes(1);
  });

  it('sends no file for a details-only book', async () => {
    const t = tools();
    await saveBook({ ...draft, rightsBasis: 'no_file' }, file, t, () => {});
    expect(t.send).not.toHaveBeenCalled();
    expect(t.create).toHaveBeenCalledWith(expect.objectContaining({ rightsConfirmed: false }));
  });
});

describe('assignment prefers a book that opens in the app', () => {
  const member = (id: string, genreIds = ['g']): SelectionMember => ({ id, genreIds, history: new Map() });
  const books = [{ id: 'plain', genreId: 'g' }, { id: 'readable', genreId: 'g', readable: true }];

  it('when the choices are otherwise equal', () => {
    expect(selectBooks([member('a'), member('b')], books, 20).groups[0]!.bookId).toBe('readable');
    expect(selectForLateJoiner(member('a'), books, [], 20)).toEqual({ newGroupForBookId: 'readable', repeat: false });
    const open = [{ id: '1', bookId: 'plain', size: 4 }, { id: '2', bookId: 'readable', size: 4 }];
    expect(selectForLateJoiner(member('a'), books, open, 20)).toEqual({ groupId: '2', bookId: 'readable' });
  });

  it('but never over what the member asked for or has not read', () => {
    const other = [{ id: 'plain', genreId: 'g' }, { id: 'readable', genreId: 'other', readable: true }];
    expect(selectBooks([member('a')], other, 20).groups[0]!.bookId).toBe('plain');
    const read = { ...member('a'), history: new Map([['readable', 1]]) };
    expect(selectForLateJoiner(read, books, [], 20)).toEqual({ newGroupForBookId: 'plain', repeat: false });
  });
});
