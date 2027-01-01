# Putting Global Book Club online (Vercel + Supabase, free plans)

Allow about half an hour. You need a GitHub account with this repository in it.

> Vercel's free **Hobby** plan is meant for personal, non-commercial use. Check their current terms if you
> plan to charge members or earn money from the site.

## 1. Create the database (Supabase)

1. Sign up at <https://supabase.com> and create a **New project**. Choose a region near your readers, and
   save the database password somewhere safe.
2. Click **Connect** at the top of the project and copy two connection strings, replacing `[YOUR-PASSWORD]`:
   - **Transaction pooler** (port `6543`). This becomes `DATABASE_URL`.
   - **Session pooler** (port `5432`). This becomes `DIRECT_URL`.
   - Do not use the "Direct connection" string: it needs IPv6, which Vercel does not provide.
   - If your password contains characters such as `@ : / # ?`, reset it to letters and numbers, or percent-encode it.
3. Open **Project Settings > API Keys** and copy the **publishable** key and a **secret** key.
4. Copy the **Project URL** (`https://xxxx.supabase.co`).
5. Under **Realtime > Settings**, leave **Allow public access** switched on. Channel names are unguessable
   and carry no message text.

## 2. Create the website (Vercel)

1. Sign up at <https://vercel.com> with GitHub, choose **Add New > Project** and import the repository.
2. Before deploying, open **Environment Variables** and add these for **Production**:

| Name | Value |
| --- | --- |
| `DATABASE_URL` | Transaction pooler string (port 6543) |
| `DIRECT_URL` | Session pooler string (port 5432) |
| `JWT_SECRET` | A long random value (see below) |
| `CRON_SECRET` | Another long random value |
| `ADMIN_EMAIL` | Your email address |
| `ADMIN_NAME` | Your name |
| `ADMIN_INITIAL_PASSWORD` | A temporary password, at least 8 characters |
| `SUPABASE_URL` | Project URL |
| `SUPABASE_PUBLISHABLE_KEY` | Publishable key |
| `SUPABASE_SECRET_KEY` | Secret key |

To make a random value, run this twice on your computer and use each result once:

```
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

Optional: `BREVO_API_KEY`, `EMAIL_FROM` (a sender verified in Brevo) and `EMAIL_FROM_NAME` for password emails.
Without them, you create reset links for members in the admin panel.

Optional: `APP_URL`, your site's full address. Leave it out until you add a custom domain.

3. In **Settings > Functions**, pick the region closest to your Supabase region.
4. Click **Deploy**. The build creates the tables, your admin account and the 24 starter books, then builds the site.
   Only production builds touch the database.

## 3. First login

1. Open your site and log in with `ADMIN_EMAIL` and the temporary password.
2. Choose a new password when asked. You can then delete `ADMIN_INITIAL_PASSWORD` from Vercel.
3. Check **Admin > Books**, then use **Admin > Cycles** to preview and start the first read.
4. Test live chat with a second account in a private window.

## 4. The monthly job

Vercel calls the site once a day by itself. As a second safety net, a GitHub workflow runs on the 1st of each
month. In your GitHub repository open **Settings > Secrets and variables > Actions** and add:

- `APP_URL`: your site's address, such as `https://your-site.vercel.app`
- `CRON_SECRET`: the same value as in Vercel

Test it under **Actions > Monthly cycle tick > Run workflow**. GitHub disables scheduled workflows in
repositories with no activity for 60 days; re-enable it there if that happens.

## Backups

The free Supabase plan has **no automatic backups**. At least monthly, with PostgreSQL's tools installed, run:

```
pg_dump "SESSION_POOLER_STRING" --schema=public --no-owner --format=custom --file=bookclub-backup.dump
```

Restore into an empty database with `pg_restore --no-owner --dbname="SESSION_POOLER_STRING" bookclub-backup.dump`.
The file contains personal data: store it privately and never commit it.

## Custom domain

In Vercel, **Settings > Domains**, add the domain and follow the DNS instructions. Then set `APP_URL` to
`https://your-domain` and redeploy, and update the `APP_URL` secret on GitHub.

## Updating the site

Push to `main`. Vercel builds and releases it, applying any new database migrations first. To undo a release,
use **Deployments > ... > Rollback** (this does not undo database changes).

## Limits of the free plans

- Supabase: 500 MB database (book files are stored in it), 200 simultaneous live connections, and projects
  may be paused after a week without activity. Press **Restore** in Supabase if that happens.
- Vercel: monthly usage limits; requests over 4.5 MB are refused, which is why uploads are sent in parts.

## Moving files to S3-compatible storage later

Book bytes are read and written only through the `FileStorage` interface in `src/server/adapters/storage.ts`.
To move: implement `put` and `get` against your bucket (Supabase Storage offers an S3-compatible endpoint),
keep `fileType`, `filename` and `size` in `BookFile`, copy existing rows' bytes to the bucket with a one-off
script, then drop the `bytes` column in a migration.

## Common errors

| What you see | What to do |
| --- | --- |
| `Missing or invalid environment variables` | Add the named variables in Vercel, then redeploy |
| Build fails with `P1001` (cannot reach database) | Check `DIRECT_URL` is the **session pooler** string and the project is not paused |
| `password authentication failed` | The username must be `postgres.<project-ref>`; recheck the password |
| `prepared statement already exists` | `DIRECT_URL` points at port 6543; migrations need 5432 |
| "This request came from another site" | `APP_URL` does not match the address you are using |
| Chat says "Connection lost" | Check the three `SUPABASE_` variables and that Realtime allows public access. Messages still arrive within about 20 seconds |
| No admin account | Set `ADMIN_EMAIL` and `ADMIN_INITIAL_PASSWORD`, then redeploy |
