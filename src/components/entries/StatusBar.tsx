import React, { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { X } from "lucide-react";
import { useFirebase } from "../../contexts/FirebaseContext";

export interface Status { id: number; at: number; text: string; tone?: "problem"; action?: { label: string; run: () => void } }

/** Long enough to read it and to get there with the keyboard. */
const VISIBLE_FOR = 30_000;
/** After this, a way back that was left on another page is not offered again. */
const KEPT_FOR = 5 * 60_000;

// Outside the page, so that Undo is still there after going to another page and back.
let current: Status | null = null; let count = 0; const listeners = new Set<() => void>();
const set = (next: Status | null) => { current = next; listeners.forEach((listener) => listener()); };
export const say = (next: Omit<Status, "id" | "at">) => set({ ...next, id: ++count, at: Date.now() });
export const clearStatus = () => set(null);
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

const isTyping = (element: Element | null) => Boolean(element?.closest("input:not([type=checkbox]), textarea, select, [contenteditable]"));

/** One line about what just happened, with a way back. It waits while someone points at it or has the focus in it. Ctrl or Cmd + Z also takes the way back. */
export const StatusBar: React.FC = () => {
  const status = useSyncExternalStore(subscribe, () => current); const { user } = useFirebase();
  const [isPointed, setIsPointed] = useState(false); const [isFocused, setIsFocused] = useState(false); const action = useRef<HTMLButtonElement>(null);
  const isHeld = isPointed || isFocused;

  useEffect(() => { if (current && Date.now() - current.at > KEPT_FOR) clearStatus(); }, []);
  // Another account must never get the way back of this one.
  const owner = useRef(user?.uid);
  useEffect(() => { if (owner.current !== user?.uid) { owner.current = user?.uid; clearStatus(); } }, [user?.uid]);
  useEffect(() => { setIsPointed(false); setIsFocused(false); }, [status?.id]);
  useEffect(() => {
    if (!status || isHeld || status.tone === "problem") return;
    const timer = window.setTimeout(clearStatus, VISIBLE_FOR);
    return () => window.clearTimeout(timer);
  }, [status?.id, isHeld]);
  useEffect(() => {
    if (!status?.action) return;
    // The deleted row had the focus. Undo is the place to go on from, not the top of the page.
    const timer = window.setTimeout(() => { if (!document.activeElement || document.activeElement === document.body) action.current?.focus({ preventScroll: true }); }, 60);
    const { action: { label, run } } = status;
    const onKeyDown = (event: KeyboardEvent) => {
      if (label !== "Undo" || event.key.toLowerCase() !== "z" || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey || isTyping(document.activeElement) || document.querySelector("dialog[open]")) return;
      event.preventDefault(); run();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => { window.clearTimeout(timer); window.removeEventListener("keydown", onKeyDown); };
  }, [status?.id]);

  return (
    // Always on the page, so that screen readers notice the new text.
    <div role="status" className="pointer-events-none fixed inset-x-3 bottom-[calc(var(--mobile-nav-offset)+8px)] z-[85] flex justify-center lg:bottom-6 lg:left-[212px]">
      {status && (
        <div onPointerEnter={(event) => { if (event.pointerType === "mouse") setIsPointed(true); }} onPointerLeave={() => setIsPointed(false)} onKeyUp={() => setIsFocused(true)} onBlur={() => setIsFocused(false)}
          className="pointer-events-auto flex min-h-13 w-full max-w-md items-center gap-1 rounded-xl bg-[var(--app-text)] py-1 pl-4 pr-1 text-[15px] text-[var(--app-panel)] shadow-xl">
          <span className="min-w-0 flex-1 break-words py-1.5">{status.text}</span>
          {status.action && <button ref={action} type="button" onClick={status.action.run} className="min-h-11 shrink-0 rounded-lg px-3 font-bold underline underline-offset-4">{status.action.label}</button>}
          <button type="button" onClick={clearStatus} aria-label="Dismiss" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg"><X size={18} /></button>
        </div>
      )}
    </div>
  );
};
