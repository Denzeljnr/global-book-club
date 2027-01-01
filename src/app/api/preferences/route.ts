import { route } from '@/server/http';
import { preferenceSchema, savePreferences } from '@/server/services/onboarding';

export const PUT = route({ access: 'member', body: preferenceSchema }, async ({ body, user }) => {
  await savePreferences(user.id, body);
  return { next: '/dashboard' };
});
