import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { db, disconnectDb } from '@/server/db';
import { prepareCover } from '@/server/books/cover';
import { attachFile, finishCoverUpload, resetCover, startUpload } from '@/server/services/books';
import { createClub, joinClub, ownerClubAction } from '@/server/services/clubs';
import { finishClubUpload, startClubUpload, clubBytes } from '@/server/services/club-reads';
import { removeBookForViolation } from '@/server/services/moderation';
import { GET as coverRoute } from '@/app/api/covers/[bookId]/route';
import { PATCH as editRoute } from '@/app/api/clubs/[clubId]/books/[bookId]/route';
import { POST as saveRoute, DELETE as designedRoute } from '@/app/api/clubs/[clubId]/books/[bookId]/cover/route';
import { POST as startRoute } from '@/app/api/clubs/[clubId]/books/[bookId]/cover/upload/route';
import { createBooks, createMember, cookieFor, genreIds, params, request, resetDatabase } from '../helpers';
import { epub, zip } from '../fixtures';

beforeEach(resetDatabase);
afterAll(disconnectDb);

type Person = Awaited<ReturnType<typeof createMember>>;
const picture = (width: number, height: number, background = '#e8d24a') =>
  sharp({ create: { width, height, channels: 3, background } });
const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};

const epubWithCover = async (cover: Buffer) =>
  zip([
    ['mimetype', 'application/epub+zip'],
    ['META-INF/container.xml', '<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>'],
    ['OEBPS/content.opf', '<package><manifest><item id="c" href="c.xhtml" media-type="application/xhtml+xml"/><item id="pic" href="cover.png" media-type="image/png" properties="cover-image"/></manifest><spine><itemref idref="c"/></spine></package>'],
    ['OEBPS/c.xhtml', '<html xmlns="http://www.w3.org/1999/xhtml"><body><h1>One</h1><p>Words.</p></body></html>'],
    ['OEBPS/cover.png', cover],
  ]);

async function upload(userId: string, bytes: Buffer) {
  const started = await startUpload(userId, 'cover.jpg', bytes.length);
  await db().upload.update({ where: { id: started.uploadId }, data: { bytes: new Uint8Array(bytes) } });
  return started.uploadId;
}

describe('preparing a cover picture', () => {
  it('turns a phone photo the right way up, fits the book shape and drops hidden details', async () => {
    const photo = await picture(1600, 800)
      .jpeg()
      .withExif({ IFD0: { Copyright: 'SECRET-OWNER' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '51/1 30/1 0/1' } })
      .withMetadata({ orientation: 6 })
      .toBuffer();
    expect((await sharp(photo).metadata()).exif).toBeDefined();
    const cover = await prepareCover(photo);
    const meta = await sharp(cover.bytes).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(['webp', 600, 900]);
    expect(meta.exif).toBeUndefined();
    expect(Buffer.from(cover.bytes).includes('SECRET-OWNER')).toBe(false);
    expect(cover.bytes.length).toBeLessThan(100_000);
    // Dark enough for the shelf's cream lettering, even from a bright yellow picture.
    expect((luminance('#f6efdc') + 0.05) / (luminance(cover.colour) + 0.05)).toBeGreaterThanOrEqual(4.5);
  });

  it('shows all of a wide picture rather than stretching or cutting it', async () => {
    const red = await picture(300, 300, '#ff0000').png().toBuffer();
    const wide = await picture(900, 300, '#0000ff').composite([{ input: red, left: 0, top: 0, blend: 'over' }]).png().toBuffer();
    const { data, info } = await sharp((await prepareCover(wide)).bytes).raw().toBuffer({ resolveWithObject: true });
    // The red left third is still there at the left edge of the middle row.
    const at = (info.width * 450 + 5) * info.channels;
    expect(data[at]).toBeGreaterThan(200);
    expect(data[at + 2]).toBeLessThan(80);
  });

  it('refuses unsafe and broken files', async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    const gif = await picture(10, 10).gif().toBuffer();
    const fake = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.from('<?php echo 1; ?>')]);
    for (const bytes of [svg, gif, fake]) await expect(prepareCover(bytes)).rejects.toThrow(/JPG, PNG or WebP/);
    await expect(prepareCover(Buffer.alloc(5 * 1024 * 1024 + 1))).rejects.toThrow(/at most 5 MB/);
    const bomb = await picture(8000, 7000).png().toBuffer();
    await expect(prepareCover(bomb)).rejects.toThrow(/JPG, PNG or WebP/);
  });
});

