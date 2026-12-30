# Self-hosting

Runs free on Supabase, Vercel Hobby and GitHub for personal use. You need Node 22.

## 1. Database

1. Create a Supabase project.
2. In the SQL editor, run every file in `supabase/migrations` in number order. They create the tables, turn on row level security, and grant access. Supabase stopped granting access to new tables automatically on October 30, 2026, so do not skip `005`.
3. From Project Settings → API, note the project URL, the `anon` key and the `service_role` key.

**Existing project:** run only the files you have not run yet. `005_api_usage_and_grants.sql` can be run more than once and does not touch your data.

## 2. Google sign-in

1. In Google Cloud, create an OAuth client (Web application) with the redirect URI `https://YOUR-PROJECT.supabase.co/auth/v1/callback`.
2. In Supabase → Authentication → Providers → Google, enter the client ID and secret.
3. In Supabase → Authentication → URL Configuration, set the Site URL to your website and add it to the redirect URLs. For the Android app also add `com.vibebudget.app://login-callback`.
4. For Sheets and Drive, enable the Google Sheets, Drive and Picker APIs.

A sheet that is already shared by link can be read without this setup. For private sheets there are two ways:

- **With the file picker (recommended).** Create an API key, restrict it to the Picker API and to your app's address, and set it as `VITE_GOOGLE_PICKER_API_KEY`. The app then asks only for `drive.file`, which covers just the files a person picks. Google does not count that as a sensitive permission. Remove `spreadsheets.readonly` from your consent screen, and connect Google once more. The picker does not open inside the Android app: people choose the sheet once on the website, and the app then reads it with its own Google sign-in.
- **Without a key.** The app also asks for `spreadsheets.readonly`. Until Google verifies your OAuth app, people see a warning and at most 100 can connect.

## 3. Vercel

Import the repository and add the variables from [`.env.example`](../.env.example). Mark the ones without `VITE_` as sensitive. Production needs at least the three Supabase values, `CRON_SECRET` and `PLAID_ENCRYPTION_PEPPER`. Generate each secret separately:

```bash
openssl rand -hex 32
```

Pushing to `main` deploys. `vercel.json` turns off deployments for other branches.

The project uses 12 serverless functions, so keep new endpoints inside existing files. `tests/api/hosted-api.test.ts` fails if a 13th appears.

## 4. Keep the database awake

Free Supabase projects pause after about 7 days of low activity. `vercel.json` schedules `/api/cron/keep-alive` once a day, which makes one small database read and returns no data. Vercel sends `CRON_SECRET` with the call; without the secret the endpoint refuses to run.

To check it, open Vercel → your project → Settings → Cron Jobs → Run, then look at the log. A failure shows as status 500 or 503. Vercel does not retry or send an alert on Hobby, but a week of failures is needed before a pause, and Supabase emails you before that.

## 5. Backups

Free Supabase projects have no backups. [`ops/backup`](../ops/backup/README.md) is a ready-made private repository that saves an encrypted copy every week, with a tested restore.

## Android app

You need JDK 21 and Android SDK 36 (both come with Android Studio).

```bash
npm ci
npm run build
npx cap sync android
cd android && ./gradlew assembleDebug
```

The file is `android/app/build/outputs/apk/debug/app-debug.apk`. The Supabase `VITE_` values must be in `.env.local` when you build, because they are compiled in. The GitHub workflow **Checks** also builds this APK for pull requests; set the repository variables `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` if you want to install that one.

## Without Vercel

```bash
npm run build && npm run build:api
NODE_ENV=production node .server-dist/server.cjs
```

The server listens on `127.0.0.1` only. Put a reverse proxy with HTTPS in front before exposing it. Nothing schedules the keep-alive job here, so call it once a day yourself, for example from cron: `curl -H "Authorization: Bearer $CRON_SECRET" http://127.0.0.1:3000/api/cron/keep-alive`.
