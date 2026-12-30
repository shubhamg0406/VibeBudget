import React, { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, ChevronUp } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { useFirebase } from "../contexts/FirebaseContext";
import { useMoney } from "../hooks/useMoney";
import { getTodayStr } from "../utils/dateUtils";
import { categoryKey } from "../utils/categoryKinds";
import { compareCategories, dueThisMonth, entriesLink, findPatterns, forecastMonth, monthRange, needsAttention, patternId, settledCategories, shortDate, stillToSpend, totalsIn } from "../utils/money";
import { GettingStartedChecklist } from "./GettingStartedChecklist";
import { Bar, Equation, panel, plural, Section } from "./money/parts";

const linkRow = "-mx-2 flex min-h-[52px] items-center gap-3 rounded-lg px-2 py-2 hover:bg-[var(--app-ghost)]";
const textButton = "text-sm font-semibold text-fintech-accent";

const listNames = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

/** Three questions: how much can I still spend, what needs attention, and what is coming up. */
export const Home: React.FC = () => {
  const { ledger, money } = useMoney();
  const navigate = useNavigate();
  const { preferences, updatePreferences } = useFirebase();
  const [openDue, setOpenDue] = useState<string | null>(null); const [showIgnored, setShowIgnored] = useState(false); const [error, setError] = useState("");
  const [showAllDue, setShowAllDue] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const today = getTodayStr(); const month = today.slice(0, 7); const range = monthRange(month);
  const data = useMemo(() => {
    const patterns = findPatterns(ledger, month); const due = dueThisMonth(ledger, today, patterns);
    return { totals: totalsIn(ledger, range), due, spendable: stillToSpend(ledger, today, due), attention: needsAttention(ledger, today, patterns), forecast: forecastMonth(ledger, today), settled: settledCategories(ledger, today, patterns), categories: compareCategories(ledger, range, "spent", []) };
  }, [ledger, today]);
  const { totals, due, spendable, attention, forecast, categories, settled } = data;
  const whole = (value: number) => money(value, 0);

  if (ledger.entries.length === 0) return (
    <div className="mx-auto max-w-3xl space-y-4">
      <section className={`${panel} px-4 py-5`}>
        <h2 className="text-xl font-bold">Nothing here yet</h2>
        <p className="mt-1 text-sm text-fintech-muted">Add what you made and what you spent. This page then shows how much you can still spend this month.</p>
        <button onClick={() => navigate("/transactions")} className="mt-4 rounded-xl bg-fintech-accent px-4 text-sm font-semibold text-white">Add your first entry</button>
      </section>
      <GettingStartedChecklist onNavigate={(_view, section) => navigate(`/settings/${section}`)} />
    </div>
  );

  const over = spendable ? spendable.spent - spendable.budget : 0;
  const answer = !spendable ? null
    : over > 0 ? { value: `${whole(over)} over budget`, bad: true, detail: `You spent ${whole(spendable.spent)} of a ${whole(spendable.budget)} budget.${spendable.billsDue > 0 ? ` Bills of ${whole(spendable.billsDue)} are still to come.` : ""}` }
      : spendable.left < 0 ? { value: "Nothing left to spend", bad: true, detail: `${whole(spendable.budget - spendable.spent)} of your ${whole(spendable.budget)} budget is left, but bills of ${whole(spendable.billsDue)} are still to come. That is ${whole(-spendable.left)} too much.` }
        : { value: whole(spendable.left), bad: false, detail: `${whole(spendable.perDay)} a day for ${plural(spendable.daysLeft, "day")}, today included.${spendable.billsDue > 0 ? ` ${whole(spendable.billsDue)} is set aside for bills still to come.` : ""}` };

  const shown = categories.filter((category) => category.target > 0 || Math.abs(category.amount) >= 0.005);
  // Closest to its budget first. A category with nothing but bills that came as planned, such as rent, needs no watching.
  const nothingToWatch = (category: typeof shown[number]) => settled.has(category.key) && category.amount >= category.target * 0.85 && category.amount <= category.target * 1.05;
  const share = (category: typeof shown[number]) => (category.target > 0 ? category.amount / category.target : 0);
  const ranked = [...shown].sort((a, b) => Number(nothingToWatch(a)) - Number(nothingToWatch(b)) || share(b) - share(a) || b.amount - a.amount);
  const listed = showAll ? ranked : ranked.slice(0, 5);

  const ignored = preferences.notRegular || [];
  const setRegular = async (id: string, regular: boolean) => {
    setError("");
    try { await updatePreferences({ notRegular: regular ? ignored.filter((item) => item !== id) : [...new Set([...ignored, id])] }); setOpenDue(null); }
    catch { setError("That was not saved. Please try again."); }
  };
  // Earlier versions let someone leave categories out of the totals. Say once that they count now.
  const leftOutBefore = preferences.coreNoticeRead ? [] : ledger.categories.filter((category) => category.flow === "spent" && preferences.coreExcludedCategories?.some((name) => categoryKey(name) === category.key));

  const listedDue = showAllDue ? due : due.slice(0, 4);
  const billsToCome = due.filter((item) => item.flow === "spent").reduce((total, item) => total + item.amount, 0);
  const { expected } = forecast; const budgetGap = spendable ? spendable.budget - expected.spent : 0;

  const row = (category: typeof shown[number]) => {
    const left = category.target - category.amount;
    return (
      <li key={category.key}>
        <Link to={entriesLink({ flow: "spent", category: category.name, ...range })} className="-mx-2 block min-h-[52px] rounded-lg px-2 py-2.5 hover:bg-[var(--app-ghost)]">
          <span className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate font-semibold">{category.name}</span>
            <span className="shrink-0 tabular-nums">{money(category.amount)}{category.target > 0 && <span className="text-fintech-muted"> of {whole(category.target)}</span>}</span>
          </span>
          {category.target > 0 && <Bar percent={(category.amount / category.target) * 100} over={left < 0} />}
          {category.target > 0 && left < 0 && <span className="mt-1 block text-[13px] text-fintech-danger">{money(-left)} over</span>}
        </Link>
      </li>
    );
  };

  return (
    <div className="mx-auto grid max-w-5xl gap-4 lg:grid-cols-2 lg:grid-rows-[auto_auto_1fr] lg:items-start">
      {leftOutBefore.length > 0 && (
        <section aria-label="What changed" className={`${panel} flex flex-wrap items-center justify-between gap-x-4 px-4 py-2 text-sm lg:col-span-2`}>
          <p className="min-w-0 flex-1 py-1">{listNames(leftOutBefore.map((category) => category.name))}, which you left out of some totals before, now {leftOutBefore.length === 1 ? "counts" : "count"} as spending. <Link to="/settings/categories" className="font-semibold text-fintech-accent">Change what counts</Link></p>
          <button onClick={() => void updatePreferences({ coreNoticeRead: true }).catch(() => setError("That was not saved. Please try again."))} className={textButton}>Got it</button>
        </section>
      )}
      <section className={`${panel} px-4 pb-3 pt-4 lg:col-span-2`}>
        <h2 className="text-sm font-semibold text-fintech-muted">How much can I still spend this month?</h2>
        {answer ? <>
          <p className={`mt-1 text-[1.75rem] font-bold leading-tight tracking-tight tabular-nums ${answer.bad ? "text-fintech-danger" : ""}`}>{answer.value}</p>
          <p className="mt-1 text-sm leading-relaxed text-fintech-muted">{answer.detail}</p>
        </> : <>
          <p className="mt-1 text-lg font-bold">Set a monthly budget to see this</p>
          <button onClick={() => navigate("/settings/categories")} className={textButton}>Set budgets for your categories</button>
        </>}
        <div className="mt-3 border-t border-[var(--app-border)] pt-1"><Equation totals={totals} range={range} money={whole} isRunning /></div>
        {forecast.known && <p className="border-t border-[var(--app-border)] pt-3 text-base">Expected at month end: <strong className="whitespace-nowrap tabular-nums">{expected.leftOver < 0 ? `${whole(-expected.leftOver)} short` : `${whole(expected.leftOver)} left over`}</strong></p>}
      </section>

      <Section title="What needs attention?">
        {attention.length === 0 ? <p className="pt-1 text-sm text-fintech-muted">Nothing right now.</p> : (
          <ul className="mt-1 divide-y divide-[var(--app-border)]">
            {attention.map((item) => (
              <li key={item.id}>
                <Link to={entriesLink(item.filter)} className={linkRow}>
                  <span className="min-w-0 flex-1"><span className={`block text-sm font-semibold ${item.tone === "problem" ? "text-fintech-danger" : ""}`}>{item.title}</span><span className="block text-[13px] text-fintech-muted">{item.cause}</span></span>
                  <ChevronRight size={18} className="shrink-0 text-fintech-muted" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <div className="lg:col-start-2 lg:row-span-2"><Section title="What’s coming up?">
        {due.length === 0 ? <p className="pt-1 text-sm text-fintech-muted">No more regular bills or income this month.</p> : (
          <ul className="mt-1">
            {listedDue.map((item) => {
              const key = `${item.id}-${item.date}-${item.amount}`; const isOpen = openDue === key;
              const when = item.date < today ? `expected ${shortDate(item.date)}` : item.date === today ? "today" : shortDate(item.date);
              const text = <><span className="min-w-0 flex-1"><span className="block truncate font-medium">{item.name}</span><span className="block text-[13px] text-fintech-muted">{when}{item.guess ? ", a guess" : ""}</span></span><span className="shrink-0 tabular-nums">{item.flow === "made" ? "+" : ""}{whole(item.amount)}</span></>;
              return (
                <li key={key} className="text-sm">
                  {item.guess ? <button onClick={() => setOpenDue(isOpen ? null : key)} aria-expanded={isOpen} className="flex min-h-12 w-full items-center gap-3 py-1 text-left">{text}{isOpen ? <ChevronUp size={16} className="shrink-0 text-fintech-muted" /> : <ChevronDown size={16} className="shrink-0 text-fintech-muted" />}</button> : <div className="flex min-h-12 items-center gap-3 py-1 pr-7">{text}</div>}
                  {isOpen && <div className="pb-2 text-[13px] text-fintech-muted">
                    <p>Seen in your earlier entries around the same time and amount.</p>
                    <div className="flex flex-wrap gap-x-5"><Link to={entriesLink({ flow: item.flow, shop: item.name })} className={`${textButton} flex min-h-11 items-center`}>See the entries</Link><button onClick={() => void setRegular(item.id, false)} className={textButton}>{item.flow === "made" ? "Not regular income" : "Not a regular bill"}</button></div>
                  </div>}
                </li>
              );
            })}
            {due.length > 4 && <li><button onClick={() => setShowAllDue(!showAllDue)} className={textButton}>{showAllDue ? "Show fewer" : `Show all ${due.length}`}</button></li>}
          </ul>
        )}
        {ignored.length > 0 && <div className="text-[13px] text-fintech-muted">
          <button onClick={() => setShowIgnored(!showIgnored)} aria-expanded={showIgnored} className="font-semibold">{plural(ignored.length, "item")} marked as not regular</button>
          {showIgnored && <ul>{ignored.map((id) => <li key={id} className="flex items-center justify-between gap-3"><span className="min-w-0 truncate">{ledger.entries.findLast((entry) => patternId(entry) === id)?.name || id.split("|")[1]}</span><button onClick={() => void setRegular(id, true)} className={`${textButton} shrink-0`}>Expect again</button></li>)}</ul>}
        </div>}
        {error && <p role="alert" className="text-[13px] text-fintech-danger">{error}</p>}
        <div className="mt-2 border-t border-[var(--app-border)] pt-3 text-sm leading-relaxed">
          {forecast.known ? <>
            <p>By month end you will have spent about <strong className="tabular-nums">{whole(expected.spent)}</strong>{spendable && <>, <span className={budgetGap < 0 ? "font-semibold text-fintech-danger" : ""}>{whole(Math.abs(budgetGap))} {budgetGap < 0 ? "over" : "under"} budget</span></>}.</p>
            <p className="mt-1 text-[13px] text-fintech-muted">{whole(totals.spent)} so far + {whole(billsToCome)} in bills to come + {whole(Math.round(expected.spent) - Math.round(totals.spent) - Math.round(billsToCome))} of everyday spending, based on your last {forecast.fullMonths} full months.</p>
          </> : <p className="text-fintech-muted">A month-end estimate needs two full months of entries. You have {forecast.fullMonths === 0 ? "none" : "one"} so far.</p>}
        </div>
      </Section></div>

      {shown.length > 0 && (
        <Section title="Categories" action={<Link to="/settings/categories" className="flex min-h-11 items-center text-sm font-semibold text-fintech-accent">Change budgets</Link>}>
          <ul>{listed.map(row)}</ul>
          {ranked.length > 5 && <button onClick={() => setShowAll(!showAll)} aria-expanded={showAll} className={`${textButton} inline-flex items-center gap-1`}>{showAll ? "Show fewer" : `Show all ${ranked.length}`} {showAll ? <ChevronUp size={16} /> : <ChevronDown size={16} />}</button>}
        </Section>
      )}
    </div>
  );
};
