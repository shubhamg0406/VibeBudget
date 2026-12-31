import React, { useState } from "react";
import { CircleHelp, LogIn, LogOut, Plus, Sparkles, User } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { Link, useNavigate } from "react-router-dom";
import { View } from "../types";
import { useFirebase } from "../contexts/FirebaseContext";
import { useBreakpoint } from "../hooks/useBreakpoint";
import { BottomSheet } from "./common/BottomSheet";
import { BottomNav } from "./nav/BottomNav";
import { NAV_ITEMS } from "./nav/items";
import { TransactionEntry } from "./TransactionEntry";
import type { SettingsScreen } from "./settings/screens";

interface LayoutProps {
  children: React.ReactNode;
  currentView: View;
  onNavigate: (view: View, section?: SettingsScreen) => void;
  onOpenDocs?: () => void;
  onOpenAssistant?: () => void;
}

const sideItem = "flex w-full items-center gap-3 rounded-xl px-3.5 text-left text-base";
const menuItem = "flex w-full items-center gap-3 rounded-xl px-3 text-left hover:bg-[var(--app-hover)]";

export const Layout: React.FC<LayoutProps> = ({ children, currentView, onOpenDocs, onOpenAssistant }) => {
  const { user, signIn, logout, expenseCategories, incomeCategories } = useFirebase();
  const navigate = useNavigate(); const { isDesktop } = useBreakpoint();
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [isAdding, setIsAdding] = useState(false);
  // Home is about this month, so that is its title.
  const title = currentView === "dashboard" ? new Date().toLocaleDateString("en", { month: "long" }) : NAV_ITEMS.find((item) => item.id === currentView)?.label || "Docs";
  const closeMenu = (action?: () => void) => () => { setShowProfileMenu(false); action?.(); };

  return (
    <div className="h-dvh overflow-hidden bg-[var(--app-shell)] text-[var(--app-text)]">
      <div className="flex h-full min-h-0 w-full">
        <aside className="hidden h-full w-[212px] shrink-0 flex-col gap-1 bg-[var(--app-panel)] px-3.5 py-6 lg:flex">
          <div className="mb-4 flex items-center gap-2.5 px-3.5 font-display text-xl font-semibold"><img src="/icons/icon-192.png" alt="" width={28} height={28} />VibeBudget</div>
          <button onClick={() => setIsAdding(true)} className="mb-3 flex min-h-12 items-center justify-center gap-1.5 rounded-xl bg-fintech-accent text-base font-semibold text-white hover:bg-fintech-accent/90"><Plus aria-hidden size={19} />Add</button>
          <nav aria-label="Pages" className="flex flex-1 flex-col gap-1">
            {NAV_ITEMS.map(({ id, path, label, icon: Icon }) => {
              const isActive = currentView === id;
              return (
                <button key={id} onClick={() => navigate(path)} aria-current={isActive ? "page" : undefined}
                  className={`${sideItem} ${isActive ? "bg-[var(--app-accent-soft)] font-semibold text-[var(--app-text)]" : "font-medium text-fintech-muted hover:bg-[var(--app-hover)] hover:text-[var(--app-text)]"}`}>
                  <Icon aria-hidden size={20} />{label}
                </button>
              );
            })}
          </nav>
          <button onClick={onOpenDocs} className={`${sideItem} font-medium text-fintech-muted hover:bg-[var(--app-hover)]`}><CircleHelp aria-hidden size={20} />Docs</button>
          <button onClick={() => void logout()} className={`${sideItem} font-medium text-fintech-muted hover:bg-[var(--app-hover)]`}><LogOut aria-hidden size={20} />Log out</button>
        </aside>

        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <main className="min-h-0 flex-1 overflow-y-auto mobile-main-offset">
            <div className="mx-auto w-full max-w-[1320px] px-4 pb-6 pt-2 sm:px-6 lg:pt-6">
              <header className="mb-2 flex min-h-12 items-center justify-between">
                <h1 className="text-2xl font-semibold leading-tight sm:text-[1.75rem]">{title}</h1>
                <div className="flex items-center gap-1">
                  {currentView === "dashboard" && <Link to="/reports" className="flex min-h-11 items-center whitespace-nowrap px-1 text-sm font-semibold text-fintech-accent sm:px-3">Other months</Link>}
                  {user && onOpenAssistant && (
                    <button onClick={onOpenAssistant} aria-label="Ask the AI assistant" className="flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-full font-semibold text-fintech-accent hover:bg-[var(--app-hover)] lg:px-3.5"><Sparkles aria-hidden size={21} /><span className="hidden lg:inline">Ask</span></button>
                  )}
                  <button onClick={() => setShowProfileMenu((value) => !value)} aria-label="Your account" aria-expanded={showProfileMenu} className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-[var(--app-hover)]">
                    {user?.photoURL ? <img src={user.photoURL} alt="" className="h-8 w-8 rounded-full object-cover" /> : <User aria-hidden size={21} className="text-fintech-muted" />}
                  </button>
                </div>
              </header>
              <motion.div key={currentView} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.15 }}>{children}</motion.div>
            </div>
          </main>
        </div>
      </div>
      <BottomNav currentView={currentView} onAdd={() => setIsAdding(true)} />

      <BottomSheet isOpen={isAdding} onClose={() => setIsAdding(false)} title="Add an entry" fullScreen={!isDesktop}>
        <TransactionEntry expenseCategories={expenseCategories} incomeCategories={incomeCategories} hideHeader onRefresh={() => setIsAdding(false)} onClose={() => setIsAdding(false)} />
      </BottomSheet>

      <AnimatePresence>
        {showProfileMenu && (
          <>
            <div onClick={closeMenu()} className="fixed inset-0 z-[81]" />
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.12 }} className="fixed right-4 top-16 z-[82] w-64 rounded-2xl border border-[var(--app-border)] bg-[var(--app-panel)] p-2 shadow-xl lg:right-8 lg:top-20">
              {user ? (
                <>
                  <div className="px-3 py-2"><p className="truncate font-semibold">{user.displayName || "Your account"}</p><p className="truncate text-sm text-fintech-muted">{user.email}</p></div>
                  <button onClick={closeMenu(onOpenDocs)} className={menuItem}><CircleHelp aria-hidden size={19} />Docs</button>
                  <button onClick={closeMenu(() => void logout())} className={menuItem}><LogOut aria-hidden size={19} />Log out</button>
                </>
              ) : (
                <button onClick={closeMenu(() => void signIn())} className={`${menuItem} text-fintech-accent`}><LogIn aria-hidden size={19} />Sign in with Google</button>
              )}
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
};
