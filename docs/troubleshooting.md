# Troubleshooting

## Using the app

| Problem | What to do |
|---|---|
| Data looks out of date | Reload. If that does not help, sign out and in again. |
| "Google Sheets connection expired" | Google access lasts about an hour. Tap **Connect Google** in Settings → Google Sheet. |
| "This sheet is private" | Connect Google. Leave the sheet private: anyone who has the link can read a sheet shared by link. |
| The Android app does not show my Google Drive files | Choose the sheet once on the website, signed in with the same account. Then refresh it in the app. |
| A sheet row was not imported | Open Settings → Google Sheet → Change what is imported. The skipped rows are listed with the reason. |
| AI limit reached | Wait until tomorrow or add your own key in Settings → AI. |
| Plaid or Teller asks for credentials again | They are not stored after you close the tab. |
| A file is too large to scan | The limit is about 3 MB per file. Photos are shrunk automatically; split large PDFs. |

## Running it yourself

| Problem | What to do |
|---|---|
| `permission denied for table …` | Run every file in `supabase/migrations`, in order. |
| Sign-in returns to the wrong site or to localhost | Fix the Site URL and redirect URLs in Supabase → Authentication → URL Configuration. |
| Everything fails after a quiet week | The Supabase project was paused. Restore it, then check `CRON_SECRET` and the cron log in Vercel. |
| Keep-alive returns 503 | `CRON_SECRET` is not set. Add it and redeploy. |
| "AI is not configured" | Set `GEMINI_API_KEY`, or add a key in Settings → AI. |
| "Migration 005 has not been applied" in the logs | Run `supabase/migrations/005_api_usage_and_grants.sql`. |
| Saved bank connections stopped opening | `PLAID_ENCRYPTION_PEPPER` changed or is missing. Connect again. |
| `better-sqlite3` was compiled against a different Node.js version | Use Node 22, then run `npm ci`. |
