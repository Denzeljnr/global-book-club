import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { db, disconnectDb } from '@/server/db';
import { resetEnvCache, parseEnv } from '@/server/env';
import { createResetLink, deleteAccount, requestPasswordReset, resetPassword, seedAdmin } from '@/server/services/accounts';
import { userFromToken } from '@/server/auth/session';
import { adminResetLink, setSuspended } from '@/server/services/admin';
import { POST as signupRoute } from '@/app/api/auth/signup/route';
import { POST as loginRoute } from '@/app/api/auth/login/route';
import { PUT as passwordRoute } from '@/app/api/account/password/route';
import { PATCH as nameRoute } from '@/app/api/account/route';
import { PATCH as settingsRoute } from '@/app/api/admin/settings/route';
import { dismissResetNotice, resetNotices } from '@/server/services/notices';
import { POST as resetLinkRoute } from '@/app/api/admin/members/[userId]/reset-link/route';
import { createMember, cookieFor, request, resetDatabase } from '../helpers';

const ADMIN = { email: 'librarian@example.test', name: 'Librarian', password: 'initial-password-1' };
const signup = (email: string, password = 'correct horse') =>
  signupRoute(request('POST', '/api/auth/signup', { body: { name: 'Ada', email, password } }));
const login = (email: string, password: string) =>
  loginRoute(request('POST', '/api/auth/login', { body: { email, password } }));
const cookieOf = (response: Response) => response.headers.get('set-cookie')!.split(';')[0]!;
const tokenOf = (cookie: string) => cookie.slice(cookie.indexOf('=') + 1);
const rename = (cookie: string | undefined, origin?: string | null) =>
  nameRoute(request('PATCH', '/api/account', { body: { name: 'New' }, cookie, origin }));

beforeEach(async () => {
  resetEnvCache();
  await resetDatabase();
});
afterAll(disconnectDb);

describe('sign-up and login', () => {
  it('stores the email in lower case, hashes the password and sets a protected cookie', async () => {
    const response = await signup('Ada@Example.Test');
    expect(response.status).toBe(200);
    const header = response.headers.get('set-cookie')!;
    expect(header).toContain('HttpOnly');
    expect(header).toContain('SameSite=Lax');
    const user = await db().user.findUniqueOrThrow({ where: { email: 'ada@example.test' } });
    expect(user.passwordHash).toMatch(/^\$argon2id\$/);
    expect(user.role).toBe('member');
    expect((await login('ADA@example.test', 'correct horse')).status).toBe(200);
  });

  it('refuses short passwords, duplicates and wrong credentials', async () => {
    expect((await signup('a@example.test', 'short')).status).toBe(400);
    expect((await signup('a@example.test')).status).toBe(200);
    expect((await signup('A@example.test')).status).toBe(409);
    const wrong = await login('a@example.test', 'nope-nope-nope');
    const unknown = await login('nobody@example.test', 'nope-nope-nope');
    expect(wrong.status).toBe(401);
    expect(await wrong.json()).toEqual(await unknown.json());
  });

  it('rejects ADMIN_EMAIL at public sign-up, whether or not the admin exists yet', async () => {
    expect((await signup('Librarian@Example.Test')).status).toBe(409);
    expect(await db().user.count()).toBe(0);
    await seedAdmin(ADMIN);
    expect((await signup(ADMIN.email)).status).toBe(409);
  });

  it('rate limits repeated login attempts', async () => {
    await signup('a@example.test');
    const statuses = [];
    for (let i = 0; i < 11; i++) statuses.push((await login('a@example.test', 'wrong-password')).status);
    expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
    expect(statuses[10]).toBe(429);
  });
});

