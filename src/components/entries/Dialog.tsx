import React, { useId, useLayoutEffect, useRef } from "react";
import { X } from "lucide-react";

export const field = "min-h-12 w-full rounded-xl border border-[var(--app-field-border)] bg-[var(--app-input)] px-3.5 text-base text-[var(--app-text)] [&[type=date]]:normal-nums";
export const primaryButton = "min-h-12 rounded-xl bg-fintech-accent px-5 text-base font-semibold text-[var(--app-panel)] disabled:opacity-60";
export const quietButton = "min-h-12 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-panel)] px-4 text-[15px] font-semibold disabled:opacity-60";
export const dangerButton = "min-h-12 rounded-xl border border-fintech-danger/40 bg-[var(--app-panel)] px-4 text-[15px] font-semibold text-fintech-danger disabled:opacity-60";

interface DialogProps { title: string; onClose: () => void; children: React.ReactNode; size?: "small" | "large" }

/**
 * A window on top of the page. The browser keeps the keyboard and screen readers inside it, closes it
 * on Escape and gives the focus back. It opens inside the tap that asked for it, so an element with
 * `data-autofocus` gets the on-screen keyboard, and it stays above that keyboard.
 */
export const Dialog: React.FC<DialogProps> = ({ title, onClose, children, size = "small" }) => {
  const ref = useRef<HTMLDialogElement>(null); const titleId = useId();

  useLayoutEffect(() => {
    const dialog = ref.current!; const opener = document.activeElement as HTMLElement | null;
    if (dialog.showModal) dialog.showModal(); else dialog.setAttribute("open", "");
    dialog.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    const screen = window.visualViewport;
    const fit = () => {
      if (!screen) return;
      dialog.style.maxHeight = `${Math.round(screen.height) - 24}px`;
      // Phones: at the top of what the keyboard leaves free.
      dialog.style.marginTop = window.innerWidth < 640 ? `${Math.round(screen.offsetTop) + 12}px` : "";
    };
    fit(); screen?.addEventListener("resize", fit); screen?.addEventListener("scroll", fit);
    return () => {
      screen?.removeEventListener("resize", fit); screen?.removeEventListener("scroll", fit);
      dialog.close?.();
      opener?.focus?.({ preventScroll: true });
    };
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      data-keep-open
      onCancel={(event) => { if (event.target === ref.current) { event.preventDefault(); onClose(); } }}
      onPointerDown={(event) => { if (event.target === ref.current) onClose(); }}
      className={`m-auto max-h-[calc(100dvh-24px)] w-[calc(100vw-24px)] flex-col overflow-hidden rounded-2xl border border-[var(--app-border)] bg-[var(--app-panel)] p-0 text-[var(--app-text)] shadow-2xl backdrop:bg-[var(--app-overlay)] open:flex ${size === "large" ? "max-w-4xl" : "max-w-[460px]"}`}
    >
      <div className="flex shrink-0 items-center justify-between gap-3 pl-5 pr-2 pt-2">
        <h2 id={titleId} className="min-w-0 text-xl font-semibold">{title}</h2>
        <button type="button" onClick={onClose} aria-label="Close" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-fintech-muted hover:bg-[var(--app-ghost)]"><X size={20} /></button>
      </div>
      {children}
    </dialog>
  );
};
