import path from 'node:path';

const port = 3100;

/** Present while a database started for these tests needs stopping. */
export const DATABASE_MARKER = path.join(process.cwd(), '.data', 'e2e-started-database');

export const E2E = {
  port,
  supabasePort: 3101,
  openLibraryPort: 3102,
  url: `http://localhost:${port}`,
  admin: {
    email: 'librarian@example.test',
    name: 'Librarian',
    initialPassword: 'e2e-initial-password',
    newPassword: 'e2e-changed-password',
  },
};