describe('the book’s cover', () => {
  it('takes an EPUB’s own, lets the admin replace it, and goes back to the design', async () => {
    const admin = await createMember({ role: 'admin' });
    const [book] = await createBooks('poetry', 1);
    const now = () => db().book.findUniqueOrThrow({ where: { id: book!.id } });
    await db().book.update({ where: { id: book!.id }, data: { rightsBasis: 'own_work' } });
    await attachFile(book!.id, await epubWithCover(await picture(600, 900, '#2040a0').png().toBuffer()), 'b.epub');
    const first = await now();
    expect(first.coverImage).toContain(`/api/covers/${book!.id}`);
    expect(first.coverColour).toMatch(/^#[0-9a-f]{6}$/);

    await finishCoverUpload(admin.id, await upload(admin.id, await picture(600, 900, '#a02020').jpeg().toBuffer()), book!.id);
    expect((await now()).coverColour).not.toBe(first.coverColour);
    expect(await db().bookCover.count()).toBe(1);
    expect(await db().upload.count()).toBe(0);

    await resetCover(admin.id, book!.id);
    expect(await now()).toMatchObject({ coverImage: null, coverColour: null });
    expect(await db().bookCover.count()).toBe(0);
  });

  it('keeps a book without a usable cover in its design', async () => {
    const [book] = await createBooks('poetry', 1);
    await db().book.update({ where: { id: book!.id }, data: { rightsBasis: 'own_work' } });
    await attachFile(book!.id, await epubWithCover(Buffer.from('not a picture')), 'b.epub');
    expect((await db().book.findUniqueOrThrow({ where: { id: book!.id } })).coverImage).toBeNull();
    await attachFile(book!.id, await epub(['<p>No cover here.</p>']), 'b.epub');
    expect((await db().book.findUniqueOrThrow({ where: { id: book!.id } })).coverImage).toBeNull();
  });
});

async function clubWithBook(owner: Person, name: string) {
  const host = await createMember({ name: `${name} host` });
  const member = await createMember({ name: `${name} member` });
  const { id } = await createClub(host.id, { name, description: `All about ${name}.` });
  await ownerClubAction(owner.id, id, { action: 'approve' });
  const { inviteCode } = await db().club.findUniqueOrThrow({ where: { id } });
  await joinClub(member.id, inviteCode!, '10.0.0.1');
  const file = await epub([`<h1>${name}</h1><p>Text of ${name}.</p>`]);
  const started = await startClubUpload(host.id, id, 'b.epub', file.length);
  await db().upload.update({ where: { id: started.uploadId }, data: { bytes: new Uint8Array(file) } });
  const [genreId] = await genreIds('mystery');
  const { bookId } = await finishClubUpload(host.id, id, started.uploadId, { title: `${name} book`, author: 'H', genreId: genreId!, description: 'x' });
  return { id, host, member, bookId };
}

/** Sends a picture the way the Host's form does. */
async function sendClubCover(person: Person, clubId: string, bookId: string, bytes: Buffer) {
  const cookie = await cookieFor(person);
  const where = params({ clubId, bookId });
  const start = await startRoute(request('POST', '/x', { cookie, body: { filename: 'c.png', size: bytes.length, rightsConfirmed: true } }), where);
  if (start.status !== 200) return start;
  const { uploadId } = (await start.json()) as { uploadId: string };
  await db().upload.update({ where: { id: uploadId }, data: { bytes: new Uint8Array(bytes) } });
  return saveRoute(request('POST', '/x', { cookie, body: { uploadId } }), where);
}

describe('private club covers', () => {
  it('are seen only by that club’s members and changed only by its Host', async () => {
    const owner = await createMember({ role: 'admin' });
    const a = await clubWithBook(owner, 'Alpha');
    const b = await clubWithBook(owner, 'Beta');
    const png = await picture(600, 900).png().toBuffer();
    const before = await clubBytes(a.id);
    expect((await sendClubCover(a.host, a.id, a.bookId, png)).status).toBe(200);
    // It counts towards the club's space.
    expect(await clubBytes(a.id)).toBeGreaterThan(before);

    const see = async (person: Person) =>
      (await coverRoute(request('GET', '/x', { cookie: await cookieFor(person) }), params({ bookId: a.bookId }))).status;
    expect(await see(a.host)).toBe(200);
    expect(await see(a.member)).toBe(200);
    for (const outsider of [b.host, b.member, owner, await createMember()]) expect(await see(outsider)).toBe(404);
    expect((await coverRoute(request('GET', '/x'), params({ bookId: a.bookId }))).status).toBe(401);

    // Another club's Host cannot touch it, even by naming their own club.
    for (const clubId of [a.id, b.id]) {
      expect((await sendClubCover(b.host, clubId, a.bookId, png)).status).toBe(404);
      const cookie = await cookieFor(b.host);
      const where = params({ clubId, bookId: a.bookId });
      const [genreId] = await genreIds('mystery');
      const body = { title: 'Taken', author: 'x', genreId, description: 'x' };
      expect((await editRoute(request('PATCH', '/x', { cookie, body }), where)).status).toBe(404);
      expect((await designedRoute(request('DELETE', '/x', { cookie }), where)).status).toBe(404);
    }
    expect((await sendClubCover(a.member, a.id, a.bookId, png)).status).toBe(404);
    expect(await db().bookCover.count()).toBe(1);

    await removeBookForViolation(owner.id, a.bookId);
    expect(await db().bookCover.count()).toBe(0);
    expect(await see(a.member)).toBe(404);
  });

  it('are refused when they would not fit in the club’s space', async () => {
    const owner = await createMember({ role: 'admin' });
    const a = await clubWithBook(owner, 'Full');
    await db().bookFile.update({ where: { bookId: a.bookId }, data: { size: 200 * 1024 * 1024 } });
    const response = await sendClubCover(a.host, a.id, a.bookId, await picture(600, 900).png().toBuffer());
    expect(response.status).toBe(413);
    expect(await db().bookCover.count()).toBe(0);
  });
});
