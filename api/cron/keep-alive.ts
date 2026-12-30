import crypto from "node:crypto";
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { getSupabaseAdmin } from "../../src/server/http.js";

const matches = (actual: string, expected: string) => {
  const digest = (value: string) => crypto.createHash("sha256").update(value).digest();
  return crypto.timingSafeEqual(digest(actual), digest(expected));
};

/**
 * Daily Vercel cron (see vercel.json). Supabase pauses free projects after 7 quiet days, so
 * this runs one small real query. Vercel sends CRON_SECRET as a Bearer token.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") return res.status(405).json({ ok: false });
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    console.error("keep-alive: CRON_SECRET is not set, so the database is NOT being kept awake.");
    return res.status(503).json({ ok: false });
  }
  if (!matches(req.headers.authorization || "", `Bearer ${secret}`)) return res.status(401).json({ ok: false });
  try {
    const { error } = await getSupabaseAdmin().from("users").select("id").limit(1);
    if (error) throw new Error(error.message);
    return res.status(200).json({ ok: true });
  } catch (error) {
    console.error("keep-alive: query failed:", error instanceof Error ? error.message : error);
    return res.status(500).json({ ok: false });
  }
}
