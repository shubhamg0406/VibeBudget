# VibeBudget Feature Guide

Complete reference for every view, panel, and setting in VibeBudget.

---

## Navigation

The app has a sidebar on desktop (≥ 1024px) and a bottom navigation bar on mobile. Five main destinations:

| Nav Item | Icon | View |
|----------|------|------|
| Home | House | Dashboard |
| Transactions | List | Transactions |
| Stats | Bar chart | Stats (Analysis) |
| Monthly | Calendar check | Monthly Analysis |
| Settings | Gear | Settings |

Additional access points in the header toolbar:
- **Search bar** (desktop): context-sensitive search for the current view.
- **Profile avatar**: opens the profile menu — shows your name and email, Sign Out button.
- **Docs link** (sidebar bottom): opens the built-in documentation viewer.
- **AI assistant button** (sparkle, top right): opens the AI chat panel.

---

## Dashboard

The Dashboard is the default view after sign-in. It gives a real-time snapshot of your financial health for the selected date range.

### Date Range Selector

Controls which period all Dashboard data reflects.

| Option | What it covers |
|--------|---------------|
| This Month | First to last day of current calendar month |
| Last Month | Previous calendar month |
| Last 3 Months | Rolling 90-day window |
| Last 6 Months | Rolling 180-day window |
| Last 12 Months | Rolling 365-day window |
| YTD | January 1 of the current year to today |
| Custom | Any start and end date you specify |

### KPI Strip

Four cards at the top of the Dashboard:

- **Total Income**: sum of all income records in the selected period. Green badge shows percentage change vs. the prior equivalent period.
- **Total Spent**: sum of all expense records. Red badge shows percentage change vs. prior period.
- **Current Balance**: Total Income minus Total Spent. Blue if positive, red if negative. No delta badge.
- **Tracked Targets**: count of active expense and income category targets combined.

All monetary values convert to your base currency using the configured exchange rates.

### Insights Panel

Data-driven signals organized into tiles. Toggle between **This Month** and **YTD** with the period selector.

**Hero tiles (large)**:
- **Budget used**: percentage of total expense target consumed in the period.
- **Net take-home**: income minus expenses for the period.
- **Projected balance**: estimated end-of-period balance based on current spend rate.

**Support tiles (smaller)**:
- **Top category**: the expense category with the highest spend.
- **Savings rate**: percentage of income not spent.
- **Spend trend**: direction of spending vs. prior period (Up, Down, Flat).

**Secondary tiles** (click "See more"):
- **Fixed spend**: total of fixed/recurring expenses.
- **Spend buffer**: headroom remaining vs. targets.

**Smart alerts** (shown below tiles when active): actionable warnings such as over-budget categories, stale exchange rates, or upcoming recurring transactions due in the next 30 days. Each alert is a color-coded pill.

### Available Balance Card

Shows your net position in the selected period.

- **Available Balance**: Total Income minus Total Spent (same as Balance KPI).
- **Net Flow**: same value expressed in thousands (e.g., 1.2k).
- **Spend Pace**: percentage of income that has been spent.
- **Spending Ratio progress bar**: visual representation of spend pace, green gradient from left. Animated on load.
- **Smart Forecast** and **Saving Velocity** sub-cards: qualitative signals about end-of-month trajectory and whether you are in an accumulation or drawdown phase.

On empty state (no transactions yet), this card shows a Getting Started checklist with links to add a transaction, set a budget target, and configure currency.

### Expense Targets

Panel showing all expense categories with their budget tracking:

- **Active**: count of categories with data in the period.
- **Over Limit**: count of categories where spend exceeds the prorated target.
- Per-category row: category name, spend vs. prorated target (in base currency), progress bar, percentage used.
  - Bar is green when under target, red when over target.
  - **Edit**: inline edit button lets you change the monthly target amount without leaving the Dashboard. Enter a new value and press the check to save.

Prorating: if the date range covers multiple months, the monthly target is multiplied by the month count. For custom ranges, it is prorated by days.

### Income Targets

Panel showing income categories with targets:

- Header shows how many categories are on track (received ≥ target).
- Per-category row: category name, received vs. prorated target, progress bar.
- Bar uses a teal gradient; does not turn red when over target (exceeding income targets is generally good).
- Shows up to 6 categories.

---

## Transactions

All expense and income records in a unified, searchable, filterable ledger.

### Adding a Transaction

**Single add**:
1. Click the `+` FAB button (mobile: bottom-right float; desktop: top of Transactions view).
2. Choose **Expense** or **Income**.
3. Fill in the form:
   - **Date**: defaults to today. Pick any date.
   - **Vendor** (expense) or **Source** (income): free text.
   - **Amount**: numeric. For formula support, prefix with `=` (e.g., `=15.99+3.00`).
   - **Currency**: defaults to your base currency. Change if the transaction was in another currency.
   - **Category**: choose from your configured categories.
   - **Notes**: optional free text.
