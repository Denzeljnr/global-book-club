// Sample members and messages for trying the app and taking screenshots. Never for production.
import 'dotenv/config';
import { randomUUID } from 'node:crypto';

const url = process.env.DATABASE_URL ?? '';
const local = ['127.0.0.1', 'localhost'].includes(URL.canParse(url) ? new URL(url).hostname : '');
if (process.env.NODE_ENV === 'production' || process.env.VERCEL || !local) {
  console.error('seed:demo only runs against a local database outside production. Nothing was changed.');
  process.exit(1);
}

const { db, disconnectDb } = await import('@/server/db');
const { seedAll } = await import('@/server/seed');
const { hashPassword } = await import('@/server/auth/password');
const { startCycle, endCycle } = await import('@/server/services/cycles');
const { savePreferences } = await import('@/server/services/onboarding');
const { sendMessage } = await import('@/server/services/chat');
const { rateBook } = await import('@/server/services/ratings');

const PASSWORD = 'demo-password-123';
const PEOPLE = [
  ['Amara', 'mystery'], ['Bede', 'mystery'], ['Chiyo', 'mystery'], ['Dmitri', 'gothic'], ['Efua', 'gothic'], ['Farid', 'gothic'],
] as const;

try {
  await seedAll();
  if (await db().user.findUnique({ where: { email: 'amara@demo.test' } })) {
    console.log('Demo data is already there.');
  } else {
    const genres = new Map((await db().genre.findMany()).map((g) => [g.slug, g.id]));
    const passwordHash = await hashPassword(PASSWORD);
    const members = [];
    for (const [name, genre] of PEOPLE) {
      const user = await db().user.create({ data: { name, email: `${name.toLowerCase()}@demo.test`, passwordHash } });
      await savePreferences(user.id, { genreIds: [genres.get(genre)!], readingFrequency: 'moderate', format: 'digital' });
      members.push(user);
    }
    const running = await db().cycle.findFirst({ where: { status: 'active' } });
    if (!running) {
      // One finished month, so there is a history to look at.
      await startCycle({ now: new Date(Date.now() - 40 * 86_400_000) });
      await endCycle();
      for (const user of members) {
        const past = await db().assignment.findFirst({ where: { userId: user.id, cycle: { status: 'archived' } } });
        if (past) await rateBook(user.id, past.bookId, 4);
      }
      if (!(await db().cycle.findFirst({ where: { status: 'active' } }))) await startCycle();
    }
    const amara = await db().assignment.findFirst({ where: { userId: members[0]!.id, cycle: { status: 'active' } } });
    const lines = [
      [1, 'I have just started. The opening is slower than I expected, in a good way.', false],
      [2, 'Same here. I keep rereading the first page.', false],
      [1, 'Wait until the middle. The narrator is not telling us everything.', true],
      [0, 'No hints! I am only on chapter three.', false],
    ] as const;
    for (const [who, content, isSpoiler] of lines) {
      await sendMessage({ id: members[who]!.id, role: 'member' }, amara!.groupId, { content, isSpoiler, clientId: randomUUID() });
    }
    console.log(`Demo members created: ${PEOPLE.map(([n]) => `${n.toLowerCase()}@demo.test`).join(', ')}. Password: ${PASSWORD}`);
  }
} finally {
  await disconnectDb();
}
