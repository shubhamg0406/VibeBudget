import React, { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";

export interface Status { id: number; text: string; tone?: "problem"; action?: { label: string; run: () => void } }

const VISIBLE_FOR = 15_000;

/** One line about what just happened, with a way back. It waits while someone points at it or has the focus in it. */
export const StatusBar: React.FC<{ status: Status | null; onClose: () => void }> = ({ status, onClose }) => {
  const [isHeld, setIsHeld] = useState(false); const close = useRef(onClose); close.current = onClose;
  useEffect(() => { setIsHeld(false); }, [status?.id]);
  useEffect(() => {
    if (!status || isHeld || status.tone === "problem") return;
    const timer = window.setTimeout(() => close.current(), VISIBLE_FOR);
    return () => window.clearTimeout(timer);
  }, [status?.id, isHeld]);

  return (
    // Always on the page, so that screen readers notice the new text.
    <div role="status" className="pointer-events-none fixed inset-x-3 bottom-[calc(var(--mobile-nav-offset)+8px)] z-[85] flex justify-center lg:bottom-6 lg:left-60">
      {status && (
        <div onPointerEnter={() => setIsHeld(true)} onPointerLeave={() => setIsHeld(false)} onFocus={() => setIsHeld(true)} onBlur={() => setIsHeld(false)}
          className="pointer-events-auto flex min-h-13 w-full max-w-md items-center gap-1 rounded-xl bg-[var(--app-text)] py-1 pl-4 pr-1 text-[15px] text-white shadow-xl">
          <span className="min-w-0 flex-1 break-words py-1.5">{status.text}</span>
          {status.action && <button type="button" onClick={status.action.run} className="min-h-11 shrink-0 rounded-lg px-3 font-bold underline underline-offset-4">{status.action.label}</button>}
          <button type="button" onClick={onClose} aria-label="Dismiss" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg"><X size={18} /></button>
        </div>
      )}
    </div>
  );
};

export const useStatus = () => {
  const [status, setStatus] = useState<Status | null>(null); const count = useRef(0);
  return { status, say: (next: Omit<Status, "id">) => setStatus({ ...next, id: ++count.current }), clear: () => setStatus(null) };
};