4. Save.

**Bulk add**: click the bulk add option to enter multiple rows in a table-style form.

### Editing and Deleting

- Tap or click any transaction row to open the edit form.
- Change any field and save.
- Delete button removes the record (with confirmation on mobile).
- Recurring instances show a recurring badge; editing them updates that specific instance only.

### Search and Filters

- **Search bar**: full-text search across vendor/source, category name, and notes. Results update in real time.
- **Filter button** (funnel icon): opens filter controls:
  - **Type**: All, Expense, Income.
  - **Category**: filter to a single category.
  - **Amount range**: min and max amount.
  - **Date range**: start and end date.
- Multiple filters combine with AND logic.
- Active filters shown as dismissible pills.

### Sort

Toggle sort order by clicking column headers or the sort button:
- Sort by **date** (newest first by default, toggle to oldest first).
- Sort by **amount** (highest to lowest, toggle to lowest to highest).

### Recurring Transactions

- Transactions with recurring rules show a **Repeat** badge on the row.
- Upcoming recurring transactions appear in the Dashboard smart alerts (within 30 days).
- Manage recurring rules via the recurring rules panel.

### Duplicate Detection

Click the **duplicate detection** icon to open the Duplicate Detection panel:
- Scans all transactions for likely duplicates based on date, amount, and vendor similarity.
- Shows candidate pairs with a confidence indicator.
- Options: mark as duplicate (keep one, delete the other), dismiss (keep both).

### OCR / Document Import

Click the **scan** icon (receipt with camera) to open document OCR:
- Upload a receipt, invoice, or statement image.
- AI extracts transaction details (vendor, amount, date, category suggestion).
- Review and confirm before committing.
- Requires an AI provider configured in Settings → Advanced → AI assistant.

### Sheet Refresh

When a Google Sheet is connected, **Refresh** brings in new and edited rows. If something needs a look first, the review screen opens.

### Multi-Currency Display

Each transaction row shows:
- Original amount in the transaction's currency.
- Converted amount in your base currency (using the exchange rate for that currency).

---

## Stats

Category-level analysis for the current date range (controlled independently in Stats view).

### Overview Tab

- **Expense pie chart**: each expense category as a proportion of total spend. Hover for exact values.
- **Income vs. Expenses bar chart**: side-by-side comparison per category or period.
- **Category table**: each expense category with total spend and percentage of total.
  - Toggle **All** vs. **Core** expense mode. Core excludes fixed/recurring expenses to show discretionary spend.

### Comparison Tab

Compare two time periods side by side.

**Preset comparisons**:
- This month vs. last month
- This month vs. same month last year
- Past 3 months (incl. this month) vs. last year
- Past 6 months (incl. this month) vs. last year
- Past 12 months vs. last year
- Year to date vs. last year
- Custom (choose both periods manually)

Each comparison shows:
- Income, spend, and balance for both periods.
- Category-level breakdown for both periods.
- Delta indicators (amount and percentage change).

### Deep Dive Tab

- Select a single category.
- View that category's spending across the time range (bar chart by month or week).
- Identify trends, spikes, and quiet periods.

---

## Monthly Analysis

Month-by-month view of a single calendar month.

### Month Navigation

- Use the **month picker** (input or arrows) to navigate to any month.
- Defaults to the current month.

### Monthly KPIs

- **Income**: total for the selected month.
- **Expenses**: total for the selected month.
- **Balance**: income minus expenses.
- **Savings Rate**: (1 - spend/income) × 100%, shown as a percentage.

### Expense Pie Chart

Proportional breakdown of expenses by category for the month. Hover for values.

### Category Table

All expense categories with:
- Spend in the month.
- Monthly target amount.
- Over/under indicator.

### Prior Month Comparison

Quick summary comparing the selected month to the immediately prior month: income delta, expense delta, balance delta.

---

## AI Chat

Floating chat panel accessible from the sparkle button (top right of any view).

### Opening and Closing

- Click the sparkle button to open. Click again or press X to close.
- The panel floats over the current view; the rest of the app remains accessible.

### Asking Questions

Type any question about your finances and press Send or Enter. The AI has read access to your current transaction and category data.

**Built-in starter prompts** (shown when chat is empty):
- "How am I tracking against my budget targets?"
- "What's my biggest spending category this month?"
- "Show me all transactions above $100"
- "How does this month compare to last month?"
- "Am I saving money?"

Click any starter prompt to send it immediately.

### AI Context

The AI receives your transaction records, income records, expense categories, and category targets. It does not have access to your credentials, linked accounts, or external integrations.

### Session Persistence

Chat history persists for the duration of your browser session (via `sessionStorage`). Closing and reopening the panel restores your conversation. History is cleared when you sign out.

