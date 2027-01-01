export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { env } = await import('@/server/env');
  env(); // Stop at once, with a clear message, if configuration is missing.
  const { ensureCycleIsCurrent } = await import('@/server/services/cycles');
  const { logError } = await import('@/server/log');
  // Catch up after sleeping. Not awaited, so a slow database does not delay the first request.
  void ensureCycleIsCurrent().catch((error) => logError('startup cycle check', error));
}
