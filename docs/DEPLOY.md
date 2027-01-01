# Putting Global Book Club online (Vercel + Supabase, free plans)

Allow about half an hour. You need this project on your computer (with `npm install` done) and on GitHub.

> Vercel's free **Hobby** plan is meant for personal, non-commercial use. Check their current terms if you
> plan to charge members or earn money from the site.

## 1. Create the Supabase project

Sign up at <https://supabase.com> and create a project in **London (eu-west-2)**, the region the website
runs in (`vercel.json`, `lhr1`). Save the database password.

Recommended settings, all of which the app works with:

- **Data API: disabled.** The app never uses it.
- **Automatic RLS on new tables in the public schema: enabled.**
- **Realtime > Settings > Allow public access: on.** Channel names are unguessable and carry no message text.

## 2. Fill in `.env.production.local`

Run `npm run setup:production` once. If the file does not exist it is created in the project folder, with the
app's own secrets already generated. Open it in a text editor and fill in the blanks:

| Name | Where to find it in Supabase |
| --- | --- |
| `DATABASE_URL` | **Connect** (top of the page) > **Transaction pooler**, port 6543 |
| `DIRECT_URL` | **Connect** > **Session pooler**, port 5432 |
| `SUPABASE_URL` | `https://<project-ref>.supabase.co`. The ref is under **Project Settings > General** |
| `SUPABASE_PUBLISHABLE_KEY` | **Project Settings > API Keys** > publishable key, `sb_publishable_...` |
| `SUPABASE_SECRET_KEY` | **Project Settings > API Keys** > secret key, `sb_secret_...` |
| `ADMIN_EMAIL` | Your own email address |

- Replace `[YOUR-PASSWORD]` in both connection strings. If the password has characters such as `@ : / # ?`,
  either percent-encode them or reset it (**Project Settings > Database**) to letters and numbers.
- Do not use the **Direct connection** string: it needs IPv6.
- Never commit, send or paste this file. Git and Vercel are set to ignore it, and local development,
  builds and tests do not load it.

### The database certificate (required)

In Supabase, **Project Settings > Database > SSL Configuration > Download certificate**. Save it in the
project folder as `certs/supabase-ca.crt`, then commit and push it (it is a public certificate, not a
secret):

```
git add certs/supabase-ca.crt
git commit -m "Add the Supabase database certificate"
git push
```

The app uses it to check that it is really talking to your database, and refuses to connect without it.
If connections fail with a certificate error even with this file, adding `DATABASE_TLS_UNVERIFIED=1` to
the settings file and Vercel skips the check: traffic stays encrypted, but the server is not verified.

## 3. Prepare and test Supabase

```
npm run setup:production
```

It applies the database migrations, creates the private `book-files` bucket, uploads the 24 starter books,
creates your admin account, then tests the database, table security, storage, live signals and that the
publishable key cannot read any table. Every line should say `ok`. It is safe to run again.

## 4. Create the website (Vercel)

1. Sign up at <https://vercel.com> with GitHub, choose **Add New > Project** and import the repository.
2. Under **Environment Variables**, select **Production only** and add the values from your file. You can
   paste the file's lines into the first box; remove any with nothing after the `=`. Use the same
   `JWT_SECRET` and `CRON_SECRET`.
3. Click **Deploy**. Preview deployments never migrate or seed the database. Do not give Preview the
   production variables.

Optional: `BREVO_API_KEY`, `EMAIL_FROM` (a sender verified in Brevo) and `EMAIL_FROM_NAME` for password
emails. Without them, you create reset links for members in the admin panel. Leave `APP_URL` out until
you add a custom domain.

## 5. First login

1. Open your site and log in with `ADMIN_EMAIL` and `ADMIN_INITIAL_PASSWORD`.
2. Choose a new password when asked. You can then remove `ADMIN_INITIAL_PASSWORD` from Vercel.
3. Check **Admin > Books**, upload a test file, then use **Admin > Cycles** to preview and start the first read.
4. With a second account in a private window, check that chat messages appear without reloading, and that
   a book downloads and opens.

## 6. The monthly job

Vercel calls the site once a day by itself. As a second safety net, a GitHub workflow runs on the 1st of each
month. In your GitHub repository open **Settings > Secrets and variables > Actions** and add:

- `APP_URL`: your site's address, such as `https://your-site.vercel.app`
- `CRON_SECRET`: the same value as in Vercel

Test it under **Actions > Monthly cycle tick > Run workflow**. GitHub disables scheduled workflows in
repositories with no activity for 60 days; re-enable it there if that happens.

## Backups

The free Supabase plan has **no automatic backups**. At least monthly:

```
npm run backup
```

It saves the database and uploaded files to a dated folder in `backups/` (ignored by Git). No PostgreSQL
tools are needed. The folder contains personal data: keep it private, and copy it somewhere else.

To restore, which **replaces everything** in the project named in `.env.production.local`:

```
npm run restore -- backups/<folder> --confirm
```

To restore into a new Supabase project, put its values in the file first. `-- --local` works on this
computer's database instead.

## Custom domain

In Vercel, **Settings > Domains**, add the domain and follow the DNS instructions. Then set `APP_URL` to
`https://your-domain` and redeploy, and update the `APP_URL` secret on GitHub.

## Updating the site

Push to `main`. Vercel builds and releases it, applying any new database migrations first. To undo a release,
use **Deployments > ... > Rollback** (this does not undo database changes).

## Limits of the free plans

- Supabase: 500 MB database, 1 GB file storage, 200 simultaneous live connections, and projects may be paused
  after a week without activity. Press **Restore** in Supabase if that happens.
- Vercel: monthly usage limits; requests over 4.5 MB are refused, which is why files go straight to Storage.

## Common errors

| What you see | What to do |
| --- | --- |
| `Fill in these in ...` | Add the named values to the file |
| `Missing or invalid environment variables` | Add the named variables in Vercel, then redeploy |
| `P1001` (cannot reach database) | Check `DIRECT_URL` is the **Session pooler** string and the project is not paused |
| `password authentication failed` | The username must be `postgres.<project-ref>`; recheck the password |
| `prepared statement already exists` | `DIRECT_URL` points at port 6543; migrations need 5432 |
| `supabase-ca.crt is missing` | Download the certificate (step 3) and save it as `certs/supabase-ca.crt`; push it before deploying |
| `FAILED live signals` | Turn on **Realtime > Settings > Allow public access** and check the publishable key |
| `FAILED private file storage` | Check `SUPABASE_URL` and the secret key |
| "This request came from another site" | `APP_URL` does not match the address you are using |
| Chat says "Connection lost" | Check the `SUPABASE_` variables. Messages still arrive within about 10 seconds |
| A file will not upload | It must be a real EPUB, PDF or TXT of at most 15 MB |
| No admin account | Set `ADMIN_EMAIL` and `ADMIN_INITIAL_PASSWORD`, then run setup again |
