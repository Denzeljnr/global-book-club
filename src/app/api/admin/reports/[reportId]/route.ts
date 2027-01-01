import { z } from 'zod';
import { route } from '@/server/http';
import { dismissReport } from '@/server/services/admin';

export const PATCH = route({ access: 'admin' }, async ({ params, user }) => {
  await dismissReport(user.id, z.uuid().parse(params.reportId));
});