describe('admin seed', () => {
  it('creates the admin once and never overwrites the password', async () => {
    await seedAdmin(ADMIN);
    const first = await db().user.findUniqueOrThrow({ where: { email: ADMIN.email } });
    expect(first).toMatchObject({ role: 'admin', mustChangePassword: true });
    await seedAdmin({ ...ADMIN, password: 'a-different-password' });
    const second = await db().user.findUniqueOrThrow({ where: { email: ADMIN.email } });
    expect(second.passwordHash).toBe(first.passwordHash);
    expect(await db().user.count()).toBe(1);
  });

  it('forces a password change before anything else', async () => {
    await seedAdmin(ADMIN);
    const response = await login(ADMIN.email, ADMIN.password);
    expect(await response.clone().json()).toEqual({ next: '/change-password' });
    const cookie = cookieOf(response);
    const blocked = await settingsRoute(request('PATCH', '/api/admin/settings', { body: { maxGroupSize: 10 }, cookie }));
    expect(blocked.status).toBe(403);
    const changed = await passwordRoute(
      request('PUT', '/api/account/password', { body: { currentPassword: ADMIN.password, newPassword: 'a-new-password' }, cookie }),
    );
    expect(changed.status).toBe(200);
    const after = await settingsRoute(
      request('PATCH', '/api/admin/settings', { body: { maxGroupSize: 10 }, cookie: cookieOf(changed) }),
    );
    expect(after.status).toBe(200);
  });
});

describe('sessions', () => {
  it('end on every other device after a password change', async () => {
    await signup('a@example.test');
    const phone = cookieOf(await login('a@example.test', 'correct horse'));
    const laptop = cookieOf(await login('a@example.test', 'correct horse'));
    const changed = await passwordRoute(
      request('PUT', '/api/account/password', { body: { currentPassword: 'correct horse', newPassword: 'battery staple' }, cookie: laptop }),
    );
    expect(changed.status).toBe(200);
    expect((await rename(phone)).status).toBe(401);
    expect((await rename(laptop)).status).toBe(401);
    expect((await rename(cookieOf(changed))).status).toBe(200);
    expect((await login('a@example.test', 'correct horse')).status).toBe(401);
  });

  it('end when the member is suspended, and login is refused', async () => {
    await signup('a@example.test');
    const cookie = cookieOf(await login('a@example.test', 'correct horse'));
    const admin = await createMember({ role: 'admin' });
    const user = await db().user.findUniqueOrThrow({ where: { email: 'a@example.test' } });
    await setSuspended(admin.id, user.id, true);
    expect((await rename(cookie)).status).toBe(401);
    expect((await login('a@example.test', 'correct horse')).status).toBe(403);
    await setSuspended(admin.id, user.id, false);
    expect((await rename(cookie)).status).toBe(401);
    expect(await userFromToken(tokenOf(cookie))).toBeNull();
  });
});

describe('roles and origin', () => {
  it('protects admin routes on the server', async () => {
    const member = await createMember();
    const admin = await createMember({ role: 'admin' });
    const call = (cookie?: string) =>
      settingsRoute(request('PATCH', '/api/admin/settings', { body: { maxGroupSize: 10 }, cookie }));
    expect((await call()).status).toBe(401);
    expect((await call(await cookieFor(member))).status).toBe(403);
    expect((await call(await cookieFor(admin))).status).toBe(200);
    expect(await db().auditLog.count({ where: { adminId: admin.id, action: 'settings.update' } })).toBe(1);
  });

  it('blocks state changes from other sites', async () => {
    const cookie = await cookieFor(await createMember());
    expect((await rename(cookie, 'https://evil.example')).status).toBe(403);
    expect((await rename(cookie, null)).status).toBe(403);
    expect((await rename(cookie)).status).toBe(200);
  });
});

