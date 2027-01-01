# Decisions

## Hosting: Vercel + Supabase (free plans)

The owner changed hosting in chat (Render/Neon, then Railway, then Vercel/Supabase). `PROMPT.md`
on disk was not changed, so where it mentions Render, Neon or `render.yaml`, this section wins.

| PROMPT.md says | What is built instead | Why |
| --- | --- | --- |
| Custom Node server with Socket.io | Plain Next.js. A `Realtime` interface: Supabase Realtime Broadcast in production, Server-Sent Events from an in-memory bus locally and in tests | Vercel runs many short-lived instances. Socket.io there closes every 5 minutes and cannot fan out between instances without an extra relay |
| Socket events validated with Zod | All chat writes are REST calls validated with Zod. Realtime carries only an event type and a message id | No message text or member data passes through a public channel |
| Render Blueprint | `vercel.json` with build command, daily cron and region `lhr1` (London, next to the database) | Vercel has no Blueprint |
| Bind to `PORT`, shutdown signal | Handled by Vercel; local scripts stop PostgreSQL cleanly | Serverless |
| In-process timer | Not used. `ensureCycleIsCurrent()` runs on dashboard open, server start, Vercel Cron and GitHub Actions | A serverless instance cannot hold a timer |
| 15 MB upload through the server | The browser PUTs the file to a signed Supabase Storage address; the server then checks it | Vercel rejects request bodies over 4.5 MB |
| Files in the database | Private Supabase Storage bucket; downloads and PDFs use 60 second signed addresses made after the access check. Without Supabase (local), files stay in PostgreSQL | Owner's requirement; 1 GB free storage against a 500 MB database |
| In-memory rate limiting | Rate limits stored in PostgreSQL | Instances do not share memory |

## Supabase security

- App tables are in the `app` schema, which the Data API does not serve. The Data API is also switched off on the project, and nothing here uses it.
- Every table, including the migration history in `public`, has row level security with no policies. `anon` and `authenticated` have no privileges. The app connects as the table owner, which is not affected. New migrations must keep this true; a test checks it.
- A secret key placed in `SUPABASE_PUBLISHABLE_KEY` is refused at startup, because that value is sent to browsers.
- The app verifies the database server against `certs/supabase-ca.crt` and refuses to connect to Supabase without it, unless `DATABASE_TLS_UNVERIFIED=1` is set explicitly. Migrations (Prisma's engine, session pooler) are encrypted without verification either way.
- Signed upload addresses last two hours (fixed by Supabase). Each is for one new file in `incoming/`, which the server re-checks and rewrites before use.

## Other decisions

- Next.js, React and Prisma 7.10 (`@prisma/client` has no stable 8 yet). TypeScript 6.0, not 7, because `typescript-eslint` does not support 7. ESLint 9, because `eslint-config-next` plugins do not support 10.
- Passwords: Argon2id through `@node-rs/argon2` (prebuilt binaries, no build tools).
- EPUB images are not shown in the reader; the download keeps the original file untouched.
- The Vercel cron runs daily at 01:00 UTC, not only monthly: Hobby allows one run a day, it retries a missed roll-over within a day, and the daily query helps keep a free Supabase project from pausing after a week of inactivity.
- Refused access to other people's groups and books answers 404, so their existence is not revealed.
- A loading state is not placed above pages that can refuse access, because streaming would send status 200 first.
- Reset tokens travel in the URL fragment so they never appear in server logs.
- An open, visible chat also fetches every 10 seconds. A lost signal can be silent, so this runs even while connected.
- Deleting a message erases its text, including from the database.
- Password reset links for the admin account cannot be generated from the panel.
- With Supabase Realtime, a member suspended mid-session may still receive the content-free signal until the page is reloaded. Every fetch is refused, so nothing is disclosed.
- Starter books are added once. A book the admin deletes does not come back on the next deploy.
- `.env.production.local` is read only by `setup:production`, `backup` and `restore`. Builds and `npm start` stop Next.js from loading env files (`scripts/run.ts`), so run them through npm, not `npx next`.
- Backups are written by the app's own scripts (JSON rows and files), so PostgreSQL tools are not needed.
- Cover images and extracted chapter text stay in the database; only original book files are in Storage.

## Private clubs (2027-01-01)

- The admin has no bypass for private clubs. Club books are opened only through `/api/admin/books/[id]/open`, which is logged.
- A reported club message that its author or Host deletes is kept, unseen by members, until the owner acts on the report.
- "Starter library" means the seeded books; other general-library books are not offered to clubs.
- A PDF that is password protected is refused, because it cannot be checked for scripts or attached files.
- Removing someone changes the club's live channel name; others still connected catch up by the 10-second check until they reload.
- The one-active-read index was replaced by two (general, and one per club): the only non-additive step in the migration.

## Covers and search

- Covers are re-encoded to a 600x900 WebP with `sharp` (dropping photo data) and kept in `app."BookCover"`, not in Storage, so replacing one leaves nothing behind. They are uploaded the same way as book files, because Vercel refuses bodies over 4.5 MB.
- A club book's cover is served only to that club's members. The owner can view one through the logged moderation route.
- Search ignores capitals and accents through `app.fold()`; no database extension is used. Matching part of a word scans the table, which takes milliseconds at 5,000 members.
- Text containing `@` is searched through a short-lived cookie, never the page address. No search reads message text.

## Bulk import

- Files are read in the browser. Open Library is asked through the site's server, so it gets only a title and an author, never the admin's address or cookies. If it does not answer three times in a row, the lookups stop and the import carries on.
- An imported book is a draft (`Book.isDraft`, inactive) until activated. The browser picks each book's id, so a repeated save cannot make a second copy.
- Rights are chosen for one book at a time; choosing one is the confirmation. Publication years are shown as a hint and not stored.
- A lost connection is waited out and the file sent again from the start. Reloading or closing the page forgets the chosen files; books already saved stay as drafts, and a missing file can be added on the book's edit page.
- Genre and duplicate suggestions are simple word and spelling rules, so the review list is the check.
- A description is now optional.
