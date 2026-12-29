# Security and privacy

The public privacy page is at [/privacy](https://vibebudget-chi.vercel.app/privacy) (`src/components/Privacy.tsx`). Update it whenever data starts going somewhere new.

## Access control

- **Database:** row level security is on for every table, and people can reach only rows with their own user id. Signed-out visitors have no table access. `tests/api/database-security.test.ts` checks this against the real migrations.
- **API:** every route in `api/` verifies the Supabase access token and takes the user id from it, never from the request body. There are two exceptions: `/api/setup/status` returns only yes/no flags and the model name, and `/api/cron/keep-alive` requires `CRON_SECRET`. A new route must be added to the list in `tests/api/hosted-api.test.ts`.
- **`service_role` key:** used only on the server. It bypasses row level security, so each query filters by the verified user id.

## Limits on the shared AI key

| | Per person per day | Everyone per day |
|---|---|---|
| Chat | 30 | 150 |
| Document scan | 20 | 150 |

Limits are counted in the database (`consume_api_quota`), so they hold across server instances. If counting fails, requests are refused. Before migration 005 is applied, each server instance counts in memory, which is weaker. People who use their own key have a separate, higher limit.

## Where secrets live

| Secret | Location |
|---|---|
| `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, `CRON_SECRET`, `PLAID_ENCRYPTION_PEPPER` | Vercel environment variables |
| Personal AI key | The user's profile row. **Not encrypted**; protected by row level security |
| Plaid client ID and secret, Teller certificate and key | Browser tab only (`sessionStorage`), sent with each sync |
| Plaid and Teller access tokens | The user's profile row, encrypted with AES-256-GCM and tied to the user id |
| Google access token | Browser only, valid for about an hour |

`VITE_*` values are public. Never put a secret in one.

## Deleting an account

Settings → Maintenance → Delete My Account removes all rows first and the login last, so a failure can be retried. Encrypted backups may still contain the data.

## Reporting a problem

Use GitHub's private vulnerability reporting on this repository if it is enabled. Otherwise open an issue without details and ask for a private contact.
