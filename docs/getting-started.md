# Getting Started with VibeBudget

VibeBudget is a personal budgeting tool that helps you understand spending, track income, set targets, and stay in control of monthly cash flow.

---

## 1. Choose Your Mode

**Hosted (recommended for most users)**
- Open [vibebudget-chi.vercel.app](https://vibebudget-chi.vercel.app) and sign in with Google.
- No setup required. Data is managed for you.
- You can still bring your own API keys for AI, bank feeds, and Google integrations.

**Self-Hosted (for full control)**
- Your own Supabase project and Vercel deployment.
- Your own environment variables, backups, and provider keys.
- See [Setup Modes](setup-modes.md) and the [Self-Hosting Guide](self-hosting.md).

**Local Development (for contributors)**
- Clone the repo, copy `.env.example` to `.env.local`, and run `npm run dev`.
- See [Setup Modes](setup-modes.md) for required environment variables.

---

## 2. Sign In

Open VibeBudget and click **Sign In with Google**.

- **Hosted**: just sign in — auth is pre-configured.
- **Self-Hosted / Local**: set up Supabase and Google sign-in first. See [Self-Hosting Guide](self-hosting.md).

If sign-in does not work, check:
- The Google provider is on in Supabase → Authentication → Providers.
- Your website is in Supabase → Authentication → URL Configuration.
- Every file in `supabase/migrations` has been run.

See [Troubleshooting](troubleshooting.md) for common fixes.

---

## 3. Onboarding Wizard

After your first sign-in, a short setup asks three things:

1. **Currency**: the one your totals are shown in.
2. **Your entries**: start from a Google Sheet, from an Excel or CSV file, or by hand.
3. **Done**.

You can change all of it later in Settings.

---

## 4. Add Transactions

After sign-in (and completing or skipping onboarding), you can add transactions any time:

- **On mobile**: tap the `+` FAB button (bottom-right) in the Transactions view.
- **On desktop**: click the `+` button in the Transactions view.
- **Bulk add**: use the Bulk Add option to add multiple rows at once.
- **Import**: use Settings → Import a file, or Settings → Google Sheet.
- **Bank feeds**: connect Plaid or Teller in Settings → Bank.

Each transaction has:
- **Date** — when it occurred.
- **Vendor / Source** — where money was spent or where income came from.
- **Amount** — the value. Multi-currency supported; choose a non-base currency if needed.
- **Category** — expense or income category.
- **Notes** — optional free-text note.
- **Type** — expense or income (set when adding; determines which ledger it appears in).

---

## 5. Set Up Categories and Targets

VibeBudget comes with default expense categories. To customize them:

1. Go to **Settings → Categories and targets**.
2. Add, rename, or delete expense categories.
3. Set a monthly **target amount** for each category.
4. Do the same for income categories and income targets.

Targets power the progress bars on the Dashboard and the category comparison in Stats. You can also edit an expense category target inline on the Dashboard by clicking the **Edit** button next to a category row.

---

## 6. Configure Currency

If you transact in multiple currencies:

1. Go to **Settings → Currency**.
2. Your base currency is the primary display currency. All Dashboard and Stats amounts convert to this.
3. Add exchange rates for other currencies in your data.
   - **Live**: auto-fetches from Yahoo Finance (refreshes when stale after 24 hours).
   - **Fixed**: you set the rate manually.
   - **Per Transaction**: rate is captured when each transaction is added.

---

## 7. Explore the Dashboard

The Dashboard is your financial command center. At the top, select your date range:

- **This Month** — default view.
- **Last Month** — prior calendar month.
- **3 / 6 / 12 Months** — rolling windows.
- **YTD** — year-to-date from January 1.
- **Custom** — pick any start and end date.

The Dashboard shows:

- **KPI strip**: Total Income, Total Spent, Current Balance, Tracked Targets — each with a prior-period delta badge.
- **Insights panel**: data-driven signals about budget health, income, savings rate, and spend trends. Toggle between **This Month** and **YTD** views. Click "See more" for additional tiles.
- **Smart alerts**: actionable warnings about over-budget categories or upcoming recurring items.
- **Available Balance card**: spending ratio progress bar, net flow, spend pace, forecast, and saving velocity.
- **Expense Targets**: all categories with spend vs. prorated target. Edit targets inline.
- **Income Targets**: income categories with received vs. target.

---

## 8. Analyze Spending

**Stats** (bar chart icon in nav):
- **Overview**: pie chart of expenses by category, bar chart of income vs. expenses.
- **Comparison**: side-by-side comparison of any two periods. Great for month-over-month or year-over-year analysis.
- **Deep Dive**: drill into a single category over time.

**Monthly** (calendar icon in nav):
- Pick any calendar month.
- See income, expenses, balance, and savings rate for that month.
- Pie chart of expenses by category.
- Category table with targets.

---

## 9. Use AI Chat

Click the **sparkle button** (bottom-right corner) to open AI Chat.

Ask anything about your finances:
- "How am I tracking against my budget targets?"
- "What's my biggest spending category this month?"
- "Show me all transactions above $100"
- "How does this month compare to last month?"
- "Am I saving money?"

The AI has access to your transaction and category data. Responses reference your actual numbers.

**Setup for BYOK/self-hosted**: go to **Settings → Advanced → AI assistant**, choose a provider (Gemini or DeepSeek), enter your API key and model. For hosted: a server-side key is provided; you can override it with your own.

---

## 10. Connect Optional Integrations

All integrations are optional. Core budgeting works without any of them.

### Google Drive (Backup & Restore)

Go to **Settings → Backup and restore** and turn on Google Drive backup. A copy is saved after each change. Save a backup before you clear or replace data.

### Google Sheet

Go to **Settings → Google Sheet**, paste the link, check what was found and tap **Import**. Any layout works and the sheet is never changed. Tap **Refresh** whenever you like. Details are in the [Feature Guide](feature-guide.md#google-sheet).

### Bank Feeds (Plaid / Teller)

Go to **Settings → Bank**:
1. Enter your Plaid or Teller credentials.
2. Connect your bank accounts via the provider's secure link flow.
3. Sync transactions automatically.
4. Map provider categories to your VibeBudget categories.

### AI Provider

Go to **Settings → Advanced → AI assistant**:
- Choose Gemini or DeepSeek.
- Enter your API key.
- Select the model.

---

## 11. Import and Export Data

- **Settings → Import a file**: Excel or CSV. You see what was found, and what was skipped, before anything is saved.
- **Settings → Export**: Excel or CSV files.
- **Settings → Backup and restore**: one file with everything.

---

## 12. Verify Your Setup (Self-Hosted Only)

After configuring environment variables and optional providers, check **Settings → Advanced → Server setup** for a diagnostic overview:

- Supabase configuration status.
- AI server key configuration.
- Owner claim status.
- Feature availability summary.

Each check is public-safe — no secrets are exposed.

This row only appears when `VITE_SELF_HOSTED=true`.

---

## Next Steps

- Read the [Feature Guide](feature-guide.md) for a complete reference of every view and setting.
- Read the [Self-Hosting Guide](self-hosting.md) for deployment details.
- Read the [BYOK Provider Setup](byok-provider-setup.md) for provider configuration.
- Read the [Troubleshooting Guide](troubleshooting.md) for common issues.
