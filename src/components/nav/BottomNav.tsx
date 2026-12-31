import React from "react";
import { Plus } from "lucide-react";
import { useNavigate } from "react-router-dom";
import type { View } from "../../types";
import { NAV_ITEMS } from "./items";

/** The menu on phones, with Add in the middle. */
export const BottomNav: React.FC<{ currentView: View; onAdd: () => void }> = ({ currentView, onAdd }) => {
  const navigate = useNavigate();
  const tab = ({ id, path, label, icon: Icon }: (typeof NAV_ITEMS)[number]) => {
    const isActive = currentView === id;
    return (
      <button key={id} onClick={() => navigate(path)} aria-current={isActive ? "page" : undefined}
        className={`flex min-h-12 min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl ${isActive ? "font-semibold text-fintech-accent" : "font-medium text-fintech-muted"}`}>
        <Icon aria-hidden size={21} strokeWidth={isActive ? 2.3 : 2} />
        <span className="text-[13px] leading-tight">{label}</span>
      </button>
    );
  };
  return (
    <nav aria-label="Primary" className="fixed inset-x-0 bottom-0 z-[80] grid grid-cols-5 items-center gap-1 border-t border-[var(--app-border)] bg-[var(--app-panel)] px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 lg:hidden">
      {NAV_ITEMS.slice(0, 2).map(tab)}
      <button onClick={onAdd} className="mx-auto flex min-h-12 w-full max-w-20 flex-col items-center justify-center gap-0.5 rounded-xl bg-fintech-accent font-semibold text-white">
        <Plus aria-hidden size={21} strokeWidth={2.3} />
        <span className="text-[13px] leading-tight">Add</span>
      </button>
      {NAV_ITEMS.slice(2).map(tab)}
    </nav>
  );
};
