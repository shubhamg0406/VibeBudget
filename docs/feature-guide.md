# VibeBudget Feature Guide

Complete reference for every view, panel, and setting in VibeBudget.

---

## Navigation

The app has a sidebar on desktop (1024 px and wider) and a menu at the bottom on phones: **Home**, **Entries**, **Add**, **Reports** and **Settings**. Add works from every page. Entries was called Transactions before, and its address is still `/transactions`.

At the top right of every page:
- **Ask** (the sparkle on phones) opens the AI assistant.
- **Your account** shows your name and email, Docs, and Log out. On desktop, Docs and Log out are also at the bottom of the sidebar.

---

## Home

Home is always about the current month. Every number on Home, Reports and Entries, and in the assistant's answers, comes from the same calculations.

**Made - Spent - Invested = Left over.** Left over is not a bank balance: the app does not know your bank balances. Amounts in other currencies are converted with your exchange rates.

### Spending or Invested

Every expense category counts as **Spending** or **Invested** (investments and savings). Invested entries stay in the list and in the import, but never count as spending, in the budget, or in what needs attention.

- The first time, the kind comes from a Type column in your sheet's budget (Investment or Savings), or else from the category's name. The import review shows this once.
- Change it any time in Settings, Categories. A refresh of the sheet never overwrites your choice.

### Left to spend

The budgets of your spending categories, minus what you spent, minus regular bills still to come this month. The amount per day divides it by the days left, today included. Tap Made, Spent or Invested to see the entries.

- A budget is only compared with spending in the categories that have one. What you spent in other categories is at the top of the Categories card.
- When your budgets are for less than half of your usual spending, or you have none, the page starts with what you spent, compared with your usual by this day. What is left of the budgets you have, or how far you are over them, is at the top of the Categories card. **Set budgets from what you usually spend** suggests an amount for each category without a budget. Change or untick them; nothing is saved until you press Save.
- Red means a budget was passed, or a finished month in which you spent more than you made. Investing more than was left is not red.

