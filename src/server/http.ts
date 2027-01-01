import { z } from 'zod';
import { env } from './env';
import { AppError, forbidden } from './errors';
import { logError } from './log';
import { readCookie, SESSION_COOKIE, sessionCookie, signSession, userFromToken, type SessionUser } from './auth/session';

type Access = 'public' | 'member' | 'admin';

export type Context<Body, A extends Access> = {
  request: Request;
  url: URL;
  params: Record<string, string>;
  body: Body;
  user: A extends 'public' ? SessionUser | null : SessionUser;
  ip: string;
  /** Sets or clears the session cookie on the response. */
  setSession: (user: { id: string; tokenVersion: number } | null) => Promise<void>;
};

type Options<Schema extends z.ZodType, A extends Access> = {
  access: A;
  body?: Schema;
  /** Allowed while the account still has to change its initial password. */
  allowPasswordChange?: boolean;
  maxBytes?: number;
};

export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return false;
  try {
    const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
    return new URL(origin).host === host || origin === new URL(env().APP_URL).origin;
  } catch {
    return false;
  }
}

export function clientIp(request: Request): string {
  return request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'local';
}

const json = (status: number, data: unknown, headers = new Headers()) => {
  headers.set('Cache-Control', 'no-store');
  return Response.json(data, { status, headers });
};

async function readBody(request: Request, maxBytes: number): Promise<unknown> {
  if (Number(request.headers.get('content-length') ?? 0) > maxBytes) {
    throw new AppError(413, 'That is too large.');
  }
  const text = await request.text();
  if (text.length > maxBytes) throw new AppError(413, 'That is too large.');
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new AppError(400, 'The request could not be read.');
  }
}

/** Wraps a route handler with origin, authentication, role and input checks. */
export function route<A extends Access, Schema extends z.ZodType = z.ZodType<undefined>>(
  options: Options<Schema, A>,
  handler: (ctx: Context<z.output<Schema>, A>) => Promise<unknown>,
) {
  return async (request: Request, segment?: { params?: Promise<Record<string, string | string[] | undefined>> }): Promise<Response> => {
    const headers = new Headers();
    try {
      if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method) && !isSameOrigin(request)) {
        throw forbidden('This request came from another site and was blocked.');
      }
      const user = await userFromToken(readCookie(request.headers.get('cookie'), SESSION_COOKIE));
      if (options.access !== 'public') {
        if (!user) throw new AppError(401, 'Please log in to continue.', 'unauthenticated');
        if (options.access === 'admin' && user.role !== 'admin') throw forbidden();
        if (user.mustChangePassword && !options.allowPasswordChange) {
          throw new AppError(403, 'Change your password before continuing.', 'password_change_required');
        }
      }
      let body: unknown;
      if (options.body) {
        const parsed = options.body.safeParse(await readBody(request, options.maxBytes ?? 64 * 1024));
        if (!parsed.success) {
          const issue = parsed.error.issues[0];
          throw new AppError(400, issue?.message ?? 'Check the form and try again.', 'invalid_input');
        }
        body = parsed.data;
      }
      const resolved = (await segment?.params) ?? {};
      const result = await handler({
        request,
        url: new URL(request.url),
        params: resolved as Record<string, string>,
        body: body as z.output<Schema>,
        user: user as Context<unknown, A>['user'],
        ip: clientIp(request),
        setSession: async (next) => {
          headers.append('Set-Cookie', sessionCookie(next ? await signSession(next) : null));
        },
      });
      if (result instanceof Response) return result;
      return json(200, result ?? { ok: true }, headers);
    } catch (error) {
      if (error instanceof AppError) return json(error.status, { error: error.message, code: error.code });
      logError(`${request.method} ${new URL(request.url).pathname}`, error);
      return json(500, { error: 'Something went wrong on our side. Please try again.', code: 'server_error' });
    }
  };
}
