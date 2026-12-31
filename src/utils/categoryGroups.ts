/**
 * What a category is about, from its name. The icons use the group, and the page of subscriptions uses its nature:
 * a "bill" may differ from month to month and still be one, "everyday" shops are only visited often.
 */
type Nature = "bill" | "everyday";

// The first match wins, so the narrower words come first.
const GROUPS = [
  ["pets", /pet\b|pets|\bvet\b|\bdog|\bcat\b|\bcats\b/],
  ["groceries", /grocer|supermarket|\bfood\b/, "everyday"],
  ["eating", /eating|dining|restaurant|takeout|take-out|coffee|cafe|café|lunch|\bbars?\b/, "everyday"],
  ["phone", /phone|internet|mobile|wifi|wi-fi|telecom/, "bill"],
  ["subscription", /subscription|streaming|software|\btv\b/, "bill"],
  ["movies", /movie|cinema|concert|entertainment/],
  ["fun", /\bfun\b|hobb|leisure|party|games?\b/],
  ["childcare", /childcare|child care|daycare|day care|preschool/, "bill"],
  ["children", /child|\bkids?\b|baby|toys?\b/],
  ["education", /school|education|tuition|course|books?\b/],
  ["fuel", /\bfuel|petrol|gasoline|\bgas\b/, "everyday"],
  ["insurance", /insurance/, "bill"],
  ["car", /\bcars?\b|vehicle|parking|\bauto\b/],
  ["transport", /transport|transit|commut|\bbus\b|\btrains?\b|taxi|uber/],
  ["travel", /travel|holiday|vacation|flight|hotel|\btrips?\b/],
  ["utilities", /electric|hydro|water|utilit|heating|energy|power/, "bill"],
  ["housing", /\brent\b|mortgage|housing|\bhouse\b|strata|condo/, "bill"],
  ["home", /furnitur|household|\bhome\b|garden|maintenance|repair/],
  ["fitness", /gym|fitness|sport/, "bill"],
  ["health", /health|medical|doctor|\bdent|pharma|medicine/],
  ["beauty", /beauty|personal care|\bhair|cosmetic|salon|spa\b/],
  ["clothes", /cloth|shoes|fashion/],
  ["gifts", /gift|present/],
  ["donations", /donation|charity/],
  ["shopping", /shopping|amazon/],
  ["tax", /tax|government/],
  ["membership", /membership|\bdues\b/, "bill"],
  ["loans", /fees?\b|bank|interest|loan|debt|credit/, "bill"],
  ["bills", /bills?\b/, "bill"],
] as const satisfies ReadonlyArray<readonly [string, RegExp, Nature?]>;
export type CategoryGroup = (typeof GROUPS)[number][0];

const find = (name: string) => { const text = (name || "").toLowerCase(); return GROUPS.find(([, words]) => words.test(text)); };
/** Null for a name with none of these words. */
export const categoryGroup = (name: string): CategoryGroup | null => find(name)?.[0] ?? null;
export const categoryNature = (name: string): Nature | null => (find(name) as readonly [string, RegExp, Nature?] | undefined)?.[2] ?? null;
