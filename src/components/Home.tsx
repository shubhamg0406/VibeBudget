import React, { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, ChevronUp } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { useFirebase } from "../contexts/FirebaseContext";
import { useMoney } from "../hooks/useMoney";
import { getTodayStr } from "../utils/dateUtils";
import { categoryKey } from "../utils/categoryKinds";
import { type Flow, compareCategories, dueThisMonth, entriesLink, findPatterns, forecastMonth, investedTooMuch, monthRange, needsAttention, patternId, setAsideFor, settledCategories, shortDate, spendingByDay, stillToSpend, suggestBudgets, totalsIn, usualSpending } from "../utils/money";
import { setAsideNow, type GivenBackReason } from "../utils/setAside";
import { GettingStartedChecklist } from "./GettingStartedChecklist";
import { Bar, panel, plural, Section, SplitBar } from "./money/parts";
import { SpendingChart } from "./money/SpendingChart";
import { CategoryIcon, categoryLook } from "./common/CategoryIcon";
import { SuggestBudgets } from "./SuggestBudgets";

const rowClass = "flex min-h-[52px] items-center gap-3 px-4 py-2.5";
const textButton = "font-semibold text-fintech-accent";
const GIVEN_BACK: Record<GivenBackReason, string> = { off: "turned off", less: "it cost less", skipped: "not this time", unused: "not all used", taken: "taken out" };

const listNames = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

/** Written as in Entries: money that comes in or back has a plus and is green. */
const LatestAmount: React.FC<{ flow: Flow; amount: number; money: (value: number) => string }> = ({ flow, amount, money }) => {
  const comesIn = flow === "made" ? amount >= 0 : amount < 0;
  return <span className={`shrink-0 font-semibold ${flow === "invested" ? "text-[var(--app-invested)]" : comesIn ? "text-fintech-success" : ""}`}>{comesIn ? "+" : flow === "made" ? "-" : ""}{money(Math.abs(amount))}</span>;
};

