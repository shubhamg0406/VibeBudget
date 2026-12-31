# VibeBudget

VibeBudget is a personal budgeting product that helps you understand spending, track income, set targets, and stay in control of monthly cash flow — without spreadsheet sprawl.

Built for people who want one clear financial command center: fast daily logging, clean trends, and practical visibility into where money is going.

## Live Production

- **Stable URL**: https://vibebudget-chi.vercel.app
- Sign in with Google and start in under two minutes.
- **Privacy**: https://vibebudget-chi.vercel.app/privacy

## Quick Start (For Users)

1. Open https://vibebudget-chi.vercel.app and sign in with Google.
2. Complete the onboarding wizard: set your currency, configure budget categories, add your first transaction.
3. Open **Home** to see how much you can still spend, what needs a look, and what is coming up.
4. Use **Entries** to add, edit, search and filter everything.
5. Use **Reports** to see what you made, spent, invested and had left over in any month, year or dates.
6. Ask the **AI Chat** (sparkle button, top right) anything about your finances.

Optional:
- Connect **Google Drive** for budget backup/restore.
- Read your budget from a **Google Sheet** in any layout.
- Connect **Plaid** or **Teller** for automatic bank feed import.
- Configure **AI provider** (Gemini or DeepSeek) for enhanced chat and document OCR.

---

## Product Snapshot

### What users can do

- Sign in with Google — data is private and tied to their account.
- Track expenses and income in one unified timeline.
- Set monthly budget targets per category (expense and income).
- See what is still left to spend this month, per day, with regular bills set aside.
- Keep investments and savings apart from spending.
- Analyze spending patterns across flexible date ranges.
- Compare current vs. prior periods or vs. last year.
- See a year month by month, with totals that add up, and open the entries behind every number.
- Ask an AI assistant questions about their financial data.
- Import from CSV/Excel, Google Sheets, Plaid, or Teller bank feeds.
- Export data as JSON or CSV.
- Use Google Drive for cloud backup and restore.
- Track multi-currency transactions with live or fixed exchange rates.
- Set up recurring transactions with rule-based automation.

### Who this is for

- Individuals managing monthly budgets.
- Users migrating from spreadsheets to a structured workflow.
- Anyone who wants to track income and expenses together, not just spending.

### Product principles

- Clarity first: dashboards show decisions, not noise.
- Local-first feel with optional cloud safety nets.
- User-controlled data movement (Drive, Sheets, CSV).
- Bring Your Own Key: all provider integrations are optional.

---

## Views

### Home

Always about the current month, and one equation: **Made - Spent - Invested = Left over**.

- **Left to spend**: Your budgets, minus what you spent in the categories that have one, minus their regular bills still to come. With an amount per day. With few or no budgets, Home starts with what you spent, and can suggest budgets.
- **Needs a look**: At most three things, largest first, each with its cause. Bills paid as planned never appear, nor anything under 5% or about $20.
- **Coming up**: Regular bills and income for the rest of the month, and the expected result at month end. The estimate needs two full months of entries.
- **Spent so far**: your spending day by day, next to a usual month and your budget.
- **Latest entries**: the six newest.
- **Categories**: the six closest to their budget, with the rest folded.
- **Getting started**: steps for a new, empty app.

### Entries

Everything you spent, made or invested, by day, with what each day cost.

- **Add**: amount, shop, category and date (today). The category is suggested from that shop's earlier entries. The amount can be a small sum, such as `12.40+3.15`. Notes, currency, refunds and monthly repeats are under **More**.
- **Search**: one field for shop, note, category and amount.
- **Filters**: type, period and category, and under **More** dates, amounts and order. They are part of the address, so a filtered list can be bookmarked.
- **Edit and delete**: tap an entry. After a delete, **Undo** brings the same entry back.
- **Select** (wide screens): change the category of several entries, or delete them.
- **Repeating**: entries that come back every month, to pause or stop.
- **Scan receipt**: read a photo or PDF, check the lines, then add them.
- **Duplicates**: a line appears when expenses are the same in every detail, and only then.
- **Sheet refresh**: when a Google Sheet is connected, bring in its new and edited rows.
- **Other currencies**: an entry shows its own amount and about what it is in your main currency.

### Reports

- Pick a month, a year or any dates.
- Made, Spent, Invested and Left over, with the savings rate: (Made - Spent) / Made.
- A year shows every month with totals.
- Categories compared with your usual month, the month before or the same month last year, and the shops behind each change.
- Income by category, and what you invested.
- Every number opens its entries.

### Settings

