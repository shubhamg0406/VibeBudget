import React, { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, ChevronUp } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { useMoney } from "../hooks/useMoney";
import { getTodayStr } from "../utils/dateUtils";
import { compareCategories, dueThisMonth, entriesLink, findPatterns, forecastMonth, monthRange, needsAttention, shortDate, stillToSpend, totalsIn } from "../utils/money";
import { GettingStartedChecklist } from "./GettingStartedChecklist";
import { Bar, Equation, panel, plural, Section } from "./money/parts";

const linkRow = "-mx-2 flex min-h-[52px] items-center gap-3 rounded-lg px-2 py-2 hover:bg-[var(--app-ghost)]";
const textButton = "text-sm font-semibold text-fintech-accent";

/** Three questions: how much can I still spend, what needs attention, and what is coming up. */
export const Home: React.FC = () => {
  const { ledger, money } = useMoney();
  const navigate = useNavigate();
  const [showAllDue, setShowAllDue] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const today = getTodayStr(); const month = today.slice(0, 7); const range = monthRange(month);
  const data = useMemo(() => {
    const patterns = findPatterns(ledger, month); const due = dueThisMonth(ledger, today, patterns);
    return { totals: totalsIn(ledger, range), due, spendable: stillToSpend(ledger, today, due), attention: needsAttention(ledger, today, patterns), forecast: forecastMonth(ledger, today), categories: compareCategories(ledger, range, "spent", []) };
  }, [ledger, today]);
  const { totals, due, spendable, attention, forecast, categories } = data;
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
    : over > 0 ? { value: `${money(over)} over budget`, bad: true, detail: `You spent ${money(spendable.spent)} of a ${whole(spendable.budget)} budget.${spendable.billsDue > 0 ? ` Bills of ${whole(spendable.billsDue)} are still to come.` : ""}` }
      : spendable.left < 0 ? { value: "Nothing left to spend", bad: true, detail: `${money(spendable.budget - spendable.spent)} of your ${whole(spendable.budget)} budget is left, but bills of ${whole(spendable.billsDue)} are still to come. That is ${money(-spendable.left)} too much.` }
        : { value: money(spendable.left), bad: false, detail: `${whole(spendable.perDay)} a day for ${plural(spendable.daysLeft, "day")}, today included.${spendable.billsDue > 0 ? ` ${whole(spendable.billsDue)} is set aside for bills still to come.` : ""}` };

  const shown = categories.filter((category) => category.target > 0 || Math.abs(category.amount) >= 0.005);
  const planned = (key: string) => due.filter((item) => item.flow === "spent" && item.category.trim().toLowerCase() === key).reduce((total, item) => total + item.amount, 0);
  const billShare = new Map(shown.map((category) => [category.key, planned(category.key)]));
  // Over its budget, or most of it gone with nothing planned to use the rest. A paid rent is neither.
  const looksOver = (category: typeof shown[number]) => category.target > 0 && category.amount + (billShare.get(category.key) || 0) > category.target * 1.05;
  const isNearly = (category: typeof shown[number]) => category.count > 1 && category.target > 0 && category.amount >= category.target * 0.85 && category.amount < category.target * 0.995;
  const isAbove = (category: typeof shown[number]) => attention.some((item) => item.id === `category:${category.key}`);
  const look = shown.filter((category) => !isAbove(category) && (looksOver(category) || isNearly(category))).sort((a, b) => b.amount / b.target - a.amount / a.target);
  const rest = shown.filter((category) => !look.includes(category));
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
          {category.target > 0 && (left < 0 || look.includes(category)) && <span className={`mt-1 block text-[13px] ${left < 0 ? "text-fintech-danger" : "text-fintech-muted"}`}>{left < 0 ? `${money(-left)} over` : `${money(left)} left`}</span>}
        </Link>
      </li>
    );
  };

  return (
    <div className="mx-auto grid max-w-5xl gap-4 lg:grid-cols-2 lg:items-start">
      <section className={`${panel} px-4 pb-2 pt-4 lg:col-span-2`}>
        <h2 className="text-sm font-semibold text-fintech-muted">How much can I still spend this month?</h2>
        {answer ? <>
          <p className={`mt-1 text-[1.75rem] font-bold leading-tight tracking-tight tabular-nums ${answer.bad ? "text-fintech-danger" : ""}`}>{answer.value}</p>
          <p className="mt-1 text-sm leading-relaxed text-fintech-muted">{answer.detail}</p>
        </> : <>
          <p className="mt-1 text-lg font-bold">Set a monthly budget to see this</p>
          <button onClick={() => navigate("/settings/categories")} className={textButton}>Set budgets for your categories</button>
        </>}
        <div className="mt-3 border-t border-[var(--app-border)] pt-1"><Equation totals={totals} range={range} money={money} isRunning /></div>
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

      <Section title="What’s coming up?">
        {due.length === 0 ? <p className="pt-1 text-sm text-fintech-muted">No more regular bills or income this month.</p> : (
          <ul className="mt-1">
            {listedDue.map((item) => (
              <li key={`${item.name}-${item.date}-${item.amount}`} className="flex min-h-9 items-baseline justify-between gap-3 py-1.5 text-sm">
                <span className="min-w-0"><span className="font-medium">{item.name}</span> <span className="text-[13px] text-fintech-muted">{item.date < today ? `expected ${shortDate(item.date)}` : item.date === today ? "today" : shortDate(item.date)}</span></span>
                <span className="shrink-0 tabular-nums">{item.flow === "made" ? "+" : ""}{money(item.amount)}</span>
              </li>
            ))}
            {due.length > 4 && <li><button onClick={() => setShowAllDue(!showAllDue)} className={textButton}>{showAllDue ? "Show fewer" : `Show all ${due.length}`}</button></li>}
          </ul>
        )}
        <div className="mt-2 border-t border-[var(--app-border)] pt-3 text-sm leading-relaxed">
          {forecast.known ? <>
            <p>By month end you will have spent about <strong className="tabular-nums">{whole(expected.spent)}</strong>{spendable && <>, <span className={budgetGap < 0 ? "font-semibold text-fintech-danger" : ""}>{whole(Math.abs(budgetGap))} {budgetGap < 0 ? "over" : "under"} budget</span></>}, with about <strong className="tabular-nums">{whole(expected.leftOver)}</strong> left over.</p>
            <p className="mt-1 text-[13px] text-fintech-muted">{whole(totals.spent)} so far + {whole(billsToCome)} in bills to come + {whole(Math.round(expected.spent) - Math.round(totals.spent) - Math.round(billsToCome))} of everyday spending, based on your last {forecast.fullMonths} full months.</p>
          </> : <p className="text-fintech-muted">A month-end estimate needs two full months of entries. You have {forecast.fullMonths === 0 ? "none" : "one"} so far.</p>}
        </div>
      </Section>

      {shown.length > 0 && (
        <div className="lg:col-span-2">
          <Section title="Categories" note={shown.some(isAbove) ? (look.length === 0 ? "The others are within budget." : undefined) : look.length === 0 && spendable ? "All within budget." : undefined} action={<Link to="/settings/categories" className="flex min-h-11 items-center text-sm font-semibold text-fintech-accent">Change budgets</Link>}>
            <ul className="grid gap-x-8 lg:grid-cols-2">{look.map(row)}{showAll && rest.map(row)}</ul>
            {rest.length > 0 && <button onClick={() => setShowAll(!showAll)} aria-expanded={showAll} className={`${textButton} inline-flex items-center gap-1`}>{showAll ? "Show fewer" : look.length > 0 ? `Show ${rest.length} more` : `Show all ${rest.length}`} {showAll ? <ChevronUp size={16} /> : <ChevronDown size={16} />}</button>}
          </Section>
        </div>
      )}
    </div>
  );
};