/** Three questions: how much can I still spend, what needs a look, and what is coming up. */
export const Home: React.FC = () => {
  const { ledger, money } = useMoney();
  const navigate = useNavigate();
  const { preferences, updatePreferences } = useFirebase();
  const [openDue, setOpenDue] = useState<string | null>(null); const [showIgnored, setShowIgnored] = useState(false); const [error, setError] = useState("");
  const [isSuggesting, setIsSuggesting] = useState(false); const [savedBudgets, setSavedBudgets] = useState(0);
  const [showAllDue, setShowAllDue] = useState(false);
  const [riseError, setRiseError] = useState("");
  const [showAll, setShowAll] = useState(false);
  const today = getTodayStr(); const month = today.slice(0, 7); const range = monthRange(month);
  const data = useMemo(() => {
    const patterns = findPatterns(ledger, month); const due = dueThisMonth(ledger, today, patterns);
    const spendable = stillToSpend(ledger, today, due); const usual = usualSpending(ledger, today);
    // With budgets for some categories only, the lines are about those too, or they would not match the budget.
    const showsBudget = spendable !== null && !usual?.isMostlyWithoutBudget; const onlyBudgeted = showsBudget && spendable.isPartial;
    return { totals: totalsIn(ledger, range), due, spendable, usual, showsBudget, onlyBudgeted, chart: spendingByDay(ledger, today, onlyBudgeted), suggestions: suggestBudgets(ledger, today), attention: needsAttention(ledger, today, patterns), forecast: forecastMonth(ledger, today), settled: settledCategories(ledger, today, patterns), categories: compareCategories(ledger, range, "spent", []) };
  }, [ledger, today]);
  const { totals, due, spendable, usual, showsBudget, onlyBudgeted, chart, suggestions, attention, forecast, categories, settled } = data;
  const whole = (value: number) => money(value, 0);

  if (ledger.entries.length === 0) return (
    <div className="space-y-4">
      <section className="plum-panel px-5 py-7 sm:px-8 sm:py-10">
        <h2 className="text-3xl font-semibold">Nothing here yet</h2>
        <p className="mt-2 max-w-xl text-fintech-muted">Add what you made and what you spent. This page then shows how much you can still spend this month.</p>
        <button onClick={() => navigate("/transactions")} className="panel-button mt-5">Add your first entry</button>
      </section>
      <GettingStartedChecklist onNavigate={(_view, section) => navigate(`/settings/${section}`)} />
    </div>
  );

  // What was set aside before pays for its cost, so that part is not over the budget.
  const plan = setAsideNow(ledger, today); const over = spendable ? spendable.spent - spendable.used - spendable.budget : 0;
  // With budgets for only some categories, say which spending they are about.
  const scope = !spendable?.isPartial ? "" : spendable.categories === 1 ? "in the one category with a budget" : `in the ${spendable.categories} categories with a budget`;
  const inScope = scope && ` ${scope}`;
  const elsewhere = spendable && Math.abs(spendable.elsewhere) >= 0.5 ? `${whole(spendable.elsewhere)} spent in categories without a budget.` : "";
  // Budgets for less than half of the usual spending say little about the month, so its spending comes first.
  const aboveUsual = usual ? totals.spent - usual.byNow : 0;
  const answer = usual && (usual.isMostlyWithoutBudget || !spendable) ? {
    label: "Spent so far", value: whole(totals.spent), bad: false,
    detail: `${Math.abs(aboveUsual) < Math.max(ledger.minimum, usual.byNow * 0.05) ? "About as much as usual by this day" : `${whole(Math.abs(aboveUsual))} ${aboveUsual > 0 ? "more" : "less"} than usual by this day`}`,
    fewBudgets: true,
  } : !spendable ? null
    : over > 0 ? { label: "Over your budget", value: whole(over), bad: true, detail: `You spent ${whole(spendable.spent - spendable.used)} of a ${whole(spendable.budget)} budget${inScope}.${spendable.billsDue > 0 ? ` Bills of ${whole(spendable.billsDue)} are still to come.` : ""}` }
      : spendable.left < 0 && spendable.setAside >= 0.5 ? { label: "Left to spend", value: whole(spendable.left), bad: true, detail: `You set aside ${whole(spendable.setAside)} this month. ${spendable.left + spendable.setAside >= 0 ? `Without that, ${whole(spendable.left + spendable.setAside)} would be left` : `Without that it would still be ${whole(spendable.left + spendable.setAside)}`}${inScope}.${spendable.billsDue > 0 ? ` Bills of ${whole(spendable.billsDue)} are still to come.` : ""}` }
      : spendable.left < 0 ? { label: "Left to spend", value: "Nothing", bad: true, detail: `${whole(-over)} of your ${whole(spendable.budget)} budget${inScope} is left, but bills of ${whole(spendable.billsDue)} are still to come. That is ${whole(-spendable.left)} too much.` }
        : { label: "Left to spend", value: whole(spendable.left), bad: false, detail: `${scope ? `For the ${spendable.categories === 1 ? "one category" : `${spendable.categories} categories`} with a budget, about` : "About"} ${whole(spendable.perDay)} a day for ${spendable.daysLeft === 1 ? "today" : `the next ${spendable.daysLeft} days`}.${spendable.billsDue > 0 ? ` ${whole(spendable.billsDue)} is kept for bills still to come.` : ""}` };

  // What the budgets say, when the panel leads with something else, and what they leave out.
  const budgetNote = !spendable ? undefined : answer && "fewBudgets" in answer
    ? <span className={over > 0 ? "font-semibold text-fintech-danger" : ""}>{whole(Math.abs(over))} {over > 0 ? "over" : "left"}{inScope}</span>
    : elsewhere || undefined;
  const fewBudgets = answer !== null && "fewBudgets" in answer; const isBrief = fewBudgets || investedTooMuch(totals);

  const shown = categories.filter((category) => category.target > 0 || Math.abs(category.amount) >= 0.005);
  // Closest to its budget first. A category with nothing but bills that came as planned, such as rent, needs no watching.
  const nothingToWatch = (category: typeof shown[number]) => settled.has(category.key) && category.amount >= category.target * 0.85 && category.amount <= category.target * 1.05;
  const planned = new Map(shown.map((category) => [category.key, setAsideFor(ledger, category.key, range)])); const own = (category: typeof shown[number]) => category.amount - (planned.get(category.key) || 0);
  const share = (category: typeof shown[number]) => (category.target > 0 ? own(category) / category.target : 0);
  const ranked = [...shown].sort((a, b) => Number(nothingToWatch(a)) - Number(nothingToWatch(b)) || share(b) - share(a) || b.amount - a.amount);
  const listed = showAll ? ranked : ranked.slice(0, 6);

  const ignored = preferences.notRegular || [];
  const setRegular = async (id: string, regular: boolean) => {
    setError("");
    try { await updatePreferences({ notRegular: regular ? ignored.filter((item) => item !== id) : [...new Set([...ignored, id])] }); setOpenDue(null); }
    catch { setError("That was not saved. Please try again."); }
  };
  const hideRise = async ({ id, from }: { id: string; from: string }) => {
    setRiseError("");
    try { await updatePreferences({ priceRisesSeen: { ...preferences.priceRisesSeen, [id]: from } }); } catch { setRiseError("That was not saved. Please try again."); }
  };
  const hideGoal = async (id: string) => {
    setRiseError("");
    try { await updatePreferences({ setAside: (preferences.setAside || []).map((item) => (item?.id === id ? { ...item, reachedSeen: true, updated: new Date().toISOString() } : item)) }); } catch { setRiseError("That was not saved. Please try again."); }
  };
  // Earlier versions let someone leave categories out of the totals. Say once that they count now.
  const leftOutBefore = preferences.coreNoticeRead ? [] : ledger.categories.filter((category) => category.flow === "spent" && preferences.coreExcludedCategories?.some((name) => categoryKey(name) === category.key));

  const listedDue = showAllDue ? due : due.slice(0, 4);
  const billsToCome = due.filter((item) => item.flow === "spent").reduce((total, item) => total + item.amount, 0);
  const { expected } = forecast;
  // The month end is worth a line only when it differs from today.
  const showsMonthEnd = forecast.known && !isBrief && Math.abs(expected.leftOver - totals.leftOver) >= Math.max(ledger.minimum, Math.abs(expected.made) * 0.05);
  const budgetGap = spendable ? spendable.budget - forecast.expectedInBudget : 0;

  const everydayToCome = Math.round(expected.spent) - Math.round(totals.spent) - Math.round(billsToCome);
  const stillExpected = [`${whole(totals.spent)} so far`, ...(Math.round(billsToCome) > 0 ? [`${whole(billsToCome)} in bills to come`] : []), ...(everydayToCome > 0 ? [`${whole(everydayToCome)} of everyday spending`] : [])];

  const latest = ledger.entries.slice(-6).reverse();

  const row = (category: typeof shown[number]) => {
    const left = category.target - own(category); const isOver = category.target > 0 && left < 0;
    return (
      <li key={category.key}>
        <Link to={entriesLink({ flow: "spent", category: category.name, ...range })} className="flex min-h-[60px] items-center gap-3 px-4 py-2 hover:bg-[var(--app-hover)]">
          <CategoryIcon name={category.name} />
          <span className="min-w-0 flex-1">
            <span data-name className="block truncate font-medium">{category.name}</span>
            {category.target > 0 && <span className="mt-1.5 block"><Bar percent={(own(category) / category.target) * 100} over={isOver} color={categoryLook(category.name).ink} /></span>}
            {(planned.get(category.key) || 0) >= 0.5 && <span className="mt-1 block text-sm text-fintech-muted">{whole(planned.get(category.key)!)} was set aside before</span>}
          </span>
          <span className="shrink-0 text-right leading-snug">
            <span className={`block font-semibold ${isOver ? "text-fintech-danger" : ""}`}>{whole(category.amount)}</span>
            {category.target > 0 && <span className="block text-sm text-fintech-muted">{isOver && Math.round(-left) > 0 ? `${whole(-left)} over ${whole(category.target)}` : `of ${whole(category.target)}`}</span>}
          </span>
        </Link>
      </li>
    );
  };

  return (
    <div className="space-y-4">
      {leftOutBefore.length > 0 && (
        <section aria-label="What changed" className={`${panel} flex flex-wrap items-center justify-between gap-x-4 px-4 py-2 text-sm`}>
          <p className="min-w-0 flex-1 py-1">{listNames(leftOutBefore.map((category) => category.name))}, which you left out of some totals before, now {leftOutBefore.length === 1 ? "counts" : "count"} as spending. <Link to="/settings/categories" className="font-semibold text-fintech-accent">Change what counts</Link></p>
          <button onClick={() => void updatePreferences({ coreNoticeRead: true }).catch(() => setError("That was not saved. Please try again."))} className={textButton}>Got it</button>
        </section>
      )}
      <section className="plum-panel grid gap-x-10 gap-y-7 px-4 py-5 sm:px-6 lg:grid-cols-[minmax(0,330px)_minmax(0,1fr)] lg:py-6">
        <div className="min-w-0">
        <h2 className="font-sans text-sm font-normal tracking-normal text-fintech-muted">{answer ? answer.label : "Left to spend"}</h2>
        {answer ? <>
          <p className={`font-display my-1 font-semibold leading-none tracking-tight ${answer.value.length > 9 ? "text-[2.5rem]" : "text-[3.5rem] sm:text-6xl"} ${answer.bad ? "text-fintech-danger" : ""}`}>{answer.value}</p>
          <p className="text-sm text-fintech-muted">{answer.detail}</p>
        </> : <>
          <p className="text-xl font-bold">Set a monthly budget to see this</p>
          <button onClick={() => navigate("/settings/categories")} className={textButton}>Set budgets for your categories</button>
        </>}
        {plan.costs.length > 0 && (plan.setAside > 0 || plan.givenBack > 0 || plan.used > 0 || plan.reserved > 0) && <div className="mt-2 text-sm">
          <Link to="/reports/set-aside" className={`${textButton} flex min-h-11 items-center gap-1`}><span>{plan.setAside > 0 ? `${whole(plan.setAside)} set aside this month` : plan.reserved > 0 ? `${whole(plan.reserved)} set aside in all` : "Money set aside"}</span><ChevronRight aria-hidden size={16} className="shrink-0" /></Link>
          {plan.setAside > 0 && (fewBudgets || !answer || over > 0) && <p className="text-fintech-muted">Not taken off the number above.</p>}
          {spendable && spendable.used >= 0.5 && !fewBudgets && <p className="text-fintech-muted">{whole(spendable.used)} of your spending was set aside before.</p>}
          {plan.costs.filter((cost) => cost.givenBack >= 0.5).map((cost) => <p key={cost.id} className="text-fintech-muted">{whole(cost.givenBack)} came back from {cost.name}: {GIVEN_BACK[cost.reason!]}.</p>)}
        </div>}
        <div className="mt-5"><SplitBar totals={totals} range={range} money={whole} isRunning brief={isBrief} /></div>
        {fewBudgets && !isSuggesting && (suggestions.length > 0
          ? <button onClick={() => { setSavedBudgets(0); setIsSuggesting(true); }} className={`${textButton} text-left`}>Set budgets from what you usually spend</button>
          : <Link to="/settings/categories" className={`${textButton} flex min-h-11 items-center`}>Set budgets for your categories</Link>)}
        {showsMonthEnd && <p className="mt-2 text-sm">Expected at month end: <strong>{expected.leftOver < 0 ? expected.spent <= expected.made ? `${whole(-expected.leftOver)} more invested than was left` : `${whole(-expected.leftOver)} short` : `${whole(expected.leftOver)} left over`}</strong></p>}
        {savedBudgets > 0 && <p role="status" className="mt-2 text-sm font-semibold text-fintech-accent">{plural(savedBudgets, "budget")} saved.</p>}
        </div>
        {chart ? <SpendingChart key={month} data={chart} budget={showsBudget && spendable ? spendable.budget : null} scope={onlyBudgeted ? scope : ""} isTotalShown={fewBudgets} money={whole} />
          : <p className="self-center text-sm text-fintech-muted">Your spending shows here day by day, from the first entry of the month.</p>}
      </section>

      {isSuggesting && <SuggestBudgets suggestions={suggestions} money={whole} onClose={(saved) => { setSavedBudgets(saved); setIsSuggesting(false); }} />}

      {/* On a phone: what needs a look, categories, what comes, the latest. From 1280 px in three columns. */}
      <div className="grid items-start gap-4 md:grid-cols-2 md:grid-rows-[auto_1fr] xl:grid-cols-[1.25fr_1fr_1fr]">
        <Section title="Needs a look" className="md:col-start-2 xl:col-start-3">
          <div className="space-y-2 px-4 pb-4">
            {attention.length === 0 ? <p>Nothing right now.</p> : attention.map((item) => (
              <div key={item.id} className="flex items-center rounded-[14px] bg-[var(--app-accent-soft)]">
                <Link to={item.to || entriesLink(item.filter)} className="block min-w-0 flex-1 px-3.5 py-2.5 hover:underline">
                  <span className={`block font-semibold ${item.tone === "problem" ? "text-fintech-danger" : ""}`}>{item.title}</span><span className="block text-sm text-fintech-muted">{item.cause}</span>
                </Link>
                {item.goal && <button onClick={() => void hideGoal(item.goal!)} aria-label={`Got it: ${item.title}`} className={`${textButton} shrink-0 px-3.5 text-sm`}>Got it</button>}
                {item.rise && <button onClick={() => void hideRise(item.rise!)} aria-label={`Got it: ${item.title}`} className={`${textButton} shrink-0 px-3.5 text-sm`}>Got it</button>}
              </div>
            ))}
            {riseError && <p role="alert" className="text-sm text-fintech-danger">{riseError}</p>}
          </div>
        </Section>
        {shown.length > 0 && (
          <Section title="Categories" note={budgetNote} className="md:col-start-1 md:row-span-2 md:row-start-1" action={<Link to="/settings/categories" className={`${textButton} -my-1.5 flex min-h-11 items-center text-sm`}>Budgets</Link>}>
            <ul className="divide-y divide-[var(--app-border)]">{listed.map(row)}</ul>
            {ranked.length > 6 && <button onClick={() => setShowAll(!showAll)} aria-expanded={showAll} className={`${textButton} block min-h-12 w-full px-4 text-left`}>{showAll ? "Show fewer" : `Show all ${ranked.length}`}</button>}
          </Section>
        )}
          <Section title="Coming up" className="md:col-start-2 md:row-start-2 xl:col-start-3" action={<Link to="/reports/subscriptions" className={`${textButton} -my-1.5 flex min-h-11 items-center text-sm`}>All bills</Link>}>
            {due.length === 0 ? <p className={rowClass}>No more regular bills or income this month.</p> : (
              <ul className="divide-y divide-[var(--app-border)]">
                {listedDue.map((item) => {
                  const key = `${item.id}-${item.date}-${item.amount}`; const isOpen = openDue === key;
                  const when = item.date < today ? `expected ${shortDate(item.date)}` : item.date === today ? "today" : shortDate(item.date);
                  const text = <><CategoryIcon name={item.category} flow={item.flow} /><span className="min-w-0 flex-1"><span className="block truncate">{item.name}</span><span className="block text-sm text-fintech-muted">{when}{item.guess ? ", a guess" : ""}{item.covered ? item.covered >= item.amount ? ", already set aside" : `, ${whole(item.covered)} already set aside` : ""}</span></span><span className={`shrink-0 font-bold ${item.flow === "made" ? "text-fintech-success" : ""}`}>{item.flow === "made" ? "+" : ""}{whole(item.amount)}</span></>;
                  return (
                    <li key={key}>
                      {item.guess ? <button onClick={() => setOpenDue(isOpen ? null : key)} aria-expanded={isOpen} className={`${rowClass} w-full text-left hover:bg-[var(--app-panel-muted)]`}>{text}{isOpen ? <ChevronUp aria-hidden size={18} className="shrink-0 text-fintech-muted" /> : <ChevronDown aria-hidden size={18} className="shrink-0 text-fintech-muted" />}</button> : <div className={`${rowClass} pr-[46px]`}>{text}</div>}
                      {isOpen && <div className="px-4 pb-2 text-sm text-fintech-muted">
                        <p>Seen in your earlier entries around the same time and amount.</p>
                        <div className="flex flex-wrap gap-x-5"><Link to={entriesLink({ flow: item.flow, shop: item.name })} className={`${textButton} flex min-h-11 items-center`}>See the entries</Link><button onClick={() => void setRegular(item.id, false)} className={textButton}>{item.flow === "made" ? "Not regular income" : "Not a regular bill"}</button></div>
                      </div>}
                    </li>
                  );
                })}
              </ul>
            )}
            {due.length > 4 && <button onClick={() => setShowAllDue(!showAllDue)} className={`${textButton} block w-full px-4 text-left`}>{showAllDue ? "Show fewer" : `Show all ${due.length}`}</button>}
            {forecast.known ? (
              <div className="px-4 py-3">
                <p className="flex items-baseline justify-between gap-3"><span>Expected spending</span><strong>{whole(expected.spent)}</strong></p>
                <p className="text-sm text-fintech-muted">{spendable && <><span className={budgetGap < 0 ? "font-semibold text-fintech-danger" : ""}>{whole(Math.abs(budgetGap))} {budgetGap < 0 ? "over" : "under"} budget{inScope}.</span> </>}{listNames(stillExpected)}, based on your last {forecast.fullMonths} full months.</p>
              </div>
            ) : <p className="px-4 py-3 text-sm text-fintech-muted">A month-end estimate needs two full months of entries. You have {forecast.fullMonths === 0 ? "none" : "one"} so far.</p>}
            {(ignored.length > 0 || error) && <div className="px-4 pb-2 text-sm text-fintech-muted">
          {ignored.length > 0 && <div>
            <button onClick={() => setShowIgnored(!showIgnored)} aria-expanded={showIgnored} className="font-semibold">{plural(ignored.length, "item")} marked as not regular</button>
            {showIgnored && <ul>{ignored.map((id) => <li key={id} className="flex items-center justify-between gap-3"><span className="min-w-0 truncate">{ledger.entries.findLast((entry) => patternId(entry) === id)?.name || id.split("|")[1]}</span><button onClick={() => void setRegular(id, true)} className={`${textButton} shrink-0`}>Expect again</button></li>)}</ul>}
          </div>}
          {error && <p role="alert" className="text-sm text-fintech-danger">{error}</p>}
            </div>}
          </Section>

        <Section title="Latest entries" className="md:col-span-2 xl:col-span-1 xl:col-start-2 xl:row-span-2 xl:row-start-1" action={<Link to="/transactions" className={`${textButton} -my-1.5 flex min-h-11 items-center text-sm`}>All entries</Link>}>
          <ul className="divide-y divide-[var(--app-border)]">
            {latest.map((entry) => (
              <li key={`${entry.flow}-${entry.id}`}>
                <Link to={entriesLink({ flow: entry.flow, shop: entry.name, start: entry.date, end: entry.date })} className="flex min-h-[60px] items-center gap-3 px-4 py-2 hover:bg-[var(--app-hover)]">
                  <CategoryIcon name={entry.category} flow={entry.flow} />
                  <span className="min-w-0 flex-1"><span className="line-clamp-2 break-words font-medium leading-snug">{entry.name}</span><span className="block truncate text-sm text-fintech-muted">{shortDate(entry.date)}, {entry.category}{entry.flow === "spent" && entry.amount < 0 && ", refund"}</span></span>
                  <LatestAmount flow={entry.flow} amount={entry.amount} money={money} />
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      </div>
    </div>
  );
};
