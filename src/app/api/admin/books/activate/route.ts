import { route } from '@/server/http';
import { activateDrafts, activateSchema } from '@/server/services/book-import';

export const POST = route({ access: 'admin', body: activateSchema }, async ({ body, user }) => activateDrafts(user.id, body.ids));
