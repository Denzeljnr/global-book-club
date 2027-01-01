import { jwtVerify, SignJWT } from 'jose';
import { db } from '../db';
import { env } from '../env';

export const SESSION_COOKIE = 'gbc_session';
const MAX_AGE = 60 * 60 * 24 * 30;

const key = () => new TextEncoder().encode(env().JWT_SECRET);

export function signSession(user: { id: string; tokenVersion: number }): Promise<string> {
  return new SignJWT({ tv: user.tokenVersion })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime(`${MAX_AGE}s`)
    .sign(key());
}

export type SessionUser = {
  id: string;
  name: string;
  email: string;
  role: 'member' | 'admin';
  mustChangePassword: boolean;
  tokenVersion: number;
};

/** Checks signature, expiry, tokenVersion and suspension against the database. */
export async function userFromToken(token: string | undefined): Promise<SessionUser | null> {
  if (!token) return null;
  let subject: string;
  let version: unknown;
  try {
    const { payload } = await jwtVerify(token, key(), { algorithms: ['HS256'] });
    subject = payload.sub ?? '';
    version = payload.tv;
  } catch {
    return null;
  }
  const user = await db().user.findUnique({
    where: { id: subject },
    select: { id: true, name: true, email: true, role: true, mustChangePassword: true, tokenVersion: true, suspendedAt: true },
  });
  if (!user || user.suspendedAt || user.tokenVersion !== version) return null;
  const { id, name, email, role, mustChangePassword, tokenVersion } = user;
  return { id, name, email, role, mustChangePassword, tokenVersion };
}

export function sessionCookie(token: string | null): string {
  const parts = [
    `${SESSION_COOKIE}=${token ?? ''}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${token ? MAX_AGE : 0}`,
  ];
  if (env().isProduction) parts.push('Secure');
  return parts.join('; ');
}

export function readCookie(header: string | null, name: string): string | undefined {
  for (const part of (header ?? '').split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return rest.join('=');
  }
  return undefined;
}
