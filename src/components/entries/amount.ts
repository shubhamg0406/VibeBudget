/** "1,500", "12,50", "1.234,56" and "1,00,000" as numbers. Null when it is not clear what is meant. */
const readNumber = (text: string): number | null => {
  const comma = text.lastIndexOf(","); const dot = text.lastIndexOf(".");
  let plain = text;
  if (comma >= 0 && dot >= 0) plain = comma > dot ? text.replace(/\./g, "").replace(",", ".") : text.replace(/,/g, "");
  else if (comma >= 0) plain = /^\d{1,3}(,\d{2,3})*,\d{3}$/.test(text) ? text.replace(/,/g, "") : text.replace(",", ".");
  else if (/^\d{1,3}(\.\d{3}){2,}$/.test(text)) plain = text.replace(/\./g, "");
  return /^(\d+\.?\d*|\.\d+)$/.test(plain) ? Number(plain) : null;
};

/** Reads an amount, which may be a small sum such as "=100+20" or "18(1.12)". Rounded to cents. */
export const evaluateAmount = (input: string): number | null => {
  const text = input.replace(/^\s*=/, "").replace(/[\s$€£₹¥]/g, "").replace(/−/g, "-").replace(/×/g, "*").replace(/÷/g, "/");
  const tokens = text.match(/[\d.,]+|[-+*/()]/g) || [];
  if (!text || tokens.join("") !== text) return null;
  let at = 0; let failed = false;
  const fail = () => { failed = true; return 0; };
  const factor = (): number => {
    const token = tokens[at++];
    if (token === "-") return -factor();
    if (token === "+") return factor();
    if (token === "(") { const value = sum(); return tokens[at++] === ")" ? value : fail(); }
    const value = token === undefined ? null : readNumber(token);
    return value === null ? fail() : value;
  };
  const product = (): number => {
    let value = factor();
    while (!failed && at < tokens.length && !["+", "-", ")"].includes(tokens[at])) {
      if (tokens[at] === "/") { at++; value /= factor(); }
      // "18(1.12)" means times.
      else { if (tokens[at] === "*") at++; value *= factor(); }
    }
    return value;
  };
  const sum = (): number => {
    let value = product();
    while (!failed && (tokens[at] === "+" || tokens[at] === "-")) value += tokens[at++] === "+" ? product() : -product();
    return value;
  };
  const result = sum();
  if (failed || at < tokens.length || !Number.isFinite(result)) return null;
  return (Math.sign(result) * Math.round((Math.abs(result) + Number.EPSILON) * 100)) / 100 || 0;
};
