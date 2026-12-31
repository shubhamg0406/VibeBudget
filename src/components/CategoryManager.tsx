import { CategoryIcon } from "./common/CategoryIcon";
import React, { useState, useRef } from "react";
import { Plus, Trash2, Check, X, Tag, TrendingUp } from "lucide-react";
import { useFirebase } from "../contexts/FirebaseContext";
import { ExpenseCategory, IncomeCategory } from "../types";
import { categoryKey, kindOf, type CategoryKind } from "../utils/categoryKinds";
import { getCurrencySymbol } from "../utils/currencyUtils";

type CategoryType = "expense" | "income";

interface EditState {
  id: string;
  type: CategoryType;
  field: "name" | "target";
  value: string;
}

interface DeleteConfirm {
  id: string;
  type: CategoryType;
  name: string;
}

interface AddState {
  type: CategoryType;
  name: string;
  target: string;
}

export function CategoryManager() {
  const {
    expenseCategories,
    incomeCategories,
    preferences,
    addExpenseCategory,
    addIncomeCategory,
    deleteExpenseCategory,
    deleteIncomeCategory,
    updateExpenseCategoryName,
    updateIncomeCategoryName,
    updateExpenseCategoryTarget,
    updateIncomeCategoryTarget,
    updatePreferences,
  } = useFirebase();

  const [editState, setEditState] = useState<EditState | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<DeleteConfirm | null>(null);
  const [addState, setAddState] = useState<AddState | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const newNameRef = useRef<HTMLInputElement>(null);

  const currencySymbol = getCurrencySymbol(preferences.baseCurrency);

  const sortedExpense = [...expenseCategories].sort((a, b) => a.name.localeCompare(b.name));
  const sortedIncome = [...incomeCategories].sort((a, b) => a.name.localeCompare(b.name));

  const setKind = async (name: string, kind: CategoryKind) => {
    setError(null);
    try { await updatePreferences({ categoryKinds: { ...preferences.categoryKinds, [categoryKey(name)]: { kind, by: "app" } } }); }
    catch (e) { setError(e instanceof Error ? e.message : "Save failed."); }
  };

  const startEdit = (id: string, type: CategoryType, field: "name" | "target", current: string | number) => {
    setEditState({ id, type, field, value: String(current) });
    setError(null);
  };

  const cancelEdit = () => setEditState(null);

  const commitEdit = async () => {
    if (!editState) return;
    const { id, type, field, value } = editState;
    const trimmed = value.trim();
    if (!trimmed) { setError("Cannot be empty."); return; }

    setSaving(true);
    setError(null);
    try {
      if (field === "name") {
        if (type === "expense") await updateExpenseCategoryName(id, trimmed);
        else await updateIncomeCategoryName(id, trimmed);
      } else {
        const num = parseFloat(trimmed);
        if (isNaN(num) || num < 0) { setError("Enter a valid non-negative number."); setSaving(false); return; }
        if (type === "expense") await updateExpenseCategoryTarget(id, num);
        else await updateIncomeCategoryTarget(id, num);
      }
      setEditState(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Save failed.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string, type: CategoryType) => {
    setSaving(true);
    setError(null);
    try {
      if (type === "expense") await deleteExpenseCategory(id);
      else await deleteIncomeCategory(id);
      setDeleteConfirm(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Delete failed.");
    } finally {
      setSaving(false);
    }
  };

  const handleAdd = async () => {
    if (!addState) return;
    const trimmedName = addState.name.trim();
    if (!trimmedName) { setError("Category name required."); return; }
    const targetNum = addState.target.trim() ? parseFloat(addState.target) : 0;
    if (isNaN(targetNum) || targetNum < 0) { setError("Enter a valid non-negative target."); return; }

    setSaving(true);
    setError(null);
    try {
      if (addState.type === "expense") await addExpenseCategory(trimmedName, targetNum);
      else await addIncomeCategory(trimmedName, targetNum);
      setAddState(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Add failed.");
    } finally {
      setSaving(false);
    }
  };

  const startAdding = (type: CategoryType) => {
    setAddState({ type, name: "", target: "" });
    setError(null);
    setTimeout(() => newNameRef.current?.focus(), 50);
  };

  const renderPanel = (
    type: CategoryType,
    categories: (ExpenseCategory | IncomeCategory)[],
  ) => {
    const isExpense = type === "expense";
    const icon = isExpense ? <Tag size={14} /> : <TrendingUp size={14} />;
    const label = isExpense ? "Expense categories" : "Income categories";
    const isAddingThis = addState?.type === type;

    return (
      <div className="flex flex-col gap-3 min-w-0">
        {/* Panel header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 px-1">
            <span className="text-fintech-accent">{icon}</span>
            <h3 className="text-lg font-semibold">{label}</h3>
            <span className="ml-1 rounded-full bg-[var(--app-accent-soft)] px-2 py-0.5 text-xs font-bold text-fintech-accent">
              {categories.length}
            </span>
          </div>
          {!isAddingThis && (
            <button
              onClick={() => startAdding(type)}
              className="flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-sm font-semibold text-fintech-accent hover:bg-[var(--app-accent-soft)] transition-colors"
            >
              <Plus size={12} /> Add
            </button>
          )}
        </div>

        {/* Table */}
        <div className="rounded-2xl bg-[var(--app-panel)] shadow-[var(--app-card-shadow)] overflow-hidden" style={{ borderColor: "var(--app-border)" }}>
          {/* Col headers */}
          <div className="grid grid-cols-[minmax(0,1fr)_84px_44px] sm:grid-cols-[minmax(0,1fr)_120px_44px] gap-1 border-b px-4 py-2.5 text-xs font-semibold text-fintech-muted" style={{ borderColor: "var(--app-border)" }}>
            <div>Name</div>
            <div className="text-right">Target<span className="max-sm:sr-only"> a month</span></div>
            <div />
          </div>

          {categories.length === 0 && !isAddingThis && (
            <div className="px-3 py-6 text-center text-xs text-fintech-muted">
              No {type} categories yet.
            </div>
          )}

          {categories.map((cat) => {
            const isEditingName = editState?.id === cat.id && editState.type === type && editState.field === "name";
            const isEditingTarget = editState?.id === cat.id && editState.type === type && editState.field === "target";
            const isConfirmingDelete = deleteConfirm?.id === cat.id && deleteConfirm.type === type;

            return (
              <div
                key={cat.id}
                className="group grid grid-cols-[minmax(0,1fr)_84px_44px] sm:grid-cols-[minmax(0,1fr)_120px_44px] items-center gap-1 border-b px-4 py-2 last:border-b-0 hover:bg-[var(--app-ghost)] transition-colors"
                style={{ borderColor: "var(--app-border)" }}
              >
                {/* Name */}
                <div className="flex min-w-0 items-center gap-3">
                  {!isEditingName && <CategoryIcon name={cat.name} flow={!isExpense ? "made" : kindOf(cat.name, preferences.categoryKinds) === "invested" ? "invested" : "spent"} />}
                  <div className="min-w-0 flex-1">
                  {isEditingName ? (
                    <div className="flex items-center gap-2">
                      <input
                        autoFocus
                        value={editState.value}
                        onChange={(e) => setEditState({ ...editState, value: e.target.value })}
                        onKeyDown={(e) => { if (e.key === "Enter") void commitEdit(); if (e.key === "Escape") cancelEdit(); }}
                        className="w-full rounded border border-fintech-accent/50 bg-[var(--app-ghost)] px-2 py-0.5 text-base focus:outline-none focus:border-fintech-accent"
                        disabled={saving}
                      />
                      <button onClick={() => void commitEdit()} disabled={saving} className="shrink-0 text-fintech-accent hover:text-[var(--app-text)] transition-colors"><Check size={18} /></button>
                      <button onClick={cancelEdit} disabled={saving} className="shrink-0 text-fintech-muted hover:text-[var(--app-text)] transition-colors"><X size={18} /></button>
                    </div>
                  ) : (
                    <button
                      onClick={() => startEdit(cat.id, type, "name", cat.name)}
                      className="block w-full break-words text-left leading-snug text-base font-medium hover:text-fintech-accent transition-colors"
                      title="Click to rename"
                    >
                      {cat.name}
                    </button>
                  )}
                  {isExpense && (
                    <select
                      aria-label={`${cat.name} counts as`}
                      value={kindOf(cat.name, preferences.categoryKinds)}
                      onChange={(e) => void setKind(cat.name, e.target.value as CategoryKind)}
                      className="-mt-2 w-full max-w-[130px] border-0 bg-transparent px-0 py-0 text-sm text-fintech-muted"
                    >
                      <option value="spending">Spending</option>
                      <option value="invested">Invested</option>
                    </select>
                  )}
                  </div>
                </div>

                {/* Target */}
                <div>
                  {isEditingTarget ? (
                    <div className="flex items-center gap-1">
                      <input
                        autoFocus
                        type="number"
                        min="0"
                        step="any"
                        value={editState.value}
                        onChange={(e) => setEditState({ ...editState, value: e.target.value })}
                        onKeyDown={(e) => { if (e.key === "Enter") void commitEdit(); if (e.key === "Escape") cancelEdit(); }}
                        className="w-full rounded border border-fintech-accent/50 bg-[var(--app-ghost)] px-2 py-0.5 text-base focus:outline-none focus:border-fintech-accent"
                        disabled={saving}
                      />
                      <button onClick={() => void commitEdit()} disabled={saving} className="shrink-0 text-fintech-accent hover:text-[var(--app-text)] transition-colors"><Check size={18} /></button>
                      <button onClick={cancelEdit} disabled={saving} className="shrink-0 text-fintech-muted hover:text-[var(--app-text)] transition-colors"><X size={18} /></button>
                    </div>
                  ) : (
                    <button
                      onClick={() => startEdit(cat.id, type, "target", cat.target_amount)}
                      className="w-full text-right text-base font-semibold tabular-nums hover:text-fintech-accent transition-colors"
                      title="Click to set target"
                    >
                      {cat.target_amount > 0
                        ? `${currencySymbol}${cat.target_amount.toLocaleString()}`
                        : <span className="text-sm font-normal text-fintech-muted">No target</span>}
                    </button>
                  )}
                </div>

                {/* Delete */}
                <div className="flex justify-end">
                  {isConfirmingDelete ? (
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => void handleDelete(cat.id, type)}
                        disabled={saving}
                        className="rounded px-1 py-0.5 text-xs font-bold text-fintech-danger border border-fintech-danger/40 hover:bg-[var(--app-danger-soft)] transition-colors"
                      >
                        Yes
                      </button>
                      <button onClick={() => setDeleteConfirm(null)} disabled={saving} className="text-fintech-muted hover:text-[var(--app-text)] transition-colors">
                        <X size={16} />
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => setDeleteConfirm({ id: cat.id, type, name: cat.name })}
                      aria-label={`Delete ${cat.name}`}
                      className="flex w-11 items-center justify-center text-fintech-muted hover:text-fintech-danger transition-colors"
                      title="Delete"
                    >
                      <Trash2 size={17} />
                    </button>
                  )}
                </div>
              </div>
            );
          })}

          {/* Add row */}
          {isAddingThis && (
            <div className="grid grid-cols-[minmax(0,1fr)_84px_44px] sm:grid-cols-[minmax(0,1fr)_120px_44px] items-center gap-2 border-t px-3 py-2 bg-fintech-accent/5" style={{ borderColor: "var(--app-border)" }}>
              <input
                ref={newNameRef}
                value={addState.name}
                onChange={(e) => setAddState({ ...addState, name: e.target.value })}
                onKeyDown={(e) => { if (e.key === "Enter") void handleAdd(); if (e.key === "Escape") setAddState(null); }}
                placeholder="Category name"
                className="w-full rounded border border-fintech-accent/50 bg-[var(--app-ghost)] px-2 py-0.5 text-base focus:outline-none focus:border-fintech-accent"
                disabled={saving}
              />
              <input
                type="number"
                min="0"
                step="any"
                value={addState.target}
                onChange={(e) => setAddState({ ...addState, target: e.target.value })}
                onKeyDown={(e) => { if (e.key === "Enter") void handleAdd(); if (e.key === "Escape") setAddState(null); }}
                placeholder={`Target (${currencySymbol})`}
                className="w-full rounded border border-fintech-accent/50 bg-[var(--app-ghost)] px-2 py-0.5 text-base focus:outline-none focus:border-fintech-accent"
                disabled={saving}
              />
              <div className="flex justify-end gap-1">
                <button onClick={() => void handleAdd()} disabled={saving} className="text-fintech-accent hover:text-[var(--app-text)] transition-colors"><Check size={18} /></button>
                <button onClick={() => setAddState(null)} disabled={saving} className="text-fintech-muted hover:text-[var(--app-text)] transition-colors"><X size={18} /></button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {error && (
        <div className="rounded-lg bg-[var(--app-danger-soft)] px-4 py-2 text-sm text-fintech-danger">{error}</div>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:items-start">
        {renderPanel("expense", sortedExpense)}
        {renderPanel("income", sortedIncome)}
      </div>

      <p className="text-sm text-fintech-muted">
        Invested covers investments and savings. It does not use up your budget. Targets show on Home and in Reports.
      </p>
    </div>
  );
}
