# Decisions

## Hosting: Vercel + Supabase (free plans)

The owner changed hosting in chat (Render/Neon, then Railway, then Vercel/Supabase). `PROMPT.md`
on disk was not changed, so where it mentions Render, Neon or `render.yaml`, this section wins.

| PROMPT.md says | What is built instead | Why |
| --- | --- | --- |
| Custom Node server with Socket.io | Plain Next.js. A `Realtime` interface: Supabase Realtime Broadcast in production, Server-Sent Events from an in-memory bus locally and in tests | Vercel runs many short-lived instances. Socket.io there closes every 5 minutes and cannot fan out between instances without an extra relay |
| Socket events validated with Zod | All chat writes are REST calls validated with Zod. Realtime only signals "something changed" | No message text or member data passes through a public channel |
| Render Blueprint | `vercel.json` with build command and monthly cron | Vercel has no Blueprint |
| Bind to `PORT`, shutdown signal | Handled by Vercel; local scripts stop PostgreSQL cleanly | Serverless |
| In-process timer | Not used. `ensureCycleIsCurrent()` runs on dashboard open, server start, Vercel Cron and GitHub Actions | A serverless instance cannot hold a timer |
| 15 MB upload in one request | Upload in 3 MB parts | Vercel rejects request bodies over 4.5 MB |
| In-memory rate limiting | Rate limits stored in PostgreSQL | Instances do not share memory |

Supabase exposes the `public` schema through its Data API, and the browser holds the publishable
key. Every table therefore has row level security enabled with no policies. The app connects as
the table owner, which is not affected.

## Other decisions

- Next.js, React and Prisma 7.10 (`@prisma/client` has no stable 8 yet). TypeScript 6.0, not 7, because `typescript-eslint` does not support 7. ESLint 9, because `eslint-config-next` plugins do not support 10.
- Passwords: Argon2id through `@node-rs/argon2` (prebuilt binaries, no build tools).
- EPUB images are not shown in the reader; the download keeps the original file untouched.
- The Vercel cron runs daily at 01:00 UTC, not only monthly: Hobby allows one run a day, it retries a missed roll-over within a day, and the daily query helps keep a free Supabase project from pausing after a week of inactivity.
- Refused access to other people's groups and books answers 404, so their existence is not revealed.
- A loading state is not placed above pages that can refuse access, because streaming would send status 200 first.
- Reset tokens travel in the URL fragment so they never appear in server logs.
- Chat messages have a 20 second fallback poll in case a live signal is lost.
- Deleting a message erases its text, including from the database.
- Password reset links for the admin account cannot be generated from the panel.
- With Supabase Realtime, a member suspended mid-session may still receive the empty "changed" signal until the page is reloaded. Every fetch is refused, so nothing is disclosed.
- Starter books are added once. A book the admin deletes does not come back on the next deploy.
