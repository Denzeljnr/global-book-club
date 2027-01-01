import 'dotenv/config';
import { disconnectDb } from '@/server/db';
import { seedAll } from '@/server/seed';

try {
  await seedAll();
} finally {
  await disconnectDb();
}
