import React, { useState } from "react";
import { ChevronRight, FileSpreadsheet, FileUp, PencilLine } from "lucide-react";
import { useFirebase } from "../../contexts/FirebaseContext";
import { readAfterGoogle } from "../../utils/afterGoogle";
import { FileScreen } from "../settings/FileScreen";
import { SheetScreen } from "../settings/SheetScreen";
import type { SettingsScreen } from "../settings/screens";
import { CategoriesStep } from "./steps/CategoriesStep";
import { CurrencyStep } from "./steps/CurrencyStep";
import { DoneStep } from "./steps/DoneStep";

interface OnboardingWizardProps { onComplete: () => void; onNavigateToSettings: (screen: SettingsScreen) => void }
type Start = "sheet" | "file" | "hand";

const STEPS = ["Currency", "Your entries", "Done"];
const CHOICES: Array<{ id: Start; icon: React.ReactNode; title: string; text: string }> = [
  { id: "sheet", icon: <FileSpreadsheet size={22} />, title: "From a Google Sheet", text: "Any layout. Refresh it later with one tap." },
  { id: "file", icon: <FileUp size={22} />, title: "From a file", text: "Excel or CSV, for example from your bank." },
  { id: "hand", icon: <PencilLine size={22} />, title: "By hand", text: "Set monthly targets now and add entries as you go." },
];

export const OnboardingWizard: React.FC<OnboardingWizardProps> = ({ onComplete, onNavigateToSettings }) => {
  const { saveOnboardingStep, onboardingStep } = useFirebase();
  // Coming back from Google continues with the sheet. Saved steps of the longer, earlier wizard are capped.
  const [start, setStart] = useState<Start | null>(() => (readAfterGoogle()?.screen === "google-sheet" ? "sheet" : null));
  const [step, setStep] = useState(() => (start ? 1 : Math.min(Math.max(onboardingStep, 0), STEPS.length - 1)));
  const [imported, setImported] = useState(false);

  const goTo = (next: number) => { setStep(next); setStart(null); void saveOnboardingStep(next).catch(() => undefined); };
  const finishImport = () => { setImported(true); goTo(2); };

  const content = () => {
    if (step === 0) return <CurrencyStep onNext={() => goTo(1)} />;
    if (step === 2) return <DoneStep imported={imported} onFinish={onComplete} onNavigateToSettings={onNavigateToSettings} />;
    if (start === "sheet") return <SheetScreen onBack={() => setStart(null)} backLabel="Back" onImported={finishImport} />;
    if (start === "file") return <FileScreen onBack={() => setStart(null)} backLabel="Back" onImported={finishImport} />;
    if (start === "hand") return <CategoriesStep onNext={() => goTo(2)} onSkip={() => goTo(2)} />;
    return (
      <div className="space-y-5">
        <div className="space-y-1"><h2 className="text-2xl font-bold tracking-tight">How do you want to start?</h2><p className="text-sm text-fintech-muted">You can do the others later in Settings.</p></div>
        <div className="space-y-3">
          {CHOICES.map((choice) => (
            <button key={choice.id} onClick={() => setStart(choice.id)} className="flex min-h-[72px] w-full items-center gap-4 rounded-2xl border border-[var(--app-border)] px-4 py-3 text-left hover:bg-[var(--app-ghost)]">
              <span className="text-fintech-accent">{choice.icon}</span>
              <span className="flex-1"><span className="block text-[15px] font-semibold">{choice.title}</span><span className="block text-[13px] text-fintech-muted">{choice.text}</span></span>
              <ChevronRight size={18} className="text-fintech-muted" />
            </button>
          ))}
        </div>
        <button onClick={() => goTo(2)} className="min-h-11 w-full text-sm font-semibold text-fintech-muted">Skip for now</button>
      </div>
    );
  };

  return (
    <div data-keep-open className="fixed inset-0 z-[100] overflow-y-auto bg-[var(--app-shell)]">
      <div className="mx-auto flex min-h-full w-full max-w-2xl flex-col p-4 sm:justify-center">
        <div className="rounded-3xl bg-[var(--app-panel)] shadow-xl">
          <div className="flex items-center justify-between border-b border-[var(--app-border)] px-4 py-3 text-[13px] text-fintech-muted sm:px-6">
            {step === 1 ? <button onClick={() => (start ? setStart(null) : goTo(0))} className="font-semibold text-fintech-accent">Back</button> : <span className="flex items-center gap-2 font-semibold"><img src="/icons/icon-192.png" alt="" width={24} height={24} />VibeBudget</span>}
            <span>Step {step + 1} of {STEPS.length}: {STEPS[step]}</span>
          </div>
          <div className="px-4 py-6 sm:px-6">{content()}</div>
        </div>
      </div>
    </div>
  );
};
