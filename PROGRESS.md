# Progress

Resume rule: re-read `PROMPT.md` and this file, then continue from the first unchecked item.

**Hosting override (from the owner, in chat, 2027-01-01):** Vercel + Supabase, both free plans.
The copy of `PROMPT.md` on disk still says Render + Neon; see `docs/DECISIONS.md`.

- [x] Stage 0, setup: tooling, local database, `.env`. Gate: dev server starts, connects, serves a page.
- [x] Stage 1, data and accounts. Gate: integration tests (login, session end, reset tokens, roles, ADMIN_EMAIL).
- [x] Stage 2, books and cycles. Gate: cycle and assignment tests.
- [x] Stage 3, reading. Gate: upload, malicious file and access-control tests.
- [x] Stage 4, chat. Gate: membership, duplicates, reconnect, pagination, rate limit, archive tests.
- [x] Stage 5, dashboard, admin, public pages. Gate: every page at 360 / 768 / 1280 px, no console errors.
- [x] Stage 6, full verification: `npm run verify` passed from a clean clone (80 tests, build, 2 browser tests); code review done.
- [x] Stage 7, GitHub: public repository https://github.com/Denzeljnr/global-book-club, CI green, README with screenshots.
- [x] Stage 8, deployment files for Vercel + Supabase and `docs/DEPLOY.md`.
- [x] Stage 9, Supabase hardening (owner, 2027-01-01): private schema and RLS, id-only signals with 10s fallback, private Storage with signed uploads and downloads, pooler settings, region lhr1, setup:production, backup and restore. Tested against local PostgreSQL and a stand-in Supabase, not a live project.

## Update: chat, passages, private clubs, design (full text in .data/UPDATE-SPEC.md, git-ignored)

- [x] Part A: replies, tags, message menu, progress bar
- [x] Part A2: discuss a passage
- [x] Part B: private clubs
- [x] Part C: design, evening mode, bookshelf, covers, previews, installable
- [x] Finish: security and correctness review, report

## Covers and search (requested after launch)

- [x] Part 1: cover uploads, EPUB and PDF covers, private club covers, spine colours
- [x] Part 2: search, filters and pages for the admin, Hosts and members; audit log screen

## Bulk import (requested after launch)

- [x] Admin → Books: import many files or a pasted list, review, drafts, activation, genre counts
- [x] Assignment prefers a book that opens in the app when choices are otherwise equal
