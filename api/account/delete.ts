import { authenticatedRoute, getSupabaseAdmin } from "../../src/server/http.js";

export default authenticatedRoute("DELETE", "Failed to delete account. Nothing else was changed; please try again.", async (_req, res, user) => {
  const admin = getSupabaseAdmin();
  // Child tables (transactions, income, categories, rules) are removed by ON DELETE CASCADE.
  // Stop here on failure: deleting the login first would strand the data with no owner.
  const { error: dataError } = await admin.from("users").delete().eq("id", user.id);
  if (dataError) throw dataError;
  // Best effort: the table only exists once migration 005 is applied, and rows expire in 3 days.
  await admin.from("api_usage").delete().eq("subject", user.id);

  const { error: authError } = await admin.auth.admin.deleteUser(user.id);
  if (authError) throw authError;
  return res.json({ success: true });
});