See [Settings Reference](#settings-reference) below.

### AI Chat

Floating chat panel (sparkle button, top right).

- Powered by Gemini on the backend (or a custom AI provider configured in Settings → Advanced → AI assistant).
- Answers questions about your financial data: budgets, categories, spending trends, comparisons.
- Starter prompts: "How am I tracking against my budget targets?", "What's my biggest spending category this month?", "Show me all transactions above $100", "How does this month compare to last month?", "Am I saving money?".
- Chat history persists for the session; clears on sign-out.
- Requires an AI provider configured either server-side (hosted) or in Settings → Advanced → AI assistant (self-hosted/BYOK).

---

## Settings Reference

One page with four groups. Each row shows its state and opens one screen.

- **Budget**: categories and monthly targets, currency and exchange rates.
- **Connections**: Google Sheet, bank (Plaid or Teller).
- **Your data**: import a file, export, backup and restore (file or Google Drive).
- **Account**: sign out, delete account.
- **Advanced**: AI assistant, clear data, and server setup for self-hosters.

**Google Sheet** import is read-only and needs no column mapping. Choose the sheet, check what was found, tap Import. One **Refresh** button keeps it up to date, and the last import can be undone. See the [Feature Guide](docs/feature-guide.md#google-sheet).

---

## Setup Modes

| Mode | Description | For Whom |
|------|-------------|----------|
| **Hosted** | Managed at [vibebudget-chi.vercel.app](https://vibebudget-chi.vercel.app) — sign in and go | Users who want the fastest start |
| **Self-Hosted** | Your own Supabase + Vercel deployment | Users who want full data control |
| **Local Dev** | `npm run dev` with `.env.local` | Developers and contributors |

See [Setup Modes](docs/setup-modes.md), [Hosted vs Self-Hosted](docs/hosted-vs-self-hosted.md), and [Getting Started](docs/getting-started.md) for details.

---

## Run Locally

Use Node 22 (`better-sqlite3` does not support newer versions yet).

```bash
npm ci
npm run dev:test              # sample data, no accounts: http://127.0.0.1:4173
```

To use a real database, create a separate test project in Supabase ([steps](docs/self-hosting.md#1-database)):

```bash
cp .env.example .env.local    # fill in the Supabase values of the TEST project
npm run dev                   # API on :3000, website on :8888
```

---

## Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Full dev server (API + Vite) |
| `npm run dev:vite` | Frontend only at :8888 |
| `npm run dev:api` | API server only at :3000 |
| `npm run dev:test` | Mock-mode frontend for smoke tests |
| `npm run build` | Production build → `dist/` |
| `npm run build:api` | API bundle → `.server-dist/server.cjs` |
| `npm run lint` | TypeScript type-check only |
| `npm run test` | Full test pipeline |
| `npm run test:unit` | Vitest unit tests |
| `npm run test:component` | Vitest component tests |
| `npm run test:api` | API tests (Supertest) |
| `npm run test:smoke` | Playwright browser smoke tests |
| `npm run verify` | Tests + build + typecheck (pre-PR gate) |

First-time Playwright setup:

```bash
npx playwright install chromium
```

---

## Deploying to Vercel (Self-Hosted)

See the [Self-Hosting Guide](docs/self-hosting.md) for the full walkthrough.

| Variable | Needed for |
|----------|------------|
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | Everything |
| `CRON_SECRET` | The daily job that stops Supabase from pausing the free project |
| `PLAID_ENCRYPTION_PEPPER` | Plaid and Teller |
| `GEMINI_API_KEY` | Shared AI allowance (optional) |

All variables are described in [`.env.example`](.env.example).

---

## Backups

Free Supabase projects have no backups. [`ops/backup`](ops/backup/README.md) is a template for a **private** repository that saves an encrypted copy every week. Never commit a backup here: this repository is public.

---

## Data & Access Model

- **Authentication**: Google Sign-In through Supabase Auth.
- **App data**: stored in Supabase Postgres. Row level security limits each person to their own rows. No shared budgets.
- **Integrations** (all optional):
  - Google Drive: backup/restore `budget.json`.
  - Google Sheets: read-only import and refresh.
  - Plaid: automatic transaction import from bank accounts.
  - Teller: automatic transaction import from bank accounts.
  - AI provider: Gemini or DeepSeek for chat and document OCR.

---

## Guides & Documentation

| Guide | Description |
|---|---|
| [Docs Index](docs/README.md) | Full documentation index |
| [Getting Started](docs/getting-started.md) | First-run walkthrough for all modes |
| [Feature Guide](docs/feature-guide.md) | Complete reference for every view and setting |
| [Setup Modes](docs/setup-modes.md) | Local, self-hosted and hosted |
| [Hosted vs Self-Hosted](docs/hosted-vs-self-hosted.md) | Practical tradeoffs and recommendations |
| [Self-Hosting Guide](docs/self-hosting.md) | Supabase, Google sign-in, Vercel, keep-alive, Android |
| [BYOK Provider Setup](docs/byok-provider-setup.md) | AI, Google Workspace, Plaid, Teller |
| [Security & Privacy](docs/security-privacy.md) | Access rules, AI limits, where secrets live |
| [Troubleshooting](docs/troubleshooting.md) | Common problems and fixes |
| [North Star Strategy](docs/north-star-strategy.md) | Product vision, positioning, and engineering |
| [Roadmap](docs/roadmap.md) | Execution phases and priorities |
| [Agent PR Workflow](docs/agent-workflow.md) | Branch, commit, approval, and agent handoff rules |
| [Testing & Release Workflow](docs/testing-release-workflow.md) | Validation and release gates |
| [Staging Env Safety](docs/staging-env-safety.md) | How tests stay away from production data |
| [Local Browser Testing](docs/local-browser-testing.md) | PR-type testing playbooks |
