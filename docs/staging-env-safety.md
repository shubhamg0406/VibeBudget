# Keep tests away from production data

- Automated tests never contact a hosted project. `vite.config.mjs` points them at a closed local port, and the tests that need a database run the real migrations on an in-memory Postgres (`tests/support/localSupabase.ts`).
- For manual testing use `npm run dev:test` (sample data) or a separate free Supabase project in `.env.local`. Never put production keys in `.env.local`.
- Only `main` deploys. Preview deployments are off in `vercel.json`. If you turn them on, give the Preview environment in Vercel its own Supabase project.
- Database changes are files in `supabase/migrations`, applied by hand in the SQL editor after a backup.
