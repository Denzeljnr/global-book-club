const port = 3100;

export const E2E = {
  port,
  url: `http://localhost:${port}`,
  admin: {
    email: 'librarian@example.test',
    name: 'Librarian',
    initialPassword: 'e2e-initial-password',
    newPassword: 'e2e-changed-password',
  },
};
