import { route } from '@/server/http';
import { lookUpBook, lookupSchema } from '@/server/services/open-library';

export const POST = route({ access: 'admin', body: lookupSchema }, async ({ body }) => lookUpBook(body));
