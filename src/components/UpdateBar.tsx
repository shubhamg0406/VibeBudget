import React from "react";
import { X } from "lucide-react";

/** Shown while something is open, instead of reloading by itself. It comes back the next time the app is opened or left. */
export const UpdateBar: React.FC<{ onReload: () => void; onLater: () => void }> = ({ onReload, onLater }) => (
  <div role="status" className="fixed inset-x-3 top-[max(0.75rem,env(safe-area-inset-top))] z-[150] mx-auto flex max-w-sm items-center rounded-xl bg-[var(--app-text)] py-1 pl-4 pr-1 text-sm font-medium text-white shadow-xl">
    <span className="flex-1">New version ready</span>
    <button onClick={onReload} className="min-h-11 rounded-lg px-3 font-bold text-white underline underline-offset-4">Reload</button>
    <button onClick={onLater} aria-label="Not now" className="flex h-11 w-11 items-center justify-center rounded-lg text-white"><X size={18} /></button>
  </div>
);
