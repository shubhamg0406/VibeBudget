import React, { useCallback, useEffect, useRef, useState } from "react";
import { Routes, Route, Navigate, useNavigate, useLocation, useParams } from "react-router-dom";
import { OnboardingWizard } from "./components/onboarding/OnboardingWizard";
import { Layout } from "./components/Layout";
import { Home } from "./components/Home";
import { Bills } from "./components/Bills";
import { MoneySetAside } from "./components/MoneySetAside";
import { Reports } from "./components/Reports";
import { Privacy } from "./components/Privacy";
import { Settings } from "./components/Settings";
import { TransactionsView } from "./components/TransactionsView";
import { LoggedOutHome } from "./components/LoggedOutHome";
import { AiChat } from "./components/AiChat";
import { Docs } from "./components/Docs";
import { View } from "./types";
import { useFirebase } from "./contexts/FirebaseContext";
import { screenFromSlug, type SettingsScreen } from "./components/settings/screens";
import { readAfterGoogle } from "./utils/afterGoogle";

function viewFromPath(pathname: string): View {
  if (pathname.startsWith("/docs")) return "docs";
  if (pathname.startsWith("/transactions")) return "transactions";
  if (/^\/(reports|stats|monthly)(\/|$)/.test(pathname)) return "reports";
  if (pathname.startsWith("/settings")) return "settings";
  return "dashboard";
}

function SettingsRoute() {
  const { screen: slug } = useParams<{ screen: string }>();
  const { search } = useLocation();
  const navigate = useNavigate();
  const screen = screenFromSlug(slug);
  if (slug && screen !== slug) return <Navigate to={screen ? `/settings/${screen}` : "/settings"} replace />;
  return <Settings screen={screen} reviewNow={new URLSearchParams(search).has("review")} onOpen={(next) => navigate(next ? `/settings/${next}` : "/settings")} />;
}

export default function App() {
  const {
    loading,
    user,
    authError,
    clearAuthError,
    logout,
    expenseCategories,
    incomeCategories,
    transactions,
    income,
    onboardingCompleted,
  } = useFirebase();

  const navigate = useNavigate();
  const location = useLocation();
  const view = viewFromPath(location.pathname);

  // Google sends people back to the dashboard. Return them to the screen they came from.
  useEffect(() => {
    const next = readAfterGoogle();
    if (user && onboardingCompleted && next && !location.pathname.startsWith("/settings")) navigate(`/settings/${next.screen}`, { replace: true });
  }, [user, onboardingCompleted]);

  const onNavigate = (targetView: View, targetSection?: SettingsScreen) => {
    switch (targetView) {
      case "dashboard": navigate("/"); break;
      case "transactions": navigate("/transactions"); break;
      case "reports": navigate("/reports"); break;
      case "settings": navigate(targetSection ? `/settings/${targetSection}` : "/settings"); break;
      case "docs": navigate("/docs"); break;
    }
  };

  const [assistantOpen, setAssistantOpen] = useState(false);

  // Public, and must open even when the database or sign-in does not answer.
  if (location.pathname === "/privacy") return <Privacy />;

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-[var(--app-shell)] text-fintech-accent">
        <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-fintech-accent"></div>
      </div>
    );
  }

  if (view === "docs") {
    return (
      <Docs
        onBack={() => navigate(-1)}
      />
    );
  }

  if (!user) {
    return (
      <LoggedOutHome
        onOpenDocs={() => window.open("/docs", "_blank", "noopener,noreferrer")}
      />
    );
  }

  if (authError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--app-shell)] px-4">
        <div className="w-full max-w-xl rounded-2xl border bg-[var(--app-panel)] p-6 text-[var(--app-text)]" style={{ borderColor: "var(--app-border)" }}>
          <h1 className="text-xl font-bold">Couldn&apos;t Load Your Data</h1>
          <p className="mt-3 text-sm text-fintech-muted">{authError}</p>
          <div className="mt-5 flex flex-wrap gap-3">
            <button
              onClick={() => { clearAuthError(); window.location.reload(); }}
              className="rounded-xl bg-fintech-accent px-4 py-2 text-sm font-semibold text-white"
            >
              Retry
            </button>
            <button
              onClick={() => void logout()}
              className="rounded-xl border px-4 py-2 text-sm font-semibold"
              style={{ borderColor: "var(--app-border)" }}
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  const transactionsElement = (
    <TransactionsView
      transactions={transactions}
      income={income}
      expenseCategories={expenseCategories}
      incomeCategories={incomeCategories}
      onRefresh={() => {}}
    />
  );

  return (
    <>
      <Layout
        currentView={view}
        onOpenAssistant={() => setAssistantOpen(true)}
        onNavigate={onNavigate}
        onOpenDocs={() => window.open("/docs", "_blank", "noopener,noreferrer")}
      >
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/transactions" element={transactionsElement} />
          <Route path="/reports" element={<Reports />} />
          <Route path="/reports/subscriptions" element={<Bills />} />
          <Route path="/reports/set-aside" element={<MoneySetAside />} />
          <Route path="/reports/yearly-costs" element={<Navigate to="/reports/set-aside" replace />} />
          {/* Addresses of earlier versions. */}
          <Route path="/stats/*" element={<Navigate to="/reports" replace />} />
          <Route path="/monthly" element={<Navigate to="/reports" replace />} />
          <Route path="/settings" element={<SettingsRoute />} />
          <Route path="/settings/:screen" element={<SettingsRoute />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Layout>
      <AiChat isOpen={assistantOpen} onClose={() => setAssistantOpen(false)} />
      {!onboardingCompleted && (
        <OnboardingWizard
          onComplete={() => undefined}
          onNavigateToSettings={(screen) => onNavigate("settings", screen)}
        />
      )}
    </>
  );
}