Money you set aside this month for yearly costs and goals is taken off too, and has its own line that opens [Money set aside](#money-set-aside). A bill paid from money you set aside before is not taken off again. When the set-aside takes the number below zero, Home shows the real number and says which part is set aside. While Home leads with **Spent so far**, the line is there but changes no number.

### Needs a look

At most three things: first the categories over their budget, then others by amount, such as spending well above your usual by this day of the month. Each line says what caused it and opens the entries. The amounts are those of the whole category, the same as in Reports. A bill paid as planned appears only when it puts its category over the budget. Anything under 5% or about $20 is left out.

A price rise is one of the three when a bill with a steady price goes up: see Subscriptions and bills. **Got it** hides it until the next rise.

### Coming up

- Regular bills and income still expected this month. They come from your recurring rules, and from guesses. A guess needs the same shop in each of your last three full months, at most five days and 25% apart, or the same amount every one or two weeks. It is marked "a guess", and is dropped when it is more than ten days late. Tap one and choose "Not a regular bill" if it is wrong.
- The expected result at month end: spent so far, plus bills to come, plus your usual everyday spending for the days left. "Usual" is the middle of your last three to six full months, without one-off purchases. With less than two full months of entries there is no estimate. The top of the page shows this result only when it clearly differs from today's.

### Spent so far

Your spending added up day by day, next to a usual month (dashed) and your budget (dotted). Point at a day, touch it or use the arrow keys to read it. The budget line shows only when your budgets cover at least half of what you usually spend. If only some categories have a budget, the lines are about those. The last day is the same number as in Reports.

### Latest entries

The six newest entries. Tap one to see it in Entries.

### Categories

The six categories closest to their budget, with the rest folded. The icon comes from the category's name; an unknown name gets a neutral one. Bills that came as planned, such as rent, go last. Change budgets in Settings, Categories.

---

## Entries

Everything you spent, made or invested, by day. Each day shows what you spent. Income and refunds are green with a plus, and invested money is blue.

### Adding an Entry

1. Tap **Add**. The amount comes first, and on a phone the number pad opens.
2. Type the amount. A small sum works too, such as `12.40+3.15` or `84/2`: you see the result, and only the result is saved. Phones have buttons for +, − and ÷.
3. Pick a shop you use often, or type a name.
4. Check the category. It is already chosen when you used this shop before: the latest category you chose for it. One you pick yourself is never replaced.
5. Tap **Save**. The date is today unless you change it.

Switch to **Income** at the top. Under **More**:
- **Notes** and **Currency**.
- **This is a refund**: money that came back. It lowers what you spent.
- **Repeat monthly**: adds the entry every month, on the day you choose, until a date if you set one.

If you close the form before saving, what you typed is there again next time, on the same device.

### Editing and Deleting

- Tap an entry to change or delete it.
- A delete happens at once, and **Undo** brings the same entry back. Undo stays for 30 seconds, and Ctrl+Z or Cmd+Z does the same.
- An entry that repeats every month asks whether to delete only this one, or to stop repeating too.
- On a wide screen, **Select** lets you pick several entries, then change their category or delete them. Hold Shift to pick a range. Undo works here too.

### Search and Filters

- **Search** looks in shop, note, category and amount. Several words must all match.
- **All, Spending, Income, Invested**, the period and the category are one tap away.
- **More** has dates, amounts and the order: newest, oldest, largest or smallest first. Each of these shows as a button below the filters. Tap it to remove it.
- One line says how many entries are shown and what they add up to. **Show all** removes every filter.
- On a wide screen, a summary beside the list shows what was spent, made and invested in it, and its largest categories. Tap one to filter by it.
- Filters are part of the address, so you can bookmark a filtered list.

With a keyboard, the arrow keys, Page Up, Page Down, Home and End move through the list, and Enter opens an entry.

### Repeating Entries

**Repeating** appears once an entry repeats. It shows what comes in the next 30 days, and lets you pause or stop each one. Entries already added stay. Those still due this month are also on Home, under "Coming up".

### Duplicates

When two expenses are the same in every detail, a line above the list says so. **Review** lists them. One of each stays, and you untick those you made on purpose.

### Scanning a Receipt

**Scan receipt** reads photos and PDF files. Check each line, correct what is wrong, untick what you don't want, and add the rest. It works for income too. It needs an AI provider: see Settings → Advanced → AI assistant.

### Sheet Refresh

When a Google Sheet is connected, **Refresh** brings in new and edited rows. If something needs a look first, the review screen opens. An entry you deleted stays away, and one you brought back is not added twice.

### Other Currencies

An entry in another currency shows its own amount, and below it about what that is in your main currency.

---

## Reports

Pick a **month**, a **year** or any **dates**, with quick choices for the last 3, 6 or 12 full months. The address holds the period, so a report can be bookmarked.

- **Left over**, with a bar of what you spent, invested and kept. When more went out than you made, a line in the bar marks what you made. When that is only because you invested more than was left, the page starts with what you spent instead.
- An investment far larger than the rest is drawn shorter, with a cut through its bar and its amount written out, so that the other amounts and months stay readable.
- What you made, the savings rate (Made - Spent) / Made, and the average spending per day.
- **Month by month**, for a year or several whole months: every month with its four amounts, and totals that add up. Tap a month to open it.
- **What you spent it on**: categories, largest first. The dark line marks what you compare with: your usual month, the month before, or the same month last year. A month that is still running is compared with the same days of earlier months. Open a category for its shops, its last twelve months and its budget.
- **Where each month went**: a bar for each month. Tap one to open that month.
- **Where it came from**: income by category, with targets.
- **What you invested**: the categories that count as Invested.

Every amount opens its list in Entries, already filtered. "Show all" there removes the filter.

### Subscriptions and bills

Opens from Reports, and with **All bills** under Coming up on Home. Everything that comes back and counts as spending, with its amount, how often it comes, the next date and what it costs in a year. The total spreads quarterly and yearly bills over the year. Bills have the same amounts as in Coming up.

- **What counts**: your repeating entries, guesses with a steady price, and guesses with a varying amount in a category such as utilities, phone, insurance, housing, childcare, loans or memberships, when nothing else was bought at that shop. A monthly guess works as in Coming up. A bill every three months needs three payments, a yearly one two, and no other purchases at that shop.
- **Maybe bills**: everything else that comes back, such as groceries or fuel around the same day each month. It is closed and not in the totals. **Count as a bill** moves a shop up, **Do not count it** moves it back. Groceries, eating out and fuel need six payments of exactly the same amount before they count by themselves. Coming up on Home can still list such a shop, because it shows what is likely to be paid this month.
- **about** marks a bill whose amount differs from time to time, such as electricity.
- **Price rises**: at least about 5% and $1, after three payments at the same price (two for quarterly and yearly bills). A rise of more than half counts once the new price came twice. A bill whose amount varies never gives one. Home shows a rise for three months, this page for a year.
- **Seems to have stopped**: no payment came when the last one was due, and by now a whole month has passed for a monthly bill. It is only a mark, does not count in the totals, and goes away after about half a year.
- **Not a subscription** takes out a wrong guess here and in Coming up. The list of what you marked is on the same page, with **Show again**.

The addresses of the earlier Stats and Monthly pages open Reports.

### Money set aside

Opens from Reports, and from the line about money set aside on Home. It is a plan: the money is still in your account and never shows as spent.

#### Goals

- A goal has a name, an amount and what you already saved. Choose the month you want to be there, and the app says how much that is a month, the last month included. Or choose an amount each month, and the app says when you get there.
- **Skip this month** and **Different amount this month** change one month. The months ahead share the rest. When the month of the goal has passed, nothing more is set aside until you choose a new one.
- **Take money out** gives it back to Left to spend this month. Money you already had before the goal was never taken off, so it is not added.
- When a goal is reached, Home says so until you press **Got it**, and nothing more is set aside. **Mark as used** ends it: choose the purchase, and it is paid from the goal and not from this month.
- Investments are not a goal by themselves.

#### Yearly costs

For costs that do not come every month, such as insurance, gifts or a trip. It suggests the quarterly and yearly bills found in your entries, and you can add your own. Nothing counts before you choose it.

- **How much**: what is still needed, in equal parts over the months before the due month. The due month already saves for the next time. Whoever starts late sets aside more each month. A cost that is due in the month you add it is not saved for until the next time.
- **When it is paid**: everything set aside for it is used. If it cost more, the difference comes out of this month. If it cost less, the rest comes back. A bill counts as paid when an entry at the same shop is at least half the planned amount, up to three months early for a yearly bill. A new shop name is recognised by the category, about the same amount and about the right day.
- **Several purchases**, such as gifts: everything in that category in the due month and the month before is paid from it. **Paid with another purchase** adds one you made earlier. What is not used comes back after the due month.
- **Not this time** gives the money back when a bill does not come. The app never decides that by itself: until you say so the money stays reserved, and Home asks after 30 days.
- **Change** keeps what you set aside so far and changes this month and the months ahead.
- **Turn off** gives back everything set aside so far, with **Undo** for the rest of that month. Money that comes back has its own line on Home that month. What you already had before you added the cost was never taken off, so it is not added there either. **Not a subscription** on a bill also turns off its set-aside.
- Costs outside your budgets were never part of Left to spend, so for those only money that was not needed comes back.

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

Choose your main currency. Totals are converted to it, and entries keep the currency you typed. Budgets keep their number, and the plans for money set aside are converted. When there is no rate for that, the main currency is not changed and the app asks for one. For each other currency, pick a rate: **Live** (Yahoo Finance, refreshed after 24 hours), **Fixed** (you type it) or **Per Transaction** (kept from the day you added the entry).

### Connections

#### Google Sheet

Reads your sheet and never changes it. Any layout works: separate tabs, one list with a type column, signed amounts, debit and credit columns, or a grid with months.

1. Connect Google and choose your sheet. It stays private. For a sheet that is already shared by link, you can paste the link instead. Anyone who has such a link can read the whole sheet.
2. Answer a question if something is unclear, such as the order of day and month, or the currency.
3. Check the review screen: how many expenses, income entries, categories and targets were found, a few sample rows, and what was skipped and why. Switch off what you don't want.
4. Tap **Import**. Nothing is saved before that.

After that, **Refresh** (here or under Entries) brings in new and edited rows. It stops and asks first when rows would be removed, a tab is missing, or something else needs a look.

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
