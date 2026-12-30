import React, { useState } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import { useFirebase } from "../../../contexts/FirebaseContext";
import type { SettingsScreen } from "../../settings/screens";
import { primaryButton } from "../../settings/ui";

export const DoneStep: React.FC<{ imported: boolean; onFinish: () => void; onNavigateToSettings: (screen: SettingsScreen) => void }> = ({ imported, onFinish, onNavigateToSettings }) => {
  const { completeOnboarding } = useFirebase();
  const [finishing, setFinishing] = useState(false);
  const finish = async (screen?: SettingsScreen) => {
    setFinishing(true);
    // If this cannot be saved, the wizard shows again next time and nothing is lost.
    await completeOnboarding().catch(() => undefined);
    setFinishing(false); onFinish();
    if (screen) onNavigateToSettings(screen);
  };
  return (
    <div className="flex flex-col items-center gap-5 py-4 text-center">
      <CheckCircle2 size={44} className="text-fintech-accent" />
      <div className="space-y-1"><h2 className="text-2xl font-bold tracking-tight">You&apos;re all set</h2>
        <p className="text-sm text-fintech-muted">{imported ? "Your entries are in. The dashboard shows how you are doing this month." : "Tap + under Transactions to add your first entry."}</p></div>
      <button onClick={() => void finish()} disabled={finishing} className={`${primaryButton} w-full max-w-xs text-base`}>{finishing && <Loader2 size={16} className="animate-spin" />} Open my budget</button>
      <button onClick={() => void finish("categories")} disabled={finishing} className="min-h-11 text-sm font-semibold text-fintech-accent">Check categories and targets</button>
    </div>
  );
};
