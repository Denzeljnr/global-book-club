import { z } from 'zod';
import { route } from '@/server/http';
import { dismissResetNotice } from '@/server/services/notices';

export const DELETE = route({ access: 'member', allowPasswordChange: true }, async ({ params, user }) => {
  await dismissResetNotice(user.id, z.uuid().catch('00000000-0000-0000-0000-000000000000').parse(params.noticeId));
});
