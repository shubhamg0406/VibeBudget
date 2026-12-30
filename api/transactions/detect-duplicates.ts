import type { Transaction } from "../../src/types.js";
import { authenticatedRoute, HttpError } from "../../src/server/http.js";
import { detectDuplicateGroups } from "../../src/utils/duplicateDetection.js";

export default authenticatedRoute("POST", "Failed to detect duplicates.", (req, res) => {
  const transactions = req.body?.transactions;
  if (!Array.isArray(transactions)) throw new HttpError(400, "transactions must be an array.");
  const groups = detectDuplicateGroups(transactions as Transaction[]);
  return res.json({ groups, totalGroups: groups.length });
});
