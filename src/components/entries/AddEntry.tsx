import React from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { TransactionEntry, type SavedEntry } from "../TransactionEntry";
import { useMoney } from "../../hooks/useMoney";
import { categoryKey } from "../../utils/categoryKinds";
import { formatMoney } from "../../utils/money";
import { Dialog } from "./Dialog";
import { isFiltered, readListFilter, type ListFilter } from "./rows";
import { say } from "./StatusBar";

/** Whether the filter of Entries surely lets the new entry through. */
const passes = (saved: SavedEntry, filter: ListFilter, isInvested: boolean) =>
  !filter.shop && !filter.q && filter.min === undefined && filter.max === undefined && (!filter.start || saved.date >= filter.start) && (!filter.end || saved.date <= filter.end)
  && (!filter.category || categoryKey(filter.category) === categoryKey(saved.category)) && (!filter.flow || filter.flow === (saved.type === "income" ? "made" : isInvested ? "invested" : "spent"));

/** The Add form, for any page. It reads the budget itself and says in the status bar when the entry is saved. */
export const AddEntry: React.FC<{ isOpen: boolean; onClose: () => void }> = ({ isOpen, onClose }) => {
  const { pathname, search } = useLocation(); const navigate = useNavigate(); const { ledger } = useMoney();
  if (!isOpen) return null;
  const onSaved = (saved: SavedEntry) => {
    const filter = readListFilter(search); const isInvested = ledger.categories.some((item) => item.flow === "invested" && item.key === categoryKey(saved.category));
    const isHidden = pathname === "/transactions" && isFiltered(filter) && !passes(saved, filter, isInvested);
    say({ text: `Added ${saved.name}, ${formatMoney(Math.abs(saved.amount), saved.currency)}.`, action: isHidden ? { label: "Show all", run: () => navigate("/transactions", { replace: true }) } : undefined });
    onClose();
  };
  return <Dialog title="Add an entry" onClose={onClose}><TransactionEntry onSaved={onSaved} /></Dialog>;
};