### Provider Setup

- **Hosted**: a server-side Gemini key is pre-configured. Chat works without any user configuration.
- **Self-Hosted / BYOK**: configure your own key in **Settings → Advanced → AI assistant** (Gemini or DeepSeek). Your key is stored client-side and sent directly to the AI API.

---

## Settings

One page with four groups. Each row shows its current state and opens one screen. Links to the earlier tabs still work.

### Budget

#### Categories and targets

Add, rename or delete categories and set a monthly target. Entries keep their category name when a category is deleted.

#### Currency

Choose your main currency. Totals are converted to it, and entries keep the currency you typed. For each other currency, pick a rate: **Live** (Yahoo Finance, refreshed after 24 hours), **Fixed** (you type it) or **Per Transaction** (kept from the day you added the entry).

### Connections

#### Google Sheet

Reads your sheet and never changes it. Any layout works: separate tabs, one list with a type column, signed amounts, debit and credit columns, or a grid with months.

1. Connect Google and choose your sheet. It stays private. For a sheet that is already shared by link, you can paste the link instead. Anyone who has such a link can read the whole sheet.
2. Answer a question if something is unclear, such as the order of day and month, or the currency.
3. Check the review screen: how many expenses, income entries, categories and targets were found, a few sample rows, and what was skipped and why. Switch off what you don't want.
4. Tap **Import**. Nothing is saved before that.

After that, **Refresh** (here or under Transactions) brings in new and edited rows. It stops and asks first when rows would be removed, a tab is missing, or something else needs a look.

- A refresh that needs a look shows the new, edited and removed rows, with old and new values.
- Entries from the older sheet import are linked to their rows, not copied. If some match no row, you choose to keep or remove them.
- Moving to a newer copy of your sheet: tap **Use a different sheet** and choose it. Rows that both sheets hold are matched, not added again. Entries that only the earlier sheet had stay.
- The review can also remove starting categories that have no entries, no target and no place in your sheet. It names them and is off until you switch it on.
- Refreshing twice changes nothing. Two identical purchases on one day stay two entries.
- Only entries that came from this sheet are edited or removed. Entries from a bank, a file or your own hand are never touched.
- Rows that look the same as entries from elsewhere are counted, and you choose whether to add them.
- What you delete or rename in the app stays that way.
- **Undo** takes back the last import. If an import fails halfway, nothing is kept.
- If a column was read wrongly, open **Something looks wrong?** on the review screen and pick the right one.

#### Bank

Connect Plaid or Teller with your own keys, then **Sync now**. Keys are forgotten when you close the app. Under **Category matching** you can say which category a bank label belongs to. Disconnecting keeps the entries.

### Your data

#### Import a file

Excel or CSV, with the same review screen and undo as a Google Sheet. Sample files are on the same screen.

#### Export

Excel or CSV files (zip), with a choice of lists. An exported file can be imported again.

#### Backup and restore

- **Save a backup** downloads everything as one JSON file. Bank keys are not in it.
- **Restore from a file** adds what is missing. **Replace everything** first removes what is in the app and needs a typed confirmation.
- **Google Drive backup** saves a copy after each change.

### Account

Shows who is signed in, with **Sign out** and **Delete account**. Deleting removes the account and all its data for good.

### Advanced

- **AI assistant**: use your own Gemini or DeepSeek key for chat and receipts. It is saved in your profile. Without one, the server's key is used when there is one.
- **Clear data**: remove all expenses or income, delete all categories, or go back to the starting categories. The screen says what you lose, asks you to type DELETE, and then says what happened. Entries that still use a deleted category move to "Misc." or "Other".
- **Server setup** (only when `VITE_SELF_HOSTED=true`): shows which parts of the server are set up, without showing keys.

---

## Onboarding

Three steps for new users:

1. **Currency**
2. **Your entries**: from a Google Sheet, from a file, or by hand
3. **Done**

Progress is saved, and the wizard does not come back once it is finished.

---

## Docs

Click **Docs** in the sidebar (desktop) or from the navigation to open the built-in documentation viewer.

- Opens as a full-screen overlay.
- Includes product guides, settings references, and developer documentation.
- Navigates via browser history (back button returns to the previous view).

---

## Keyboard Shortcuts and Accessibility

- All interactive elements are keyboard-accessible.
- Modal dialogs trap focus and close on Escape.
- Animations use `motion/react` and respect `prefers-reduced-motion`.

---

## Data Privacy

- All data is tied to your Google account and stored in your own Supabase database (self-hosted) or the managed database (hosted).
- No data is shared with third parties beyond the configured optional integrations.
- AI chat queries your local transaction data on each request; no data is cached on VibeBudget AI servers.
- Exchange rates are fetched from Yahoo Finance with no user data attached.
- See [Security & Privacy](security-privacy.md) for full details.
