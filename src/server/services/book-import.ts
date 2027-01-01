// Books added many at a time. Each arrives as an inactive draft, for the admin to check and activate.
import { z } from 'zod';
import { db, isUniqueViolation } from '../db';
import { badRequest, conflict } from '../errors';
import { audit } from './audit';

export const draftSchema = z.object({
  id: z.uuid(),
  title: z.string().trim().min(1, 'Enter a title.').max(200),
  author: z.string().trim().min(1, 'Enter an author.').max(200),
  genreId: z.uuid('Choose a genre.'),
  externalUrl: z.union([z.url({ protocol: /^https$/, message: 'Use a full https:// address.' }).max(500), z.literal('')]),
  rightsBasis: z.enum(['public_domain', 'licensed', 'own_work', 'no_file']),
  rightsConfirmed: z.boolean().default(false),
});

/** Safe to repeat: the same id updates the same draft, so a lost answer makes no second copy. */
export async function saveDraft(adminId: string, input: z.infer<typeof draftSchema>) {
  const { id, externalUrl, rightsConfirmed, ...fields } = input;
  const hasRights = fields.rightsBasis !== 'no_file';
  if (hasRights && !rightsConfirmed) throw badRequest('Choose the rights basis for this book before adding its file.');
  if (!(await db().genre.findUnique({ where: { id: fields.genreId }, select: { id: true } }))) throw badRequest('Choose a genre from the list.');
  const data = { ...fields, externalUrl: externalUrl || null, rightsConfirmedAt: hasRights ? new Date() : null };
  const update = () => db().book.updateMany({ where: { id, clubId: null, isDraft: true }, data });
  if ((await update()).count) return { id };
  try {
    await db().book.create({ data: { ...data, id, description: '', isActive: false, isDraft: true }, select: { id: true } });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    // Either the same request arrived twice at once, or the book is no longer a draft.
    if (!(await update()).count) throw conflict('This book has already been saved and activated.');
    return { id };
  }
  await audit(adminId, 'book.import', id);
  return { id };
}

export const activateSchema = z.object({ ids: z.array(z.uuid()).min(1, 'Choose at least one book.').max(500) });

export async function activateDrafts(adminId: string, ids: string[]) {
  const activated = await db().$transaction(async (tx) => {
    const drafts = await tx.book.findMany({ where: { id: { in: ids }, clubId: null, isDraft: true, removedAt: null }, select: { id: true } });
    await tx.book.updateMany({ where: { id: { in: drafts.map((d) => d.id) } }, data: { isActive: true, isDraft: false } });
    await tx.auditLog.createMany({ data: drafts.map((d) => ({ adminId, action: 'book.activate', target: d.id })) });
    return drafts.length;
  });
  return { activated };
}

export const listDrafts = () =>
  db().book.findMany({
    where: { clubId: null, isDraft: true, removedAt: null },
    orderBy: [{ createdAt: 'asc' }, { title: 'asc' }],
    take: 500,
    select: {
      id: true, title: true, author: true, coverImage: true, rightsBasis: true,
      genre: { select: { name: true } },
      file: { select: { fileType: true } },
    },
  });

export const countDrafts = () => db().book.count({ where: { clubId: null, isDraft: true, removedAt: null } });

/** Titles and authors already in the general library, for spotting duplicates in the browser. */
export const libraryNames = () => db().book.findMany({ where: { clubId: null, removedAt: null }, select: { title: true, author: true } });

/** Books the general club could be given now, by genre. */
export async function activeByGenre() {
  const genres = await db().genre.findMany({
    orderBy: { name: 'asc' },
    select: { id: true, name: true, _count: { select: { books: { where: { isActive: true, clubId: null, hiddenAt: null } } } } },
  });
  return genres.map((g) => ({ id: g.id, name: g.name, books: g._count.books }));
}
