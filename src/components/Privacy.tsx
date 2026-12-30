import React from "react";

const REPOSITORY = "https://github.com/shubhamg0406/VibeBudget";

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="space-y-2">
    <h2 className="text-lg font-bold">{title}</h2>
    {children}
  </section>
);

const Bullets = ({ items }: { items: Array<[string, React.ReactNode]> }) => (
  <ul className="ml-5 list-disc space-y-2">
    {items.map(([name, text]) => <li key={name}><strong className="text-[var(--app-text)]">{name}:</strong> {text}</li>)}
  </ul>
);

/** Public page at /privacy. Google requires one for apps that read Drive or Sheets. */
export const Privacy: React.FC = () => (
  <main className="min-h-screen bg-[var(--app-shell)] px-4 py-10 text-[var(--app-text)]">
    <article className="mx-auto max-w-2xl space-y-8 text-sm leading-relaxed text-[var(--app-text-soft)]">
      <header className="space-y-3">
        <a href="/" className="text-xs font-semibold text-fintech-accent hover:underline">Back to VibeBudget</a>
        <h1 className="text-3xl font-bold tracking-tight text-[var(--app-text)]">Privacy</h1>
        <p className="text-xs text-fintech-muted">Last updated December 29, 2026</p>
        <p>
          VibeBudget is a free, open-source hobby project run by one person. It has no ads and no analytics,
          and your data is never sold. This page covers the site at vibebudget-chi.vercel.app and its Android app.
        </p>
      </header>

      <Section title="What is stored">
        <Bullets items={[
          ["Your Google profile", "name, email address and photo, received when you sign in."],
          ["Your budget", "the transactions, income, categories, targets, recurring rules and settings you add or import."],
          ["Connections you set up", "which Google Sheet and Drive folder you chose, and encrypted access to a bank feed if you connect one."],
          ["Your AI key", "only if you add one. It is saved in your profile without extra encryption, so use a key you can revoke."],
          ["Usage counts", "how many AI requests you made, kept for up to a few days to enforce daily limits."],
        ]} />
        <p>
          Your browser also keeps a copy of your data so the app opens quickly, plus Google access that expires after about an hour.
          Signing out clears both. Plaid and Teller keys stay in the open tab only.
        </p>
      </Section>

      <Section title="Who can see it">
        <p>
          Database rules allow each person to read and change only their own rows. The person who runs VibeBudget
          manages the database and could technically see its contents. If that does not suit you,
          you can <a href={REPOSITORY} className="text-fintech-accent underline">run your own copy</a>.
        </p>
      </Section>

      <Section title="Services that receive data">
        <Bullets items={[
          ["Supabase", "stores the database and handles sign-in."],
          ["Vercel", "hosts the website and its server code, and keeps short-lived technical logs."],
          ["Google sign-in", "confirms who you are."],
          ["Google Sheets and Drive", "used only if you connect them. VibeBudget reads the sheet you choose, and saves backups in its own Drive folder."],
          ["Google Gemini or DeepSeek", "used only when you ask the AI a question or scan a document. A question is sent with your transactions, income and categories. A scan sends the file. On free plans, the provider may use what it receives to improve its products."],
          ["Plaid or Teller", "used only if you connect a bank, through your own account with them."],
          ["Website icons", "for well-known shops, your browser asks Google for that shop's icon. Google sees the shop's web address, not your transaction."],
          ["Exchange rates", "come from Yahoo Finance through our server. Only the two currencies are sent."],
        ]} />
      </Section>

      <Section title="Google user data">
        <p>
          VibeBudget uses information received from Google only to provide the features described here, and does not use it for advertising.
          Rows imported from a sheet become part of your budget, so they are included if you ask the AI a question.
          VibeBudget's use of information received from Google APIs adheres to the{" "}
          <a href="https://developers.google.com/terms/api-services-user-data-policy" className="text-fintech-accent underline">Google API Services User Data Policy</a>,
          including the Limited Use requirements. You can withdraw access at any time in your{" "}
          <a href="https://myaccount.google.com/connections" className="text-fintech-accent underline">Google Account</a>.
        </p>
      </Section>

      <Section title="Taking or deleting your data">
        <Bullets items={[
          ["Export", "Settings → Data downloads everything as CSV, Excel or JSON."],
          ["Delete your account", "Settings → Maintenance → Delete My Account removes your login and all your rows from the live database right away."],
          ["Backups", "encrypted database backups may still contain deleted data. They are used only to recover from a failure."],
          ["Files in your own Drive", "are yours, and stay until you delete them."],
        ]} />
      </Section>

      <Section title="Questions and changes">
        <p>
          Open an issue on <a href={`${REPOSITORY}/issues`} className="text-fintech-accent underline">GitHub</a>. Issues are public, so leave out
          personal details. Changes to this page are recorded in the same repository.
        </p>
      </Section>
    </article>
  </main>
);
