import { z } from 'zod';
import { route } from '@/server/http';
import { updateSettings } from '@/server/services/admin';

const schema = z.object({
  automaticCycles: z.boolean().optional(),
  autoApproveClubs: z.boolean().optional(),
  maxGroupSize: z.number().int().min(3, 'Groups need room for at least 3.').max(100).optional(),
});

export const PATCH = route({ access: 'admin', body: schema }, async ({ body, user }) => {
  await updateSettings(user.id, body);
});
