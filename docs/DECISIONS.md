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
