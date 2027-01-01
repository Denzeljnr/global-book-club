import { z } from 'zod';
import { route } from '@/server/http';
import { bookSchema, deleteBook, setBookActive, updateBook } from '@/server/services/books';

export const PUT = route({ access: 'admin', body: bookSchema }, async ({ params, body, user }) => {
  await updateBook(user.id, z.uuid().parse(params.bookId), body);
});

export const PATCH = route({ access: 'admin', body: z.object({ isActive: z.boolean() }) }, async ({ params, body, user }) => {
  await setBookActive(user.id, z.uuid().parse(params.bookId), body.isActive);
});

export const DELETE = route({ access: 'admin' }, async ({ params, user }) => {
  await deleteBook(user.id, z.uuid().parse(params.bookId));
});
