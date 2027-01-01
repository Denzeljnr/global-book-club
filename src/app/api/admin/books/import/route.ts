import { route } from '@/server/http';
import { draftSchema, saveDraft } from '@/server/services/book-import';

export const POST = route({ access: 'admin', body: draftSchema }, async ({ body, user }) => saveDraft(user.id, body));
