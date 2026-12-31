import React, { useEffect } from "react";
import { useFirebase } from "../contexts/FirebaseContext";
import { lastBackupAt } from "../utils/exportData";
import { CategoryManager } from "./CategoryManager";
import { CurrencySettings } from "./CurrencySettings";
import { SetupStatus } from "./SetupStatus";
import { AccountScreen } from "./settings/AccountScreen";
import { AiScreen } from "./settings/AiScreen";
import { BackupScreen } from "./settings/BackupScreen";
import { BankScreen } from "./settings/BankScreen";
import { ClearDataScreen } from "./settings/ClearDataScreen";
import { DeleteAccountScreen } from "./settings/DeleteAccountScreen";
import { ExportScreen } from "./settings/ExportScreen";
import { FileScreen } from "./settings/FileScreen";
import { SettingsHome, type SettingsStates } from "./settings/SettingsHome";
import { SheetScreen } from "./settings/SheetScreen";
import type { SettingsScreen } from "./settings/screens";
import { timeAgo } from "./settings/timeAgo";
import { Screen } from "./settings/ui";

export type { SettingsScreen };

const useStates = (): SettingsStates => {
  const { expenseCategories, incomeCategories, preferences, sheetConnection, plaidConnection, tellerConnection, driveConnection, user, aiConfig } = useFirebase();
  const targets = [...expenseCategories, ...incomeCategories].filter((category) => category.target_amount > 0).length;
  const banks = [plaidConnection?.institutionName, tellerConnection?.institutionName].filter(Boolean);
  const backup = lastBackupAt();
  return {
    categories: `${expenseCategories.length + incomeCategories.length} categories, ${targets} with a target`,
    currency: preferences.baseCurrency,
    sheet: !sheetConnection ? "Not connected" : sheetConnection.lastRefreshAt ? `Refreshed ${timeAgo(sheetConnection.lastRefreshAt)}` : "Needs a quick check",
    bank: banks.length ? `Connected to ${banks.join(" and ")}` : plaidConnection || tellerConnection ? "Connected" : "Not connected",
    backup: driveConnection ? (driveConnection.lastError ? "Google Drive backup needs attention" : "Saved to Google Drive") : backup ? `Saved ${timeAgo(backup)}` : "No backup yet",
    account: user?.email || "", ai: aiConfig ? "Uses your own key" : "Standard",
  };
};

export const Settings: React.FC<{ screen: SettingsScreen | null; reviewNow?: boolean; onOpen: (screen: SettingsScreen | null) => void }> = ({ screen, reviewNow, onOpen }) => {
  const states = useStates();
  const showSetup = import.meta.env.VITE_SELF_HOSTED === "true";
  const back = () => onOpen(null);
  useEffect(() => { window.scrollTo?.(0, 0); }, [screen]);

  switch (screen) {
    case "categories": return <Screen wide title="Categories and targets" intro="Tap a name or a target to change it." onBack={back}><CategoryManager /></Screen>;
    case "currency": return <Screen title="Currency" intro="Totals are shown in your main currency. Add others if you also spend in them." onBack={back}><CurrencySettings /></Screen>;
    case "google-sheet": return <SheetScreen onBack={back} reviewNow={reviewNow} />;
    case "bank": return <BankScreen onBack={back} />;
    case "import": return <FileScreen onBack={back} />;
    case "export": return <ExportScreen onBack={back} />;
    case "backup": return <BackupScreen onBack={back} />;
    case "account": return <AccountScreen onBack={back} onDelete={() => onOpen("delete-account")} />;
    case "delete-account": return <DeleteAccountScreen onBack={() => onOpen("account")} />;
    case "ai": return <AiScreen onBack={back} />;
    case "clear-data": return <ClearDataScreen onBack={back} />;
    case "setup": if (showSetup) return <Screen title="Server setup" intro="Shows which parts of this server are set up. No keys are shown." onBack={back}><SetupStatus /></Screen>;
  }
  return <SettingsHome states={states} showSetup={showSetup} onOpen={onOpen} />;
};
