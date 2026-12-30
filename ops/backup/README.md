# VibeBudget backups

A weekly encrypted copy of the VibeBudget database, kept in a **private** GitHub repository.

This folder is a template. The public VibeBudget repository only holds the code: nothing here runs there, and no backup belongs there. The workflow stops if its repository is public.

## Set up (about 10 minutes, free)

1. Create a new **private** repository, for example `vibebudget-backups`.
2. Copy everything in this folder to its root, including `.github` and `.gitignore`, and push.
3. Make a passphrase of at least 20 characters in your password manager and save it there. **Without it the backups cannot be opened by anyone.**
4. In the private repository, open Settings → Secrets and variables → Actions and add:

   | Secret | Value |
   |---|---|
   | `SUPABASE_URL` | Supabase → Project Settings → API → Project URL |
   | `SUPABASE_SERVICE_ROLE_KEY` | Same page, the `service_role` (secret) key |
   | `BACKUP_PASSPHRASE` | The passphrase from step 3 |

5. Open Actions → Weekly encrypted backup → **Run workflow**. A green run adds a file to `backups/`.
6. Check that you can open it, using the first command under Restore.

## What is saved

Logins (id, email, name) and all rows of `users`, `categories`, `income_categories`, `recurring_rules`, `transactions` and `income`. Each file is compressed, then encrypted with AES-256-GCM using a key derived from the passphrase with scrypt. Row counts are stored unencrypted in `backups/index.json`. Logs show counts only.

The table structure is not in the backup. It lives in `supabase/migrations` in the main repository.

## How you find out that it stopped

- **A run fails:** GitHub emails you, and an issue is opened and assigned to you.
- **The data looks wrong:** the file is still saved, but the run fails if there are no users or a table lost more than half of its rows.
- **It stops running:** each weekly commit counts as activity, which avoids GitHub's rule that disables schedules in public repositories after 60 days without any. If runs fail for that long, re-enable the workflow on the Actions tab. Nothing can warn you about a run that never starts, so look at the newest date in `backups/` now and then.

## Restore

You need Node 20 or newer, a copy of the private repository, and the passphrase. `read -rs` keeps secrets out of your shell history.

**Check a backup** (changes nothing):

```bash
read -rs "BACKUP_PASSPHRASE?Passphrase: " && export BACKUP_PASSPHRASE
node restore.mjs backups/vibebudget-2027-01-03T0823Z.vbbackup
```

**Restore into the same project**, for example after deleting rows by mistake. Rows from the backup are added or put back as they were. Rows created since then stay.

```bash
export SUPABASE_URL=https://YOUR-PROJECT.supabase.co
read -rs "SUPABASE_SERVICE_ROLE_KEY?Service role key: " && export SUPABASE_SERVICE_ROLE_KEY
node restore.mjs backups/FILE.vbbackup --apply YOUR-PROJECT.supabase.co
```

**Restore into a new project**, if the old one is gone:

1. Create a Supabase project and run every file in the main repository's `supabase/migrations`, in order, in the SQL editor.
2. Run the restore **before anyone signs in**. Logins are recreated with their old ids.
3. Turn on Google sign-in and set the site and redirect URLs, as described in `docs/self-hosting.md`.
4. Put the new project's URL and keys in Vercel and in this repository's secrets, then redeploy.

After either restore, sign out and in again on each device so it reloads everything.

To read the data without Supabase, add `--json out.json`. That file is not encrypted, so delete it afterwards.
