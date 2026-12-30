import React, { useState } from "react";
import { useFirebase } from "../../contexts/FirebaseContext";
import { useFullBackup } from "./BackupScreen";
import { card, ConfirmDialog, dangerButton, Notice, Screen, secondaryButton } from "./ui";

export const DeleteAccountScreen: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const { transactions, income, expenseCategories, incomeCategories, deleteAccount, user } = useFirebase();
  const saveBackup = useFullBackup();
  const [asking, setAsking] = useState(false);
  const [saved, setSaved] = useState(false);
  const loses = `${transactions.length.toLocaleString("en")} expenses, ${income.length.toLocaleString("en")} income entries, ${expenseCategories.length + incomeCategories.length} categories, and all targets and connections`;
  return (
    <Screen title="Delete account" intro={user?.email ? `Signed in as ${user.email}` : undefined} onBack={onBack} backLabel="Account">
      <section className={`${card} space-y-3 p-4 text-sm leading-relaxed`}>
        <p><strong>This erases for good:</strong> {loses}.</p>
        <p>Files in your Google Drive and your Google Sheet are not touched. If you sign in again later, you start empty.</p>
        <button onClick={() => { saveBackup(); setSaved(true); }} className={`${secondaryButton} w-full`}>Save a backup first</button>
        {saved && <Notice tone="success">Backup saved. Look in your downloads.</Notice>}
        <button onClick={() => setAsking(true)} className={`${dangerButton} w-full`}>Delete my account</button>
      </section>
      {asking && (
        <ConfirmDialog title="Delete your account?" confirmLabel="Delete for good" busyLabel="Deleting…" typeToConfirm="DELETE" onCancel={() => setAsking(false)} onConfirm={deleteAccount}>
          <p>You lose {loses}. This cannot be undone.</p>
        </ConfirmDialog>
      )}
    </Screen>
  );
};
