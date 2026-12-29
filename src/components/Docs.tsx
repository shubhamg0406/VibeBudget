import React, { useState, useMemo, useRef, useEffect } from "react";
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  ExternalLink,
  FileText,
  Globe,
  Menu,
  Moon,
  SunMedium,
  X,
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import type { Theme } from "../types";

interface DocsProps {
  theme: Theme;
  onToggleTheme: () => void;
  onBack: () => void;
}

interface DocSection {
  id: string;
  label: string;
  icon: React.ComponentType<{ size?: number }>;
  children?: { id: string; label: string }[];
}

const SECTIONS: DocSection[] = [
  { id: "overview", label: "Overview", icon: BookOpen },
  { id: "hosted-vs-self-hosted", label: "Hosted vs Self-Hosted", icon: Globe },
  {
    id: "setup",
    label: "Setup Guides",
    icon: FileText,
    children: [
      { id: "local-setup", label: "Local Setup" },
      { id: "supabase-setup", label: "Supabase Setup" },
      { id: "google-sign-in", label: "Google Sign-In" },
      { id: "vercel-hosting", label: "Vercel Hosting" },
      { id: "env-vars", label: "Environment Variables" },
    ],
  },
  {
    id: "integrations",
    label: "Integrations",
    icon: Globe,
    children: [
      { id: "ai-providers", label: "AI: Gemini & DeepSeek" },
      { id: "google-workspace", label: "Google Drive & Sheets" },
      { id: "plaid", label: "Plaid Bank Feed" },
      { id: "teller", label: "Teller Bank Feed" },
    ],
  },
  {
    id: "user-guide",
    label: "User Guide",
    icon: BookOpen,
    children: [
      { id: "dashboard", label: "Dashboard" },
      { id: "transactions", label: "Transactions & Income" },
      { id: "settings", label: "Settings & Data Hub" },
      { id: "integrations-guide", label: "Integrations" },
      { id: "imports", label: "Imports" },
    ],
  },
  { id: "troubleshooting", label: "Troubleshooting", icon: FileText },
];

const Code = ({ children }: { children: React.ReactNode }) => <code className="rounded bg-[var(--app-ghost)] px-1">{children}</code>;

const Pre = ({ children }: { children: string }) => (
  <pre className="mt-2 overflow-x-auto rounded-lg border border-[var(--app-border)] bg-[var(--app-ghost)] p-3 text-xs"><code>{children}</code></pre>
);

const Card = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-panel)] p-4">
    <h3 className="text-sm font-bold">{title}</h3>
    <div className="mt-2 text-xs leading-relaxed text-fintech-muted">{children}</div>
  </div>
);

const List = ({ items, ordered }: { items: React.ReactNode[]; ordered?: boolean }) => {
  const Tag = ordered ? "ol" : "ul";
  return (
    <Tag className={`ml-4 space-y-1.5 ${ordered ? "list-decimal" : "list-disc"}`}>
      {items.map((item, index) => <li key={index}>{item}</li>)}
    </Tag>
  );
};

const Rows = ({ rows }: { rows: [string, string][] }) => (
  <dl className="divide-y divide-[var(--app-border)]">
    {rows.map(([name, text]) => (
      <div key={name} className="py-2 sm:flex sm:gap-4">
        <dt className="break-words font-medium text-[var(--app-text)] sm:w-2/5 sm:shrink-0">{name}</dt>
        <dd>{text}</dd>
      </div>
    ))}
  </dl>
);

function Step({ number, title, children }: { number: number; title: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-4">
      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-fintech-accent/15 text-xs font-bold text-fintech-accent">
        {number}
      </div>
      <div className="min-w-0 flex-1">
        <h3 className="text-sm font-bold">{title}</h3>
        {children}
      </div>
    </div>
  );
}

