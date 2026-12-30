import React, { useCallback, useEffect, useState } from "react";
import { usePlaidLink } from "react-plaid-link";
import { Plus, RefreshCw, Upload, X } from "lucide-react";
import { useFirebase } from "../../contexts/FirebaseContext";
import { apiJson } from "../../lib/api";
import type { ImportCommitSummary, PlaidEnv, TellerCredentials, TellerEnv } from "../../types";
import { openTellerConnect } from "../../utils/tellerConnect";
import { timeAgo } from "./timeAgo";
import { card, ConfirmDialog, Notice, primaryButton, Screen, secondaryButton } from "./ui";

type Message = { tone: "success" | "info" | "danger"; text: string } | null;
interface Match { from: string; to: string }
interface Connection { institution: string; connectedAt: string; lastSyncAt?: string | null; accounts: string[] }

const EMPTY_TELLER: TellerCredentials = { applicationId: "", certificate: "", privateKey: "", environment: "sandbox" };
const EMPTY_PLAID = { clientId: "", secret: "", environment: "sandbox" as PlaidEnv };
const errorText = (error: unknown, fallback: string) => (error instanceof Error ? error.message : fallback);

const Matches: React.FC<{ provider: string; matches: Match[]; categories: string[]; onChange: (matches: Match[]) => void }> = ({ provider, matches, categories, onChange }) => (
  <details className="border-t border-[var(--app-border)]">
    <summary className="flex min-h-[52px] cursor-pointer items-center text-sm font-semibold">Category matching{matches.length ? ` (${matches.length})` : ""}</summary>
    <div className="space-y-3 pb-4">
      <p className="text-[13px] text-fintech-muted">Categories are matched for you. Add a rule when one lands in the wrong place.</p>
      {matches.map((match, index) => {
        const set = (patch: Partial<Match>) => onChange(matches.map((item, place) => (place === index ? { ...item, ...patch } : item)));
        return (
          <div key={index} className="flex items-end gap-2">
            <label className="min-w-0 flex-1 text-[13px]">Bank says<input value={match.from} onChange={(event) => set({ from: event.target.value })} className="mt-1 w-full" /></label>
            <label className="min-w-0 flex-1 text-[13px]">Use category
              <select value={match.to} onChange={(event) => set({ to: event.target.value })} className="mt-1 w-full">
                <option value="">Choose</option>{match.to && !categories.includes(match.to) && <option>{match.to}</option>}{categories.map((name) => <option key={name}>{name}</option>)}
              </select>
            </label>
            <button aria-label={`Remove rule ${index + 1} for ${provider}`} onClick={() => onChange(matches.filter((_, place) => place !== index))} className="flex h-11 w-11 shrink-0 items-center justify-center text-fintech-danger"><X size={18} /></button>
          </div>
        );
      })}
      <button onClick={() => onChange([...matches, { from: "", to: "" }])} className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-fintech-accent"><Plus size={16} /> Add a rule</button>
    </div>
  </details>
);

const Provider: React.FC<{
  name: string; intro: string; connection: Connection | null; hasKeys: boolean; syncing: boolean; connecting?: boolean; problem?: string | null; message: Message; keys: React.ReactNode; children: React.ReactNode;
  onConnect: () => void; onSync: () => void; onDisconnect: () => void;
}> = ({ name, intro, connection, hasKeys, syncing, connecting, problem, message, keys, children, onConnect, onSync, onDisconnect }) => (
  <section className={`${card} px-4 pt-4`}>
    <div className="space-y-3 pb-4">
      <div><h3 className="text-base font-bold">{connection ? connection.institution : name}</h3>
        <p className="text-[13px] text-fintech-muted">{connection ? `Connected with ${name} ${timeAgo(connection.connectedAt)}. ${connection.lastSyncAt ? `Last sync ${timeAgo(connection.lastSyncAt)}.` : "Not synced yet."}` : intro}</p></div>
      {connection && connection.accounts.length > 0 && <ul className="text-[13px] text-fintech-muted">{connection.accounts.map((account) => <li key={account}>{account}</li>)}</ul>}
      {!hasKeys && <Notice>{connection ? "Enter your bank keys again to sync. The app forgets them when you close it." : "This needs your own bank keys. Add them below, then connect."}</Notice>}
      {(message || problem) && <Notice tone={message?.tone || "danger"}>{message?.text || problem}</Notice>}
      {connection ? <>
        <button onClick={onSync} disabled={syncing || !hasKeys} className={`${primaryButton} w-full`}><RefreshCw size={17} className={syncing ? "animate-spin" : ""} /> {syncing ? "Syncing…" : "Sync now"}</button>
        <div className="grid grid-cols-2 gap-2">
          <button onClick={onConnect} disabled={syncing || connecting || !hasKeys} className={secondaryButton}>Change bank</button>
          <button onClick={onDisconnect} disabled={syncing} className={`${secondaryButton} text-fintech-danger`}>Disconnect</button>
        </div>
      </> : <button onClick={onConnect} disabled={connecting || !hasKeys} className={`${primaryButton} w-full`}>{connecting ? "Opening…" : "Connect a bank"}</button>}
    </div>
    <details className="border-t border-[var(--app-border)]">
      <summary className="flex min-h-[52px] cursor-pointer items-center text-sm font-semibold">Your own bank keys</summary>
      <div className="space-y-3 pb-4">{keys}<p className="text-[13px] text-fintech-muted">The app keeps these only until you close it. They are never saved to your account or to a backup.</p></div>
    </details>
    {children}
  </section>
);

