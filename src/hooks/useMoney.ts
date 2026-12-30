import { useMemo } from "react";
import { useFirebase } from "../contexts/FirebaseContext";
import { createLedger, formatMoney } from "../utils/money";

/** All entries, ready for the calculations in utils/money. Every page reads its numbers from this. */
export const useMoney = () => {
  const { transactions, income, expenseCategories, incomeCategories, preferences, recurringRules } = useFirebase();
  const ledger = useMemo(() => createLedger({ transactions, income, expenseCategories, incomeCategories, preferences, recurringRules }), [transactions, income, expenseCategories, incomeCategories, preferences, recurringRules]);
  const currency = preferences?.baseCurrency;
  return { ledger, money: (value: number, digits = 2) => formatMoney(value, currency, digits) };
};
