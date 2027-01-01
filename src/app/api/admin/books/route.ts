import { route } from '@/server/http';
import { bookSchema, createBook } from '@/server/services/books';

export const POST = route({ access: 'admin', body: bookSchema }, async ({ body, user }) => createBook(user.id, body));
