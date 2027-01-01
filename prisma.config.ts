import 'dotenv/config';
import { defineConfig } from 'prisma/config';
import { localDatabaseUrl } from './scripts/local-db-url';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  // Migrations need a session connection (Supabase port 5432), not the transaction pooler.
  datasource: { url: process.env.DIRECT_URL || process.env.DATABASE_URL || localDatabaseUrl() },
});
