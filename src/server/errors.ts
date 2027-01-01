/** An error whose message is safe to show to the person using the app. */
export class AppError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code = 'error',
  ) {
    super(message);
  }
}

export const notFound = (what = 'That page') => new AppError(404, `${what} could not be found.`, 'not_found');
export const forbidden = (message = 'You do not have access to this.') => new AppError(403, message, 'forbidden');
export const badRequest = (message: string) => new AppError(400, message, 'bad_request');
export const conflict = (message: string) => new AppError(409, message, 'conflict');
