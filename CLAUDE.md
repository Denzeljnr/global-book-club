# Global Book Club

Monthly book club: members get one book per cycle and a private group chat. Spec: `PROMPT.md` (not committed).
Hosting was changed by the owner to **Vercel + Supabase**; `docs/DECISIONS.md` overrides the spec where they differ.

## Commands

- `npm run dev`: local PostgreSQL (port 54329, data in `.data/`), migrations, seed, Next dev server. Creates `.env` if missing.
- `npm run test`: Vitest (unit + integration), one database per worker (`gbc_test_N`).
- `npm run test:e2e`: Playwright against the production build (port 3100, database `gbc_e2e`). Run `npm run build` first.
- `npm run verify`: typecheck, lint, tests, build, e2e. Must pass before any commit is pushed.
- `npm run seed:demo`: sample data (local databases only).
- `npm run setup:production`, `backup`, `restore`: act on the LIVE project via `.env.production.local` (`--local` for this computer's database). Never run them against live without being asked.

## Architecture

- `src/server/services`: all business logic. `route()` in `src/server/http.ts` wraps every API handler (origin, auth, role, Zod).
- `src/server/adapters`: email, file storage, realtime. `services/assignment.ts` is the pure book-selection algorithm.
- `src/server/books`: upload type detection, EPUB/TXT parsing, sanitising.
- `src/app`: pages (check access with `requireUser` / `requireAdmin` in each page) and `/api` routes.
- `prisma/`: schema and migrations. Client is generated into `src/generated`.

## Rules

- Server-side access checks on every request; refusals for other people's things answer 404.
- Who may see what is decided in `services/access.ts`. The site admin gets no way into private clubs: no chats, members' pages or books (except the logged moderation route and reported messages).
- General-club queries must filter `clubId: null` (cycles, books, groups); member queries use `visibleAssignments`.
- Anything that creates or ends assignments runs inside `withCycleLock`.
- Tables live in the `app` schema (`@@schema("app")`); every new one needs `ENABLE ROW LEVEL SECURITY` in its migration and no policies. Never use the Supabase Data API.
- Realtime carries only an event type and message id; never put message text or member data on a channel.
- Run Next.js through `scripts/run.ts`, so `.env.production.local` is never loaded.
- No `loading.tsx` above a page that can call `notFound()` (it would answer 200).
- Never log passwords, tokens or message text. Never commit `.env*` (except the example).
- No bash-only npm scripts. Do not weaken tests to get a pass.
