# Progress

Resume rule: re-read `PROMPT.md` and this file, then continue from the first unchecked item.

**Hosting override (from the owner, in chat, 2027-01-01):** Vercel + Supabase, both free plans.
The copy of `PROMPT.md` on disk still says Render + Neon; see `docs/DECISIONS.md`.

- [ ] Stage 0, setup: tooling, local database, `.env`. Gate: dev server starts, connects, serves a page.
- [ ] Stage 1, data and accounts. Gate: integration tests (login, session end, reset tokens, roles, ADMIN_EMAIL).
- [ ] Stage 2, books and cycles. Gate: cycle and assignment tests.
- [ ] Stage 3, reading. Gate: upload, malicious file and access-control tests.
- [ ] Stage 4, chat. Gate: membership, duplicates, reconnect, pagination, rate limit, archive tests.
- [ ] Stage 5, dashboard, admin, public pages. Gate: every page at 360 / 768 / 1280 px, no console errors.
- [ ] Stage 6, full verification against the production build; clean clone; review.
- [ ] Stage 7, GitHub: public repo, CI green, README with screenshots. (Needs `gh` installed and logged in.)
- [ ] Stage 8, deployment files for Vercel + Supabase and `docs/DEPLOY.md`.