const CONTENTS: Record<string, React.ReactNode> = {
  "overview": (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold tracking-tight">VibeBudget Documentation</h1>
      <p className="text-sm leading-relaxed text-fintech-muted">
        VibeBudget is an open-source personal finance tracker. Track spending, set budgets,
        analyze trends — all without locking your data into a proprietary system.
      </p>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-panel)] p-4">
          <h3 className="text-sm font-bold">Core Features</h3>
          <ul className="mt-3 space-y-2 text-xs text-fintech-muted">
            <li className="flex items-start gap-2"><CheckCircle2 size={14} className="mt-0.5 shrink-0 text-fintech-accent" />Dashboard with KPIs, trends, and budget targets</li>
            <li className="flex items-start gap-2"><CheckCircle2 size={14} className="mt-0.5 shrink-0 text-fintech-accent" />Transaction ledger with search, filters, and sorting</li>
            <li className="flex items-start gap-2"><CheckCircle2 size={14} className="mt-0.5 shrink-0 text-fintech-accent" />Category-level spending and income analysis</li>
            <li className="flex items-start gap-2"><CheckCircle2 size={14} className="mt-0.5 shrink-0 text-fintech-accent" />Multi-currency support with exchange rates</li>
            <li className="flex items-start gap-2"><CheckCircle2 size={14} className="mt-0.5 shrink-0 text-fintech-accent" />CSV/Excel import/export</li>
          </ul>
        </div>
        <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-panel)] p-4">
          <h3 className="text-sm font-bold">Integrations</h3>
          <ul className="mt-3 space-y-2 text-xs text-fintech-muted">
            <li className="flex items-start gap-2"><CheckCircle2 size={14} className="mt-0.5 shrink-0 text-fintech-accent" />Google Sign-In</li>
            <li className="flex items-start gap-2"><CheckCircle2 size={14} className="mt-0.5 shrink-0 text-fintech-accent" />Google Drive backup / restore</li>
            <li className="flex items-start gap-2"><CheckCircle2 size={14} className="mt-0.5 shrink-0 text-fintech-accent" />Google Sheets import and sync</li>
            <li className="flex items-start gap-2"><CheckCircle2 size={14} className="mt-0.5 shrink-0 text-fintech-accent" />AI chat (Gemini / DeepSeek)</li>
            <li className="flex items-start gap-2"><CheckCircle2 size={14} className="mt-0.5 shrink-0 text-fintech-accent" />Bank feeds (Plaid / Teller)</li>
          </ul>
        </div>
      </div>

      <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-panel)] p-4">
        <h3 className="text-sm font-bold">Product Principles</h3>
        <ul className="mt-3 space-y-2 text-xs text-fintech-muted">
          <li><strong className="text-[var(--app-text)]">Clarity first</strong> — dashboards emphasize decisions, not noise.</li>
          <li><strong className="text-[var(--app-text)]">Local-first feel</strong> with cloud safety nets.</li>
          <li><strong className="text-[var(--app-text)]">User-controlled data</strong> movement through Drive/Sheets integrations.</li>
          <li><strong className="text-[var(--app-text)]">BYOK (Bring Your Own Key)</strong> — every paid service is optional and self-configured.</li>
        </ul>
      </div>
    </div>
  ),

  "hosted-vs-self-hosted": (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold tracking-tight">Hosted vs Self-Hosted</h1>
      <Card title="Hosted">
        <p>Sign in at vibebudget-chi.vercel.app. The database, hosting and a shared AI allowance are looked after for you. Bank feeds use your own provider account.</p>
      </Card>
      <Card title="Self-hosted">
        <p>Run the same code on your own Supabase project and Vercel account. Both have free plans that are enough for personal use. You hold the database, the keys and the backups.</p>
      </Card>
      <Card title="Good to know">
        <List items={[
          "Free Supabase projects pause after about 7 days without activity. A daily scheduled job keeps yours awake.",
          "Free Supabase projects have no backups. See ops/backup in the repository for a free weekly encrypted backup.",
        ]} />
      </Card>
    </div>
  ),

  "local-setup": (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold tracking-tight">Local Setup</h1>
      <div className="space-y-4">
        <Step number={1} title="Get the code (Node 22)">
          <Pre>{"git clone https://github.com/shubhamg0406/VibeBudget.git\ncd VibeBudget\nnpm install"}</Pre>
        </Step>
        <Step number={2} title="Look around with sample data">
          <Pre>npm run dev:test</Pre>
          <p className="mt-1 text-xs text-fintech-muted">Opens http://127.0.0.1:4173 with made-up data. No accounts or keys needed.</p>
        </Step>
        <Step number={3} title="Or connect a real database">
          <Pre>cp .env.example .env.local</Pre>
          <p className="mt-1 text-xs text-fintech-muted">Fill in the three Supabase values from a separate test project, never your production one. See Supabase Setup.</p>
        </Step>
        <Step number={4} title="Start the app">
          <Pre>npm run dev</Pre>
          <p className="mt-1 text-xs text-fintech-muted">The website runs on port 8888 and its API on port 3000.</p>
        </Step>
      </div>
    </div>
  ),

  "supabase-setup": (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold tracking-tight">Supabase Setup</h1>
      <p className="text-sm text-fintech-muted">Supabase stores the data and handles sign-in.</p>
      <div className="space-y-4">
        <Step number={1} title="Create a project">
          <p className="mt-1 text-xs text-fintech-muted">Create a free project at supabase.com.</p>
        </Step>
        <Step number={2} title="Create the tables">
          <p className="mt-1 text-xs text-fintech-muted">Open the SQL editor and run each file in <Code>supabase/migrations</Code>, in number order. They also turn on the rules that let people see only their own rows.</p>
        </Step>
        <Step number={3} title="Copy three values">
          <p className="mt-1 text-xs text-fintech-muted">From Project Settings → API, copy the project URL, the <Code>anon</Code> key and the <Code>service_role</Code> key into the variables listed under Environment Variables. The <Code>service_role</Code> key bypasses all access rules: keep it on the server only.</p>
        </Step>
      </div>
    </div>
  ),

  "google-sign-in": (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold tracking-tight">Google Sign-In</h1>
      <p className="text-sm text-fintech-muted">Google is the only way to sign in.</p>
      <Card title="Steps">
        <List ordered items={[
          "In Google Cloud Console, create an OAuth client of type Web application.",
          <>Add <Code>https://YOUR-PROJECT.supabase.co/auth/v1/callback</Code> as an authorized redirect URI.</>,
          "In Supabase, open Authentication → Providers → Google and enter the client ID and secret.",
          "In Supabase, open Authentication → URL Configuration. Set the Site URL to your website and add it to the redirect URLs.",
          <>For the Android app, also add <Code>com.vibebudget.app://login-callback</Code> to the redirect URLs.</>,
        ]} />
      </Card>
    </div>
  ),

  "vercel-hosting": (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold tracking-tight">Vercel Hosting</h1>
      <Card title="Steps">
        <List ordered items={[
          "Import the repository in Vercel. The free Hobby plan is enough for personal use.",
          "Add the environment variables. Mark everything without the VITE_ prefix as sensitive.",
          "Deploy, then set your Vercel address as the Site URL in Supabase.",
        ]} />
      </Card>
      <Card title="Keeping the database awake">
        <p>A Vercel cron job reads from the database once a day, so Supabase does not pause it. It runs only when <Code>CRON_SECRET</Code> is set. Check it under Settings → Cron Jobs in Vercel.</p>
      </Card>
    </div>
  ),

  "env-vars": (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold tracking-tight">Environment Variables</h1>
      <p className="text-sm text-fintech-muted">Values that start with <Code>VITE_</Code> are built into the website and visible to everyone. Everything else stays on the server.</p>
      <Card title="All variables">
        <Rows rows={[
          ["VITE_SUPABASE_URL", "Required. Supabase project URL"],
          ["VITE_SUPABASE_ANON_KEY", "Required. Public key; access rules protect the data"],
          ["SUPABASE_SERVICE_ROLE_KEY", "Required, secret. Used by the API routes"],
          ["CRON_SECRET", "Secret. A long random value that protects the daily keep-alive job"],
          ["PLAID_ENCRYPTION_PEPPER", "Secret. At least 32 random characters; needed for Plaid and Teller. Changing it disconnects every bank"],
          ["GEMINI_API_KEY", "Secret, optional. Shared AI key for people without their own"],
          ["GEMINI_MODEL", "Optional. Default gemini-2.5-flash"],
          ["AI_CHAT_DAILY_LIMIT_PER_USER / _TOTAL", "Optional. Shared-key chat limits, default 30 / 150 a day"],
          ["AI_OCR_DAILY_LIMIT_PER_USER / _TOTAL", "Optional. Shared-key document limits, default 20 / 150 a day"],
          ["PLAID_COUNTRY_CODES", "Optional. Default US,CA"],
          ["VITE_GOOGLE_PICKER_API_KEY", "Optional. Browser key for the Google file picker"],
          ["VITE_API_BASE_URL", "Optional. API address used by the Android app"],
          ["VITE_SELF_HOSTED", "Optional. true shows the Setup tab"],
        ]} />
      </Card>
    </div>
  ),

  "ai-providers": (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold tracking-tight">AI — Gemini & DeepSeek</h1>
      <p className="text-sm text-fintech-muted">AI answers questions in the chat and reads receipts and statements you upload. It is optional.</p>
      <Card title="Shared allowance">
        <p>The hosted app includes a small number of AI requests per person per day, with a cap for everyone together. If you reach it, wait until tomorrow or add your own key.</p>
      </Card>
      <Card title="Your own key">
        <List items={[
          <>Gemini: create a key in <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer" className="text-fintech-accent underline">Google AI Studio</a>.</>,
          <>DeepSeek: create a key at <a href="https://platform.deepseek.com" target="_blank" rel="noopener noreferrer" className="text-fintech-accent underline">platform.deepseek.com</a>.</>,
          "Enter it in Settings → AI. It is saved in your profile so it works on all your devices. Clear it there to remove it.",
        ]} />
      </Card>
      <Card title="What is sent">
        <p>Each chat question goes to the provider together with your transactions, income and categories, because the answer depends on them. Document scans send the file.</p>
      </Card>
    </div>
  ),

  "google-workspace": (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold tracking-tight">Google Drive & Sheets</h1>
      <Card title="Google Sheets">
        <List items={[
          "Pick a sheet in Settings → Connections, map its columns and pull. Data flows one way, from the sheet into VibeBudget. The sheet is never changed.",
          "Pulling again adds only new rows. Sorting the sheet or adding rows in the middle is fine.",
          "Two identical rows in the sheet become two entries.",
          "Entries you edited or deleted in VibeBudget stay that way.",
          "A full reconcile also lists entries whose sheet row has changed or gone, and removes them only if you tick the box.",
        ]} />
      </Card>
      <Card title="Google Drive backup">
        <p>Saves a <Code>budget.json</Code> copy in one VibeBudget folder in your Drive. VibeBudget can open only files it created or that you picked.</p>
      </Card>
      <Card title="If you host it yourself">
        <p>Turn on the Google Sheets, Drive and Picker APIs in Google Cloud. Reading sheets uses the <Code>spreadsheets.readonly</Code> permission, so Google shows a warning and limits you to 100 users until it has verified your app.</p>
      </Card>
    </div>
  ),

  "plaid": (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold tracking-tight">Plaid Bank Feed</h1>
      <Card title="What you need">
        <List items={[
          <>Your own <a href="https://dashboard.plaid.com" target="_blank" rel="noopener noreferrer" className="text-fintech-accent underline">Plaid</a> account, with its client ID and secret.</>,
          "Sandbox is free and uses made-up banks. Real banks need Production access, which Plaid approves. Check your dashboard for current prices.",
          <>The site owner must have set <Code>PLAID_ENCRYPTION_PEPPER</Code>.</>,
        ]} />
      </Card>
      <Card title="How syncing works">
        <List items={[
          "Money out becomes an expense and money in becomes income.",
          "Pending payments are skipped until your bank posts them.",
          "Corrections from the bank update the amount and date. Your category and notes stay.",
        ]} />
      </Card>
      <Card title="Where things are kept">
        <p>The client ID and secret stay in this browser tab, so you enter them again after closing it. The bank connection is saved encrypted in your profile.</p>
      </Card>
    </div>
  ),

  "teller": (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold tracking-tight">Teller Bank Feed</h1>
      <Card title="What you need">
        <List items={[
          <>Your own <a href="https://dashboard.teller.io" target="_blank" rel="noopener noreferrer" className="text-fintech-accent underline">Teller</a> account and its application ID. Teller covers US banks.</>,
          "Sandbox is free and needs nothing else. Real banks also need the certificate and private key that Teller gives you.",
          <>The site owner must have set <Code>PLAID_ENCRYPTION_PEPPER</Code>.</>,
        ]} />
      </Card>
      <Card title="If a sync fails">
        <List items={[
          "Paste the certificate and key in full, including the BEGIN and END lines.",
          "If one account needs a new login, the others still sync. Disconnect and connect again to fix it.",
        ]} />
      </Card>
    </div>
  ),

  "dashboard": (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold tracking-tight">Dashboard</h1>
      <p className="text-sm text-fintech-muted">
        The home screen shows your financial KPIs at a glance.
      </p>

      <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-panel)] p-4">
        <h3 className="text-sm font-bold">What You See</h3>
        <ul className="mt-3 space-y-2 text-xs text-fintech-muted">
          <li className="flex items-start gap-2"><CheckCircle2 size={14} className="mt-0.5 shrink-0 text-fintech-accent" />Total income, total spent, balance, and tracked targets</li>
          <li className="flex items-start gap-2"><CheckCircle2 size={14} className="mt-0.5 shrink-0 text-fintech-accent" />Budget pace and target-performance indicators</li>
          <li className="flex items-start gap-2"><CheckCircle2 size={14} className="mt-0.5 shrink-0 text-fintech-accent" />Prior-period comparison context</li>
          <li className="flex items-start gap-2"><CheckCircle2 size={14} className="mt-0.5 shrink-0 text-fintech-accent" />Date range controls (this month, last month, 3/6/12 months, YTD, custom)</li>
        </ul>
      </div>

      <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-panel)] p-4">
        <h3 className="text-sm font-bold">Tips</h3>
        <ul className="mt-3 list-inside list-disc space-y-1 text-xs text-fintech-muted">
          <li>Use date range presets before reviewing charts</li>
          <li>Add entries daily for better trend accuracy</li>
          <li>Check the "Getting Started" checklist for onboarding steps</li>
        </ul>
      </div>
    </div>
  ),

  "transactions": (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold tracking-tight">Transactions & Income</h1>
      <p className="text-sm text-fintech-muted">
        A unified ledger for both expense and income records.
      </p>

      <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-panel)] p-4">
        <h3 className="text-sm font-bold">Features</h3>
        <ul className="mt-3 space-y-2 text-xs text-fintech-muted">
          <li className="flex items-start gap-2"><CheckCircle2 size={14} className="mt-0.5 shrink-0 text-fintech-accent" />Quick add/edit/delete entries</li>
          <li className="flex items-start gap-2"><CheckCircle2 size={14} className="mt-0.5 shrink-0 text-fintech-accent" />Search + advanced filters (type, category, amount, date)</li>
          <li className="flex items-start gap-2"><CheckCircle2 size={14} className="mt-0.5 shrink-0 text-fintech-accent" />Sort by date or amount</li>
          <li className="flex items-start gap-2"><CheckCircle2 size={14} className="mt-0.5 shrink-0 text-fintech-accent" />Multi-currency support with base currency conversion</li>
        </ul>
      </div>
    </div>
  ),

  "settings": (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold tracking-tight">Settings & Data Hub</h1>
      <p className="text-sm text-fintech-muted">
        Configure everything from currency to integrations to data management.
      </p>

      <div className="space-y-4">
        <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-panel)] p-4">
          <h3 className="text-sm font-bold">Data Hub</h3>
          <p className="mt-1 text-xs text-fintech-muted">
            Import/export CSV, Excel, and budget JSON backups. Manage individual data domains
            (expense categories, income categories, expenses, income).
          </p>
        </div>

        <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-panel)] p-4">
          <h3 className="text-sm font-bold">Currency</h3>
          <p className="mt-1 text-xs text-fintech-muted">
            Set your base currency and configure custom exchange rates for multi-currency tracking.
          </p>
        </div>

        <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-panel)] p-4">
          <h3 className="text-sm font-bold">Connections</h3>
          <p className="mt-1 text-xs text-fintech-muted">
            Connect Google Drive for <code className="bg-[var(--app-ghost)] px-1 rounded">budget.json</code> backup/restore.
            Connect Google Sheets to pull in rows with custom column mapping.
          </p>
        </div>

        <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-panel)] p-4">
          <h3 className="text-sm font-bold">Bank Feeds</h3>
          <p className="mt-1 text-xs text-fintech-muted">
            Configure Plaid or Teller credentials for automated bank transaction imports.
          </p>
        </div>

        <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-panel)] p-4">
          <h3 className="text-sm font-bold">AI</h3>
          <p className="mt-1 text-xs text-fintech-muted">
            Choose Gemini or DeepSeek provider, select model, and enter your API key.
            Falls back to server-side <code className="bg-[var(--app-ghost)] px-1 rounded">GEMINI_API_KEY</code> if no per-user config is saved.
          </p>
        </div>

        <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-panel)] p-4">
          <h3 className="text-sm font-bold">Maintenance</h3>
          <p className="mt-1 text-xs text-fintech-muted">
            Wipe specific data domains or perform controlled resets. Export full budget as JSON before destructive operations.
          </p>
        </div>
      </div>
    </div>
  ),

  "integrations-guide": (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold tracking-tight">Integrations</h1>
      <p className="text-sm text-fintech-muted">
        VibeBudget supports optional integrations configured in Settings.
      </p>

      <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-panel)] p-4">
        <h3 className="text-sm font-bold">Available Integrations</h3>
        <table className="mt-3 w-full text-left text-xs">
          <thead>
            <tr className="border-b border-[var(--app-border)]"><th className="pb-2 font-bold">Integration</th><th className="pb-2 font-bold">Purpose</th><th className="pb-2 font-bold">Config Location</th></tr>
          </thead>
          <tbody className="text-fintech-muted">
            <tr><td className="py-1.5 pr-4 font-medium text-[var(--app-text)]">Google Auth</td><td className="py-1.5 pr-4">Sign-in</td><td className="py-1.5">Supabase dashboard</td></tr>
            <tr><td className="py-1.5 pr-4 font-medium text-[var(--app-text)]">Google Drive</td><td className="py-1.5 pr-4">Backup & restore</td><td className="py-1.5">Settings → Connections</td></tr>
            <tr><td className="py-1.5 pr-4 font-medium text-[var(--app-text)]">Google Sheets</td><td className="py-1.5 pr-4">Import from a sheet</td><td className="py-1.5">Settings → Connections</td></tr>
            <tr><td className="py-1.5 pr-4 font-medium text-[var(--app-text)]">Gemini AI</td><td className="py-1.5 pr-4">Chat & document OCR</td><td className="py-1.5">Settings → AI</td></tr>
            <tr><td className="py-1.5 pr-4 font-medium text-[var(--app-text)]">DeepSeek AI</td><td className="py-1.5 pr-4">Chat & document OCR</td><td className="py-1.5">Settings → AI</td></tr>
            <tr><td className="py-1.5 pr-4 font-medium text-[var(--app-text)]">Plaid</td><td className="py-1.5 pr-4">Bank transaction import</td><td className="py-1.5">Settings → Bank Feeds</td></tr>
            <tr><td className="py-1.5 pr-4 font-medium text-[var(--app-text)]">Teller</td><td className="py-1.5 pr-4">Bank transaction import</td><td className="py-1.5">Settings → Bank Feeds</td></tr>
          </tbody>
        </table>
      </div>
    </div>
  ),

  "imports": (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold tracking-tight">Imports</h1>

      <div className="space-y-4">
        <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-panel)] p-4">
          <h3 className="text-sm font-bold">CSV Import</h3>
          <p className="mt-2 text-xs text-fintech-muted">
            Upload CSV files for expenses, income, and categories. Auto-detects comma vs tab delimiters.
            Supports date formats (MM-DD-YYYY, YYYY-MM-DD) and numeric amount parsing.
          </p>
          <p className="mt-2 text-xs text-fintech-muted">
            Templates available in Settings → Data for each data domain.
          </p>
        </div>

        <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-panel)] p-4">
          <h3 className="text-sm font-bold">Google Sheets Import</h3>
          <p className="mt-2 text-xs text-fintech-muted">
            Connect a Google Sheet and pull data into VibeBudget. Supports:
          </p>
          <ul className="mt-3 list-inside list-disc space-y-1 text-xs text-fintech-muted">
            <li>Custom column mapping</li>
            <li>Incremental and full-reconcile modes</li>
            <li>Auto-sync on a configurable interval</li>
            <li>Content-based deduplication</li>
          </ul>
        </div>

        <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-panel)] p-4">
          <h3 className="text-sm font-bold">Import Deduplication</h3>
          <p className="mt-2 text-xs text-fintech-muted">
            Imports check for duplicates by <code className="bg-[var(--app-ghost)] px-1 rounded">source_id</code> and field matching.
            Records you already have are skipped. Two identical rows inside one file are both imported, with a note in the preview.
          </p>
        </div>
      </div>
    </div>
  ),

  "troubleshooting": (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold tracking-tight">Troubleshooting</h1>
      <Card title="Using VibeBudget">
        <Rows rows={[
          ["Something looks out of date", "Reload the page. If that does not help, sign out and in again to reload everything."],
          ["Google Sheets says to reconnect", "Google access lasts about an hour. Reconnect in Settings → Connections; your mapping is kept."],
          ["AI limit reached", "Wait until tomorrow or add your own key in Settings → AI."],
          ["Bank sync asks for credentials", "Provider keys are not stored after you close the tab. Enter them again in Settings → Bank Feeds."],
        ]} />
      </Card>
      <Card title="Running your own copy">
        <Rows rows={[
          ["Sign-in returns to the wrong site", "Set the Site URL and redirect URLs in Supabase → Authentication → URL Configuration."],
          ["permission denied for table", "Run every file in supabase/migrations, in order."],
          ["Nothing loads after a quiet week", "The free Supabase project was paused. Restore it in the dashboard, then check that CRON_SECRET is set in Vercel."],
          ["AI is not configured", "Set GEMINI_API_KEY in Vercel, or add a key in Settings → AI."],
          ["Bank connections cannot be opened", "PLAID_ENCRYPTION_PEPPER is missing or has changed. Connect the bank again."],
        ]} />
      </Card>
    </div>
  ),
};

