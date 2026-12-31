import type { SetAside } from "../../src/types";
/** An invented plan: insurance of 1,140 on March 3, accepted in December. */
export const insurance = (change: Partial<SetAside> = {}): SetAside => ({ id: "ins", updated: "2026-12-01T00:00:00Z", name: "Northline Insurance", category: "Insurance", kind: "bill", shops: ["northline insurance"], amount: 1140, due: "2027-03-03", every: 12, start: "2026-12", ...change });
export const trip = (change: Partial<SetAside> = {}): SetAside => ({ id: "trip", updated: "2026-12-01T00:00:00Z", name: "Summer trip", category: "Travel", kind: "purchases", amount: 2000, due: "2027-07-10", every: 12, start: "2027-02", ...change });
export const laptop = (change: Partial<SetAside> = {}): SetAside => ({ id: "laptop", updated: "2026-12-01T00:00:00Z", name: "New laptop", category: "", kind: "goal", amount: 2400, due: "2027-11-01", every: 0, start: "2026-12", ...change });
