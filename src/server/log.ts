/** Server logging. Never pass passwords, tokens or message text. */
export function logError(context: string, error: unknown): void {
  const detail = error instanceof Error ? `${error.name}: ${error.stack ?? error.message}` : String(error);
  // Prisma error messages can echo query arguments, so keep only the error class and code for them.
  if (error instanceof Error && error.name.startsWith('PrismaClient')) {
    const code = (error as { code?: string }).code ?? '';
    console.error(`[error] ${context}: ${error.name} ${code}`);
    return;
  }
  console.error(`[error] ${context}: ${detail}`);
}

export function logInfo(message: string): void {
  console.log(`[info] ${message}`);
}
