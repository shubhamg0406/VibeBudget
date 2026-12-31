import React, { useMemo, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from "lucide-react";
import { Link } from "react-router-dom";
import { useFirebase } from "../contexts/FirebaseContext";
import { useMoney } from "../hooks/useMoney";
import { getTodayStr } from "../utils/dateUtils";
import { billTotals, entriesLink, findBills, monthName, patternId, shiftDays, shortDate, type Bill } from "../utils/money";
import { coveredBy, setAsideNow } from "../utils/setAside";
import { CategoryIcon } from "./common/CategoryIcon";
import { panel, plural, Section } from "./money/parts";

const EVERY: Record<Bill["cycle"], string> = { week: "Weekly", "two weeks": "Every two weeks", month: "Monthly", quarter: "Every 3 months", year: "Yearly" };
const textButton = "font-semibold text-fintech-accent";

/** What comes back every month, quarter or year, found in the entries, with its price rises. */
export const Bills: React.FC = () => {
  const { ledger, money } = useMoney(); const { preferences, updatePreferences } = useFirebase();
  const [open, setOpen] = useState<string | null>(null); const [showIgnored, setShowIgnored] = useState(false); const [showMaybe, setShowMaybe] = useState(false); const [error, setError] = useState("");
  const today = getTodayStr(); const bills = useMemo(() => findBills(ledger, today), [ledger, today]);
  const running = bills.filter((bill) => bill.sure && !bill.stopped); const stopped = bills.filter((bill) => bill.stopped);
  // One line for each shop, also when it comes twice a month.
  const maybe = [...new Set(bills.filter((bill) => !bill.sure).map((bill) => bill.id))].map((id) => bills.filter((bill) => bill.id === id)); const totals = billTotals(bills);
  // The year is only worth saying for a day that is far away.
  const date = (day: string) => `${shortDate(day)}${day > shiftDays(today, -300) && day < shiftDays(today, 300) ? "" : `, ${day.slice(0, 4)}`}`;
  const exact = (value: number) => money(value, Number.isInteger(value) ? 0 : 2);

  const ignored = preferences.notRegular || []; const ignoredBills = ignored.filter((id) => id.startsWith("spent|"));
  const counted = preferences.countAsBill || [];
  const plan = setAsideNow(ledger, today);
  const save = async (change: Parameters<typeof updatePreferences>[0]) => {
    setError("");
    try { await updatePreferences(change); setOpen(null); } catch { setError("That was not saved. Please try again."); }
  };
  const setRegular = (id: string, regular: boolean) => {
    // Nothing is set aside any more for what is no bill. The money comes back, and the page with money set aside has the undo.
    const cost = regular ? undefined : coveredBy(plan, id.split("|")[1]); const setAside = cost && preferences.setAside?.map((item) => (item?.id === cost.id ? { ...item, off: today.slice(0, 7), updated: new Date().toISOString() } : item));
    return save({ ...(setAside ? { setAside } : {}), notRegular: regular ? ignored.filter((item) => item !== id) : [...new Set([...ignored, id])] });
  };
  const setCounted = (id: string, counts: boolean) => save({ countAsBill: counts ? [...new Set([...counted, id])] : counted.filter((item) => item !== id) });

  const row = (bill: Bill) => {
    const isOpen = open === bill.key; const { rise } = bill; const cost = coveredBy(plan, bill.id.split("|")[1]); const isLong = bill.cycle === "quarter" || bill.cycle === "year";
    const when = bill.stopped ? `last paid ${date(bill.last!)}` : bill.next < today ? `expected ${date(bill.next)}` : bill.next === today ? "today" : `next ${date(bill.next)}`;
    return (
      <li key={bill.key}>
        <button onClick={() => setOpen(isOpen ? null : bill.key)} aria-expanded={isOpen} className="flex min-h-[68px] w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-[var(--app-hover)]">
          <CategoryIcon name={bill.category} />
          <span className="min-w-0 flex-1 leading-snug">
            <span className="flex items-start gap-3">
              <span className="line-clamp-2 min-w-0 flex-1 break-words font-medium">{bill.name}</span>
              <span className="shrink-0 font-semibold">{bill.varies && <span className="text-sm font-normal text-fintech-muted">about </span>}{money(bill.amount, bill.varies ? 0 : 2)}</span>
              {isOpen ? <ChevronUp aria-hidden size={18} className="mt-0.5 shrink-0 text-fintech-muted" /> : <ChevronDown aria-hidden size={18} className="mt-0.5 shrink-0 text-fintech-muted" />}
            </span>
            <span className="mt-0.5 flex justify-between gap-x-3 text-sm text-fintech-muted max-sm:flex-col sm:pr-[30px]"><span>{EVERY[bill.cycle]}, {when}</span>{!bill.stopped && <span>{money(bill.yearly, 0)} a year</span>}</span>
            {rise && !bill.stopped && rise.from > shiftDays(today, -365) && <span className="mt-0.5 block text-sm font-semibold">Up {exact(rise.by)} since {monthName(rise.from)}, {money(rise.yearly, 0)} more a year</span>}
          </span>
        </button>
        {isOpen && (
          <div className="px-4 pb-2 text-sm text-fintech-muted">
            <p>{counted.includes(bill.id) ? "You chose to count this one as a bill." : bill.guess ? "Found in your entries, from payments around the same time and amount." : "You set this one up to repeat. Change it in Entries, under Repeating."}{cost && bill.guess ? " You set money aside for it. If this is not a subscription, that stops too and the money goes back." : ""}</p>
            <div className="flex flex-wrap gap-x-5">
              <Link to={entriesLink({ flow: "spent", shop: bill.name })} className={`${textButton} flex min-h-11 items-center`}>See the entries</Link>
              {isLong && !bill.stopped && <Link to="/reports/set-aside" className={`${textButton} flex min-h-11 items-center`}>{cost ? "See what is set aside" : "Set money aside for it"}</Link>}
              {counted.includes(bill.id) ? <button onClick={() => void setCounted(bill.id, false)} className={textButton}>Do not count it</button> : bill.guess && <button onClick={() => void setRegular(bill.id, false)} className={textButton}>Not a subscription</button>}
            </div>
          </div>
        )}
      </li>
    );
  };

  return (
    <div className="space-y-4">
      <div>
        <Link to="/reports" className={`${textButton} -ml-1 inline-flex min-h-11 items-center gap-0.5`}><ChevronLeft aria-hidden size={20} />Reports</Link>
        <h2 className="text-xl font-semibold">Subscriptions and bills</h2>
      </div>

      {running.length > 0 && (
        <section aria-label="Total" className="plum-panel px-4 py-5 sm:px-6">
          <div className="flex flex-wrap items-end gap-x-12 gap-y-3">
            <div><p className="text-sm text-fintech-muted">A month</p><p className="font-display text-[2.75rem] font-semibold leading-none tracking-tight sm:text-[3.5rem]">{money(totals.monthly, 0)}</p></div>
            <div><p className="text-sm text-fintech-muted">A year</p><p className="font-display text-3xl font-semibold leading-none tracking-tight">{money(totals.yearly, 0)}</p></div>
          </div>
          <p className="mt-3 text-sm text-fintech-muted">{plural(running.length, "payment")} that {running.length === 1 ? "comes" : "come"} back{running.some((bill) => bill.cycle !== "month") && ", spread over the year"}.</p>
        </section>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start">
        <Section title="What you pay"><>
          {running.length === 0 ? <p className="px-4 py-3.5 text-fintech-muted">Nothing found yet. A monthly bill shows here after two or three full months of entries.</p> : <ul className="divide-y divide-[var(--app-border)]">{running.map(row)}</ul>}
          {maybe.length > 0 && <div>
            <button onClick={() => setShowMaybe(!showMaybe)} aria-expanded={showMaybe} className="flex min-h-12 w-full items-center justify-between gap-3 px-4 text-left font-semibold text-fintech-accent">Maybe bills ({maybe.length}){showMaybe ? <ChevronUp aria-hidden size={18} /> : <ChevronDown aria-hidden size={18} />}</button>
            {showMaybe && <>
              <p className="px-4 pb-1 text-sm text-fintech-muted">Shops you pay around the same time each month, for amounts that vary or are the same by chance. These do not count in the totals.</p>
              <ul className="divide-y divide-[var(--app-border)]">{maybe.map((group) => { const [bill] = group; const average = group.reduce((total, item) => total + item.amount, 0) / group.length; return (
                <li key={bill.id} className="flex items-center gap-3 px-4 py-2.5">
                  <CategoryIcon name={bill.category} />
                  <span className="min-w-0 flex-1 leading-snug">
                    <span className="flex items-start gap-3"><span className="line-clamp-2 min-w-0 flex-1 break-words font-medium">{bill.name}</span><span className="shrink-0 text-fintech-muted"><span className="text-sm">about </span>{money(average, 0)}</span></span>
                    <span className="block text-sm text-fintech-muted">{group.length > 1 ? `${group.length === 2 ? "Twice" : `${group.length} times`} a month` : EVERY[bill.cycle]}, {bill.category}</span>
                    <span className="flex flex-wrap gap-x-5 text-sm"><button onClick={() => void setCounted(bill.id, true)} aria-label={`Count as a bill: ${bill.name}`} className={textButton}>Count as a bill</button><Link to={entriesLink({ flow: "spent", shop: bill.name })} className={`${textButton} flex min-h-11 items-center`}>See the entries</Link></span>
                  </span>
                </li>); })}</ul>
            </>}
          </div>}
        </></Section>
        {(stopped.length > 0 || ignoredBills.length > 0 || error) && <div className="min-w-0 space-y-4">
          {stopped.length > 0 && <Section title="Seems to have stopped" note="No payment came when the last one was due. These do not count in the totals."><ul className="divide-y divide-[var(--app-border)]">{stopped.map(row)}</ul></Section>}
          {(ignoredBills.length > 0 || error) && <section aria-label="Not subscriptions" className={`${panel} px-4 py-1 text-sm text-fintech-muted`}>
            {ignoredBills.length > 0 && <button onClick={() => setShowIgnored(!showIgnored)} aria-expanded={showIgnored} className="flex w-full items-center justify-between gap-3 text-left font-semibold">{plural(ignoredBills.length, "payment")} you marked as not a subscription{showIgnored ? <ChevronUp aria-hidden size={18} className="shrink-0" /> : <ChevronRight aria-hidden size={18} className="shrink-0" />}</button>}
            {showIgnored && <ul>{ignoredBills.map((id) => <li key={id} className="flex items-center justify-between gap-3"><span className="min-w-0 truncate">{ledger.entries.findLast((entry) => patternId(entry) === id)?.name || id.split("|")[1]}</span><button onClick={() => void setRegular(id, true)} className={`${textButton} shrink-0`}>Show again</button></li>)}</ul>}
            {error && <p role="alert" className="py-2 text-fintech-danger">{error}</p>}
          </section>}
        </div>}
      </div>
    </div>
  );
};
