import React from "react";
import { TransactionEntry, type SavedEntry } from "../TransactionEntry";
import { formatMoney } from "../../utils/money";
import { Dialog } from "./Dialog";
import { say, StatusBar } from "./StatusBar";

interface AddEntryProps {
  isOpen: boolean; onClose: () => void;
  /** Says something else than "Added" after saving, or offers a next step. */
  afterSaving?: (saved: SavedEntry) => { text?: string; action?: { label: string; run: () => void } } | undefined;
}

/** The Add form, for any page. It reads the budget itself and says when the entry is saved. It holds the one status bar, so mount it once. */
export const AddEntry: React.FC<AddEntryProps> = ({ isOpen, onClose, afterSaving }) => {
  return (
    <>
      {isOpen && (
        <Dialog title="Add an entry" onClose={onClose}>
          <TransactionEntry onSaved={(saved) => { say({ text: `Added ${saved.name}, ${formatMoney(Math.abs(saved.amount), saved.currency)}.`, ...afterSaving?.(saved) }); onClose(); }} />
        </Dialog>
      )}
      <StatusBar />
    </>
  );
};
