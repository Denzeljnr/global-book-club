# Global Book Club

A monthly online book club. Members choose their genres, get one book each reading cycle, and are placed in a
small private group of people reading the same book. They read in the browser or download it, talk in a live
group chat, and rate the book when the month closes. An admin manages books, members, reports and cycles.

| | |
| --- | --- |
| ![Landing page](docs/screenshots/landing.png) | ![Dashboard](docs/screenshots/dashboard.png) |
| ![Reader with discussion](docs/screenshots/reader.png) | ![Discussion](docs/screenshots/chat.png) |
| ![Admin overview](docs/screenshots/admin.png) | <img src="docs/screenshots/mobile-chat.png" width="300" alt="Discussion on a phone"> |

The screenshots show the app with sample data (`npm run seed:demo`).

## Run it on your computer

You need [Node.js](https://nodejs.org) 22.13 or newer (24 recommended) and Git. No Docker and no PostgreSQL
installation: the app runs its own database.

```
git clone https://github.com/Denzeljnr/global-book-club.git
cd global-book-club
npm install
npm run dev
```

Open <http://localhost:3000>. On the first run `.env` is created with random secrets; your admin email and
temporary password are in it. Stop with Ctrl+C.

To add sample members, a running read and some messages: `npm run seed:demo`.

## Test it

```
npx playwright install chromium
npm run verify
```

`verify` runs the type check, lint, unit and integration tests, a production build and the browser tests.
On Linux use `npx playwright install --with-deps chromium`.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Local database, migrations, seed and development server |
| `npm run build` then `npm run start:local` | The production build on your computer |
| `npm run test` | Unit and integration tests |
| `npm run test:e2e` | Browser tests (after `npm run build`) |
| `npm run verify` | Everything above |
| `npm run setup:production` | Prepare and test the live Supabase project (safe to repeat) |
| `npm run backup`, `npm run restore` | Copy the live database and files; put them back. `-- --local` for this computer |
| `npm run seed` / `npm run seed:demo` | Starter books and admin / sample data (never in production) |
| `npm run typecheck`, `npm run lint` | Static checks |

## Environment variables

See `.env.example` for local development; live settings go in `.env.production.local` (never committed). In production `DATABASE_URL`, `JWT_SECRET` and `CRON_SECRET` are required, and on Vercel
also `DIRECT_URL`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` and `SUPABASE_SECRET_KEY`.

| Name | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL. Empty locally |
| `DIRECT_URL` | Session connection for migrations |
| `JWT_SECRET`, `CRON_SECRET` | Sign sessions; protect the cycle endpoint |
| `ADMIN_EMAIL`, `ADMIN_NAME`, `ADMIN_INITIAL_PASSWORD` | The admin created by the seed |
| `APP_URL` | Public address (defaults to the Vercel production URL) |
| `SUPABASE_*` | File storage and live chat in production |
| `BREVO_API_KEY`, `EMAIL_FROM`, `EMAIL_FROM_NAME` | Optional password emails |
| `DB_POOL_MAX` | Optional connection pool size (default 3) |

## Deploy

Step-by-step for Vercel and Supabase: [docs/DEPLOY.md](docs/DEPLOY.md). Design choices:
[docs/DECISIONS.md](docs/DECISIONS.md).

## Books

The 24 starter books are public-domain works from [Project Gutenberg](https://www.gutenberg.org), kept
unmodified with their licence; see [seed/SOURCES.md](seed/SOURCES.md).
