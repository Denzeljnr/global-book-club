import { route } from '@/server/http';
import { previewCycle } from '@/server/services/cycles';

export const GET = route({ access: 'admin' }, async () => previewCycle());