const KeyFile: React.FC<{ label: string; value: string; accept: string; onChange: (value: string) => void }> = ({ label, value, accept, onChange }) => (
  <div className="text-[13px]"><label className="block">{label}<textarea value={value} rows={2} onChange={(event) => onChange(event.target.value)} className="mt-1 w-full font-mono text-xs" /></label>
    <label className="mt-1 inline-flex min-h-11 cursor-pointer items-center gap-1 font-semibold text-fintech-accent"><Upload size={15} /> {value ? "Loaded. Choose another file" : "Choose the file"}
      <input type="file" accept={accept} className="sr-only" aria-label={`${label} file`} onChange={(event) => { void event.target.files?.[0]?.text().then((text) => onChange(text.trim())); event.target.value = ""; }} /></label></div>
);

export const BankScreen: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const app = useFirebase();
  const { plaidCredentials, setPlaidCredentials, plaidConnection, plaidSyncing, plaidError, plaidCategoryMappings, setPlaidCategoryMappings, connectPlaid, disconnectPlaid, syncPlaidTransactions } = app;
  const { tellerCredentials, setTellerCredentials, tellerConnection, tellerSyncing, tellerError, tellerCategoryMappings, setTellerCategoryMappings, connectTeller, disconnectTeller, syncTellerTransactions } = app;
  const [plaidMessage, setPlaidMessage] = useState<Message>(null);
  const [tellerMessage, setTellerMessage] = useState<Message>(null);
  const [linkToken, setLinkToken] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  const [leaving, setLeaving] = useState<"plaid" | "teller" | null>(null);
  const categories = [...new Set([...app.expenseCategories, ...app.incomeCategories].map((category) => category.name))].sort((a, b) => a.localeCompare(b));

  const { open: openPlaid, ready } = usePlaidLink({
    token: linkToken,
    onSuccess: (publicToken, metadata) => {
      setLinkToken(null);
      void connectPlaid(publicToken).then(() => setPlaidMessage({ tone: "success", text: `Connected to ${metadata.institution?.name || "your bank"}.` }), (error) => setPlaidMessage({ tone: "danger", text: errorText(error, "The bank could not be connected.") }));
    },
    onExit: (error) => { setLinkToken(null); if (error) setPlaidMessage({ tone: "danger", text: error.display_message || error.error_message || "The bank window closed with an error." }); },
  });
  useEffect(() => { if (linkToken && ready) openPlaid(); }, [linkToken, ready, openPlaid]);

  const startPlaid = useCallback(async () => {
    setOpening(true); setPlaidMessage(null);
    try { setLinkToken((await apiJson<{ link_token: string }>("/api/plaid/create_link_token", { body: plaidCredentials })).link_token); }
    catch (error) { setPlaidMessage({ tone: "danger", text: errorText(error, "The bank window did not open.") }); }
    finally { setOpening(false); }
  }, [plaidCredentials]);

  const startTeller = async () => {
    setTellerMessage(null);
    const fail = (text: string) => setTellerMessage({ tone: "danger", text });
    try {
      await openTellerConnect(tellerCredentials!, {
        onSuccess: (enrollment) => { void connectTeller(enrollment).then(() => setTellerMessage({ tone: "success", text: `Connected to ${enrollment.enrollment.institution.name}.` }), (error) => fail(errorText(error, "The bank could not be connected."))); },
        onExit: () => undefined, onFailure: fail,
      });
    } catch (error) { fail(errorText(error, "The bank window did not open.")); }
  };

  const sync = async (run: () => Promise<ImportCommitSummary>, show: (message: Message) => void) => {
    show(null);
    try { const result = await run(); show({ tone: "success", text: result.imported ? `${result.imported} new entr${result.imported === 1 ? "y" : "ies"} added.` : "Nothing new." }); }
    catch (error) { show({ tone: "danger", text: errorText(error, "The sync did not work.") }); }
  };
  const teller = (patch: Partial<TellerCredentials>) => setTellerCredentials({ ...EMPTY_TELLER, ...tellerCredentials, ...patch });
  const plaid = (patch: Partial<typeof EMPTY_PLAID>) => setPlaidCredentials({ ...EMPTY_PLAID, ...plaidCredentials, ...patch });

  return (
    <Screen title="Bank" intro="Bring in entries from your bank. This is optional and needs a developer account with Plaid or Teller." onBack={onBack}>
      <Provider name="Plaid" intro="Most banks in Canada, the US and Europe." hasKeys={Boolean(plaidCredentials?.clientId && plaidCredentials.secret)} syncing={plaidSyncing} connecting={opening} problem={plaidError} message={plaidMessage}
        connection={plaidConnection && { institution: plaidConnection.institutionName || "Your bank", connectedAt: plaidConnection.connectedAt, lastSyncAt: plaidConnection.lastSyncAt, accounts: plaidConnection.accounts.map((account) => `${account.name}${account.mask ? ` •••• ${account.mask}` : ""}`) }}
        onConnect={() => void startPlaid()} onSync={() => void sync(syncPlaidTransactions, setPlaidMessage)} onDisconnect={() => setLeaving("plaid")}
        keys={<>
          <p className="text-[13px]">Get them from the <a href="https://dashboard.plaid.com" target="_blank" rel="noreferrer" className="underline">Plaid dashboard</a>.</p>
          <label className="block text-[13px]">Client ID<input autoComplete="off" value={plaidCredentials?.clientId || ""} onChange={(event) => plaid({ clientId: event.target.value })} className="mt-1 w-full" /></label>
          <label className="block text-[13px]">Secret<input type="password" autoComplete="off" value={plaidCredentials?.secret || ""} onChange={(event) => plaid({ secret: event.target.value })} className="mt-1 w-full" /></label>
          <label className="block text-[13px]">Mode<select value={plaidCredentials?.environment || "sandbox"} onChange={(event) => plaid({ environment: event.target.value as PlaidEnv })} className="mt-1 w-full"><option value="sandbox">Test with sample data</option><option value="production">Real accounts</option></select></label>
          {plaidCredentials && <button onClick={() => setPlaidCredentials(null)} className="min-h-11 text-sm font-semibold text-fintech-danger">Forget these keys</button>}
        </>}>
        <Matches provider="Plaid" categories={categories} matches={plaidCategoryMappings.map((item) => ({ from: item.plaidCategory, to: item.vibeBudgetCategory }))} onChange={(next) => setPlaidCategoryMappings(next.map((item) => ({ plaidCategory: item.from, vibeBudgetCategory: item.to })))} />
      </Provider>

      <Provider name="Teller" intro="US banks." hasKeys={Boolean(tellerCredentials?.applicationId)} syncing={tellerSyncing} problem={tellerError} message={tellerMessage}
        connection={tellerConnection && { institution: tellerConnection.institutionName || "Your bank", connectedAt: tellerConnection.connectedAt, lastSyncAt: tellerConnection.lastSyncAt, accounts: [`${tellerConnection.accounts.length} account${tellerConnection.accounts.length === 1 ? "" : "s"}`] }}
        onConnect={() => void startTeller()} onSync={() => void sync(syncTellerTransactions, setTellerMessage)} onDisconnect={() => setLeaving("teller")}
        keys={<>
          <p className="text-[13px]">Get them from the <a href="https://dashboard.teller.io" target="_blank" rel="noreferrer" className="underline">Teller dashboard</a>.</p>
          <label className="block text-[13px]">Application ID<input type="password" autoComplete="off" value={tellerCredentials?.applicationId || ""} onChange={(event) => teller({ applicationId: event.target.value })} className="mt-1 w-full" /></label>
          <KeyFile label="Client certificate" accept=".pem,.crt,.cert,.cer,.txt" value={tellerCredentials?.certificate || ""} onChange={(certificate) => teller({ certificate })} />
          <KeyFile label="Private key" accept=".pem,.key,.txt" value={tellerCredentials?.privateKey || ""} onChange={(privateKey) => teller({ privateKey })} />
          <label className="block text-[13px]">Mode<select value={tellerCredentials?.environment || "sandbox"} onChange={(event) => teller({ environment: event.target.value as TellerEnv })} className="mt-1 w-full"><option value="sandbox">Test with sample data</option><option value="development">Development</option><option value="production">Real accounts</option></select></label>
          {tellerCredentials && <button onClick={() => setTellerCredentials(null)} className="min-h-11 text-sm font-semibold text-fintech-danger">Forget these keys</button>}
        </>}>
        <Matches provider="Teller" categories={categories} matches={tellerCategoryMappings.map((item) => ({ from: item.tellerCategory, to: item.vibeBudgetCategory }))} onChange={(next) => setTellerCategoryMappings(next.map((item) => ({ tellerCategory: item.from, vibeBudgetCategory: item.to })))} />
      </Provider>

      {leaving && (
        <ConfirmDialog title="Disconnect this bank?" confirmLabel="Disconnect" onCancel={() => setLeaving(null)} onConfirm={async () => {
          const show = leaving === "plaid" ? setPlaidMessage : setTellerMessage;
          await (leaving === "plaid" ? disconnectPlaid() : disconnectTeller()); setLeaving(null); show({ tone: "success", text: "The bank is disconnected." });
        }}><p>New entries stop coming in. Entries that are already in the app stay.</p></ConfirmDialog>
      )}
    </Screen>
  );
};
