import { authenticatedRoute, getSupabaseAdmin, HttpError } from "../../src/server/http.js";

const CHUNK_SIZE = 100;

export default authenticatedRoute("POST", "Failed to delete duplicate transactions.", async (req, res, user) => {
  const rawIds = req.body?.ids;
  if (!Array.isArray(rawIds) || rawIds.length === 0) throw new HttpError(400, "ids must be a non-empty array.");
  const ids = [...new Set(rawIds.map((id) => String(id).trim()).filter(Boolean))];
  if (ids.length === 0) throw new HttpError(400, "ids must include at least one valid id.");

  const admin = getSupabaseAdmin();
  const now = new Date().toISOString();
  for (let index = 0; index < ids.length; index += CHUNK_SIZE) {
    const { error } = await admin.from("transactions")
      .update({ deleted: true, updated_at: now })
      .eq("user_id", user.id)
      .in("id", ids.slice(index, index + CHUNK_SIZE));
    if (error) throw error;
  }
  return res.json({ success: true, deleted: ids.length });
});