describe('password reset', () => {
  const tokenFrom = (link: string) => link.split('#')[1]!;

  it('stores only a hash and works exactly once', async () => {
    const member = await createMember();
    const token = tokenFrom(await createResetLink(member.id));
    const stored = await db().passwordResetToken.findFirstOrThrow();
    expect(stored.tokenHash).not.toBe(token);
    expect(stored.expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(3_600_000);
    const results = await Promise.allSettled([resetPassword(token, 'new-password-1'), resetPassword(token, 'new-password-2')]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    await expect(resetPassword(token, 'new-password-3')).rejects.toThrow(/invalid or has expired/);
    expect((await db().user.findUniqueOrThrow({ where: { id: member.id } })).tokenVersion).toBe(1);
  });

  it('expires, and a newer link replaces an older one', async () => {
    const member = await createMember();
    const older = tokenFrom(await createResetLink(member.id));
    const newer = tokenFrom(await createResetLink(member.id));
    await expect(resetPassword(older, 'new-password-1')).rejects.toThrow();
    await db().passwordResetToken.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    await expect(resetPassword(newer, 'new-password-1')).rejects.toThrow();
  });

  it('does not reveal whether an email exists', async () => {
    const member = await createMember();
    const known = requestPasswordReset(member.email);
    const unknown = requestPasswordReset('nobody@example.test');
    expect(known.emailAvailable).toBe(unknown.emailAvailable);
    await known.deliver();
    await unknown.deliver();
    expect(await db().passwordResetToken.count()).toBe(1);
  });

  it('lets the admin create a link for a member but not for the admin', async () => {
    const admin = await createMember({ role: 'admin' });
    const member = await createMember();
    expect(await adminResetLink(admin.id, member.id, 'Locked out')).toContain('/reset-password#');
    await expect(adminResetLink(admin.id, admin.id, 'Locked out')).rejects.toThrow();
    expect(await db().adminResetNotice.count()).toBe(1);
  });

  it('needs a reason and a confirmation, and records the reason', async () => {
    const admin = await createMember({ role: 'admin' });
    const member = await createMember();
    const cookie = await cookieFor(admin);
    const call = async (body: unknown) =>
      resetLinkRoute(request('POST', '/x', { cookie, body }), { params: Promise.resolve({ userId: member.id }) });
    expect((await call({ confirm: true })).status).toBe(400);
    expect((await call({ confirm: true, reason: '  ' })).status).toBe(400);
    expect((await call({ reason: 'Asked by phone' })).status).toBe(400);
    expect(await db().passwordResetToken.count()).toBe(0);
    expect(await db().adminResetNotice.count()).toBe(0);
    expect((await call({ confirm: true, reason: 'Asked by phone' })).status).toBe(200);
    expect(await db().auditLog.findFirstOrThrow({ where: { action: 'member.reset_link' } })).toMatchObject({
      adminId: admin.id, target: member.id, reason: 'Asked by phone',
    });
  });

  it('keeps telling the member after the link is used, until they dismiss it themselves', async () => {
    const admin = await createMember({ role: 'admin' });
    const member = await createMember();
    const other = await createMember();
    const link = await adminResetLink(admin.id, member.id, 'Locked out');
    await resetPassword(link.split('#')[1]!, 'new-password-1');
    const [notice] = await resetNotices(member.id);
    expect(notice!.createdAt).toBeInstanceOf(Date);
    expect(await resetNotices(other.id)).toEqual([]);
    await expect(dismissResetNotice(other.id, notice!.id)).rejects.toThrow(/could not be found/);
    await dismissResetNotice(member.id, notice!.id);
    expect(await resetNotices(member.id)).toEqual([]);
  });
});

describe('deleting an account', () => {
  it('removes personal data and needs the password', async () => {
    await signup('a@example.test');
    const user = await db().user.findUniqueOrThrow({ where: { email: 'a@example.test' } });
    await expect(deleteAccount(user.id, 'wrong')).rejects.toThrow();
    await deleteAccount(user.id, 'correct horse');
    expect(await db().user.count()).toBe(0);
  });
});

describe('environment', () => {
  it('explains what is missing and has no default secret in production', () => {
    expect(() => parseEnv({ NODE_ENV: 'production' })).toThrow(/JWT_SECRET[\s\S]*CRON_SECRET/);
    expect(() =>
      parseEnv({ VERCEL: '1', VERCEL_ENV: 'production', VERCEL_PROJECT_PRODUCTION_URL: 'x.vercel.app', NODE_ENV: 'production', DATABASE_URL: 'postgresql://x', JWT_SECRET: 'x'.repeat(40), CRON_SECRET: 'y'.repeat(40) }),
    ).toThrow(/SUPABASE_URL/);
  });
});
