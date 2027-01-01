import { route } from '@/server/http';

export const POST = route({ access: 'public' }, async ({ setSession }) => {
  await setSession(null);
  return { next: '/' };
});
