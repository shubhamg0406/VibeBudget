import React, { useEffect, useId, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

export const primaryButton = "inline-flex items-center justify-center gap-2 rounded-xl bg-fintech-accent px-4 py-3 text-sm font-semibold text-white hover:bg-fintech-accent/90 disabled:opacity-50";
export const secondaryButton = "inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-panel)] px-4 py-3 text-sm font-semibold text-[var(--app-text)] hover:bg-[var(--app-ghost)] disabled:opacity-50";
export const dangerButton = "inline-flex items-center justify-center gap-2 rounded-xl bg-fintech-danger px-4 py-3 text-sm font-semibold text-white hover:bg-fintech-danger/90 disabled:opacity-50";
export const card = "rounded-2xl bg-[var(--app-panel)] shadow-[var(--app-card-shadow)]";

export const Screen: React.FC<{ title: string; intro?: React.ReactNode; onBack: () => void; backLabel?: string; wide?: boolean; children: React.ReactNode }> = ({ title, intro, onBack, backLabel = "Settings", wide, children }) => (
  <section className={`w-full space-y-4 pb-10 ${wide ? "" : "max-w-3xl"}`}>
    <button onClick={onBack} className="-ml-2 inline-flex items-center gap-1 rounded-lg px-2 text-sm font-semibold text-fintech-accent">
      <ChevronLeft size={18} /> {backLabel}
    </button>
    <header className="space-y-1">
      <h2 className="text-2xl font-semibold">{title}</h2>
      {intro && <p className="text-sm leading-relaxed text-fintech-muted">{intro}</p>}
    </header>
    {children}
  </section>
);

export const Group: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="space-y-2">
    <h3 className="px-1 font-sans text-sm font-semibold text-fintech-muted">{title}</h3>
    <div className={`${card} divide-y divide-[var(--app-border)] overflow-hidden`}>{children}</div>
  </section>
);

export const Row: React.FC<{ icon: React.ReactNode; label: string; state?: React.ReactNode; onClick: () => void; tone?: "danger" }> = ({ icon, label, state, onClick, tone }) => (
  <button onClick={onClick} className="flex min-h-[60px] w-full items-center gap-3 px-4 py-3 text-left hover:bg-[var(--app-ghost)]">
    <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${tone === "danger" ? "bg-[var(--app-danger-soft)] text-fintech-danger" : "bg-[var(--app-accent-soft)] text-fintech-accent"}`}>{icon}</span>
    <span className="min-w-0 flex-1">
      <span className={`block text-[15px] font-semibold ${tone === "danger" ? "text-fintech-danger" : ""}`}>{label}</span>
      {state && <span className="block truncate text-[13px] text-fintech-muted">{state}</span>}
    </span>
    <ChevronRight size={18} className="shrink-0 text-fintech-muted" />
  </button>
);

export const Switch: React.FC<{ label: string; checked: boolean; disabled?: boolean; onChange: (checked: boolean) => void }> = ({ label, checked, disabled, onChange }) => (
  <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)}
    className="flex w-12 shrink-0 items-center disabled:opacity-50">
    <span className={`flex h-7 w-12 items-center rounded-full p-1 transition-colors ${checked ? "justify-end bg-fintech-accent" : "justify-start bg-[var(--app-field-border)]"}`}>
      <span className="h-5 w-5 rounded-full bg-white shadow" />
    </span>
  </button>
);

export const Notice: React.FC<{ tone?: "info" | "success" | "warning" | "danger"; children: React.ReactNode }> = ({ tone = "info", children }) => {
  const tones = {
    info: "bg-[var(--app-info-soft)] text-[var(--app-text)]", success: "bg-[var(--app-success-soft)] text-[var(--app-text)]",
    warning: "bg-[var(--app-warning-soft)] text-[var(--app-text)]", danger: "bg-[var(--app-danger-soft)] text-fintech-danger",
  };
  return <div role={tone === "danger" ? "alert" : "status"} className={`rounded-xl px-4 py-3 text-sm leading-relaxed ${tones[tone]}`}>{children}</div>;
};

/** Says what will happen before doing it. With `typeToConfirm`, that word has to be typed first. */
export const ConfirmDialog: React.FC<{
  title: string; children: React.ReactNode; confirmLabel: string; busyLabel?: string; typeToConfirm?: string; danger?: boolean;
  onConfirm: () => Promise<void> | void; onCancel: () => void;
}> = ({ title, children, confirmLabel, busyLabel = "Working…", typeToConfirm, danger = true, onConfirm, onCancel }) => {
  const titleId = useId();
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape" && !busy) onCancel(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onCancel]);

  const confirm = async () => {
    setBusy(true); setError("");
    try { await onConfirm(); } catch (caught) { setError(caught instanceof Error ? caught.message : "That did not work. Please try again."); setBusy(false); }
  };

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-[var(--app-overlay)] p-5">
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} className={`${card} max-h-full w-full max-w-md space-y-4 overflow-y-auto p-5 shadow-2xl`}>
        <h3 id={titleId} className="text-xl font-semibold">{title}</h3>
        <div className="space-y-3 text-sm leading-relaxed text-[var(--app-text-soft)]">{children}</div>
        {typeToConfirm && (
          <label className="block space-y-1 text-sm">
            <span>Type <strong>{typeToConfirm}</strong> to confirm</span>
            <input autoFocus value={typed} onChange={(event) => setTyped(event.target.value)} className="w-full text-base" />
          </label>
        )}
        {error && <Notice tone="danger">{error}</Notice>}
        <div className="flex flex-col gap-2 sm:flex-row-reverse">
          <button onClick={() => void confirm()} disabled={busy || Boolean(typeToConfirm && typed.trim() !== typeToConfirm)} className={`${danger ? dangerButton : primaryButton} sm:flex-1`}>{busy ? busyLabel : confirmLabel}</button>
          <button onClick={onCancel} disabled={busy} className={`${secondaryButton} sm:flex-1`}>Cancel</button>
        </div>
      </div>
    </div>
  );
};
