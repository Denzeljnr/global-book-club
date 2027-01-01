import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { db, isUniqueViolation, type Tx } from '../db';
import { env } from '../env';
import { AppError, badRequest, conflict, forbidden, notFound } from '../errors';
import { fakeVerify, hashPassword, verifyPassword } from '../auth/password';
import { mailer } from '../adapters/email';
import { logError } from '../log';
import { pauseClubsWithoutHost } from './clubs';

export const emailSchema = z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address.').max(200));
export const passwordSchema = z
  .string()
  .min(8, 'Use at least 8 characters for your password.')
  .max(200, 'That password is too long.');
export const nameSchema = z.string().trim().min(1, 'Enter your name.').max(80, 'Use 80 characters or fewer.');

const taken = () => conflict('An account with this email already exists. Try logging in.');
const sessionFields = { id: true, tokenVersion: true, role: true, mustChangePassword: true } as const;

export async function signUp(input: { name: string; email: string; password: string; inGeneralClub?: boolean }) {
  const email = emailSchema.parse(input.email);
  // Only the seed may create the admin, so nobody can claim it by registering first.
  if (email === env().ADMIN_EMAIL) throw taken();
  try {
    return await db().user.create({
      data: { name: input.name, email, passwordHash: await hashPassword(input.password), inGeneralClub: input.inGeneralClub },
      select: sessionFields,
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw taken();
    throw error;
  }
}

export async function logIn(email: string, password: string) {
  const user = await db().user.findUnique({
    where: { email: email.trim().toLowerCase() },
    select: { ...sessionFields, passwordHash: true, suspendedAt: true },
  });
  const wrong = new AppError(401, 'That email and password do not match.', 'wrong_credentials');
  if (!user) {
    await fakeVerify(password);
    throw wrong;
  }
  if (!(await verifyPassword(user.passwordHash, password))) throw wrong;
  if (user.suspendedAt) throw forbidden('This account is suspended. Contact the admin.');
  return { id: user.id, tokenVersion: user.tokenVersion, role: user.role, mustChangePassword: user.mustChangePassword };
}

async function requirePassword(userId: string, password: string) {
  const user = await db().user.findUnique({ where: { id: userId }, select: { passwordHash: true, role: true } });
  if (!user) throw notFound('Your account');
  if (!(await verifyPassword(user.passwordHash, password))) throw badRequest('Your current password is not correct.');
  return user;
}

const passwordUpdate = async (password: string) => ({
  passwordHash: await hashPassword(password),
  tokenVersion: { increment: 1 },
  mustChangePassword: false,
});

/** Returns the new token version so the current session can be re-issued; all others end. */
export async function changePassword(userId: string, current: string, next: string) {
  await requirePassword(userId, current);
  if (current === next) throw badRequest('Choose a password different from your current one.');
  return db().user.update({ where: { id: userId }, data: await passwordUpdate(next), select: sessionFields });
}

export async function changeName(userId: string, name: string) {
  await db().user.update({ where: { id: userId }, data: { name } });
}

/** Removes personal data. Chat messages stay, with no author. */
export async function deleteAccount(userId: string, password: string) {
  const user = await requirePassword(userId, password);
  if (user.role === 'admin') throw forbidden('The admin account cannot be deleted.');
  await pauseClubsWithoutHost(userId);
  await db().user.delete({ where: { id: userId } });
}

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export async function createResetLink(userId: string, alongside?: (tx: Tx) => Promise<unknown>): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  const now = new Date();
  await db().$transaction(async (tx) => {
    await tx.passwordResetToken.updateMany({ where: { userId, usedAt: null }, data: { usedAt: now } });
    await tx.passwordResetToken.create({
      data: { userId, tokenHash: hashToken(token), expiresAt: new Date(now.getTime() + 60 * 60 * 1000) },
    });
    await alongside?.(tx);
  });
  // The token travels in the fragment, so it is never written to server access logs.
  return `${new URL(env().APP_URL).origin}/reset-password#${token}`;
}

/**
 * The visible result is identical whether or not the account exists. The returned `deliver`
 * function does the slow work and should run after the response is sent.
 */
export function requestPasswordReset(email: string): { emailAvailable: boolean; deliver: () => Promise<void> } {
  const mail = mailer();
  return {
    emailAvailable: mail !== null,
    deliver: async () => {
      if (!mail) return;
      try {
        const user = await db().user.findUnique({ where: { email }, select: { id: true, suspendedAt: true } });
        if (!user || user.suspendedAt) return;
        const link = await createResetLink(user.id);
        await mail.send({
          to: email,
          subject: 'Reset your Global Book Club password',
          text: `Open this link within one hour to choose a new password:\n\n${link}\n\nIf you did not ask for this, you can ignore it.`,
        });
      } catch (error) {
        logError('password reset email', error);
      }
    },
  };
}

export async function resetPassword(token: string, password: string) {
  const invalid = badRequest('This reset link is invalid or has expired. Ask for a new one.');
  const data = await passwordUpdate(password);
  await db().$transaction(async (tx) => {
    const now = new Date();
    const tokenHash = hashToken(token);
    // Claiming the token in one statement makes it single use even for simultaneous requests.
    const claimed = await tx.passwordResetToken.updateMany({
      where: { tokenHash, usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    });
    if (claimed.count !== 1) throw invalid;
    const { userId } = await tx.passwordResetToken.findUniqueOrThrow({ where: { tokenHash }, select: { userId: true } });
    await tx.user.update({ where: { id: userId }, data });
  });
}

/** Creates the admin if missing. Never changes an existing account's password. */
export async function seedAdmin(values: { email?: string; name?: string; password?: string }): Promise<string> {
  const email = values.email?.trim().toLowerCase();
  if (!email) return 'ADMIN_EMAIL is not set: no admin was created.';
  const existing = await db().user.findUnique({ where: { email }, select: { role: true } });
  if (existing) {
    return existing.role === 'admin'
      ? 'Admin already exists.'
      : 'WARNING: ADMIN_EMAIL belongs to a member account. It was not changed.';
  }
  if (!values.password || values.password.length < 8) {
    return 'ADMIN_INITIAL_PASSWORD must have at least 8 characters: no admin was created.';
  }
  await db().user.create({
    data: {
      email: emailSchema.parse(email),
      name: values.name?.trim() || 'Admin',
      role: 'admin',
      passwordHash: await hashPassword(values.password),
      mustChangePassword: true,
    },
  });
  return 'Admin created. The password must be changed at first login.';
}