function useActiveSection(sectionIds: string[]): [string, (id: string) => void] {
  const [active, setActive] = useState(sectionIds[0]);
  const sectionRefs = useRef<Map<string, HTMLElement>>(new Map());

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setActive(entry.target.id.replace("section-", ""));
          }
        }
      },
      { rootMargin: "-80px 0px -60% 0px" },
    );

    for (const ref of sectionRefs.current.values()) {
      observer.observe(ref);
    }

    return () => observer.disconnect();
  }, [sectionIds]);

  const scrollTo = (id: string) => {
    setActive(id);
    const el = document.getElementById(`section-${id}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  return [active, scrollTo];
}

export const Docs: React.FC<DocsProps> = ({ theme, onToggleTheme, onBack }) => {
  const [activeSection, setActiveSection] = useState("overview");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const isLight = theme === "light";

  const [observedActive, scrollToSection] = useActiveSection(
    Object.keys(CONTENTS),
  );

  const handleSectionClick = (id: string) => {
    setActiveSection(id);
    scrollToSection(id);
    setMobileMenuOpen(false);
  };

  const toggleSection = (label: string) => {
    const section = SECTIONS.find((s) => s.label === label);
    if (!section) return;
    if (section.children) {
      handleSectionClick(section.children[0].id);
    } else {
      handleSectionClick(section.id);
    }
  };

  const sidebarContent = (
    <div className="flex flex-col gap-1">
      <div className="mb-3 px-4">
        <h2 className="text-xs font-bold uppercase tracking-wider text-fintech-muted/60">
          Documentation
        </h2>
      </div>
      {SECTIONS.map((section) => (
        <div key={section.id}>
          <button
            onClick={() => handleSectionClick(section.id)}
            className={`flex w-full items-center gap-2 rounded-lg px-4 py-2 text-left text-xs font-medium transition-colors ${
              activeSection === section.id || section.children?.some((c) => c.id === activeSection)
                ? "bg-fintech-accent/10 text-fintech-accent"
                : "text-fintech-muted hover:bg-[var(--app-ghost)] hover:text-[var(--app-text)]"
            }`}
          >
            <section.icon size={15} />
            <span>{section.label}</span>
          </button>
          {section.children && (
            <div className="ml-3 mt-0.5 flex flex-col border-l border-[var(--app-border)] pl-3">
              {section.children.map((child) => (
                <button
                  key={child.id}
                  onClick={() => handleSectionClick(child.id)}
                  className={`rounded-md px-3 py-1.5 text-left text-xs transition-colors ${
                    activeSection === child.id
                      ? "text-fintech-accent font-semibold"
                      : "text-fintech-muted hover:text-[var(--app-text)]"
                  }`}
                >
                  {child.label}
                </button>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );

  return (
    <div className="min-h-screen bg-[var(--app-shell)] text-[var(--app-text)]">
      <header
        className="sticky top-0 z-50 flex h-14 items-center justify-between border-b bg-[var(--app-shell)]/80 px-4 backdrop-blur-xl sm:px-6"
        style={{ borderColor: "var(--app-border)" }}
      >
        <div className="flex items-center gap-3">
          <button
            onClick={onBack}
            className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold text-fintech-muted transition-colors hover:bg-[var(--app-ghost)] hover:text-[var(--app-text)]"
          >
            <ArrowLeft size={15} />
            <span className="hidden sm:inline">Back to app</span>
          </button>
          <div className="h-5 w-px bg-[var(--app-divider)]" />
          <span className="text-sm font-bold tracking-tight">Docs</span>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setMobileMenuOpen(true)}
            className="rounded-lg p-2 text-fintech-muted transition-colors hover:bg-[var(--app-ghost)] lg:hidden"
            aria-label="Open docs navigation"
          >
            <Menu size={18} />
          </button>
          <button
            onClick={onToggleTheme}
            className="inline-flex items-center gap-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-panel)] px-3 py-1.5 text-xs font-semibold text-fintech-muted transition-colors hover:text-fintech-accent"
            aria-label={`Switch to ${isLight ? "dark" : "light"} mode`}
          >
            {isLight ? <Moon size={14} /> : <SunMedium size={14} />}
            <span className="hidden sm:inline">{isLight ? "Dark" : "Light"}</span>
          </button>
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-7xl">
        <aside className="hidden h-[calc(100vh-3.5rem)] w-64 shrink-0 overflow-y-auto border-r py-6 lg:block"
          style={{ borderColor: "var(--app-border)" }}
        >
          {sidebarContent}
        </aside>

        <main className="min-h-[calc(100vh-3.5rem)] flex-1 overflow-y-auto">
          <div className="mx-auto max-w-4xl px-4 py-8 sm:px-8">
            <AnimatePresence mode="wait">
              <motion.div
                key={activeSection}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.2 }}
                id={`section-${activeSection}`}
              >
                {CONTENTS[activeSection] || (
                  <p className="text-sm text-fintech-muted">Section not found.</p>
                )}
              </motion.div>
            </AnimatePresence>
          </div>
        </main>
      </div>

      <AnimatePresence>
        {mobileMenuOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileMenuOpen(false)}
              className="fixed inset-0 z-[100] bg-black/40 lg:hidden"
            />
            <motion.aside
              initial={{ x: "-100%" }}
              animate={{ x: 0 }}
              exit={{ x: "-100%" }}
              transition={{ type: "spring", damping: 25, stiffness: 300 }}
              className="fixed inset-y-0 left-0 z-[101] w-72 overflow-y-auto border-r bg-[var(--app-shell)] py-6 lg:hidden"
              style={{ borderColor: "var(--app-border)" }}
            >
              <div className="mb-4 flex items-center justify-between px-4">
                <h2 className="text-sm font-bold">Documentation</h2>
                <button
                  onClick={() => setMobileMenuOpen(false)}
                  className="rounded-lg p-1.5 text-fintech-muted hover:bg-[var(--app-ghost)]"
                  aria-label="Close docs navigation"
                >
                  <X size={18} />
                </button>
              </div>
              {sidebarContent}
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </div>
  );
};
