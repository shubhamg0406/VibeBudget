import { getSupabaseAdmin, HttpError } from "./http.js";

export type AiFeature = "chat" | "ocr";

interface Rule { subject: string; bucket: string; windowSeconds: number; limit: number; message: string }

const MINUTE = 60;
const DAY = 86_400;

const envLimit = (name: string, fallback: number) => {
  const value = Number(process.env[name]);
  return Number.isInteger(value) && value >= 0 && process.env[name]?.trim() ? value : fallback;
};

const buildRules = (feature: AiFeature, userId: string, usesOwnKey: boolean): Rule[] => {
  const perMinute: Rule = {
    subject: userId, bucket: `${feature}:minute`, windowSeconds: MINUTE, limit: feature === "chat" ? 10 : 20,
    message: "Too many AI requests. Wait a minute and try again.",
  };
  // Requests on the user's own key cost the app owner nothing, so only bursts are limited.
  if (usesOwnKey) return [perMinute];
  const NAME = feature.toUpperCase();
  return [
    perMinute,
    {
      subject: userId, bucket: `${feature}:day`, windowSeconds: DAY,
      limit: envLimit(`AI_${NAME}_DAILY_LIMIT_PER_USER`, feature === "chat" ? 30 : 20),
      message: "You have reached today's free AI limit. Add your own key in Settings → AI assistant, or try again tomorrow.",
    },
    {
      subject: "global", bucket: `${feature}:day`, windowSeconds: DAY,
      limit: envLimit(`AI_${NAME}_DAILY_LIMIT_TOTAL`, 150),
      message: "The shared AI allowance is used up for today. Add your own key in Settings → AI assistant, or try again tomorrow.",
    },
  ];
};

// Used only until migration 005 is applied. Each server instance counts separately, so it
// slows abuse down but is not a hard cap.
const memoryCounters = new Map<string, { windowId: number; used: number }>();
const consumeInMemory = (rule: Rule, cost: number) => {
  const key = `${rule.subject}|${rule.bucket}`;
  const windowId = Math.floor(Date.now() / 1000 / rule.windowSeconds);
  const current = memoryCounters.get(key);
  const used = current?.windowId === windowId ? current.used : 0;
  if (used + cost > rule.limit) return false;
  memoryCounters.set(key, { windowId, used: used + cost });
  return true;
};
export const resetMemoryCounters = () => memoryCounters.clear();

/** Throws 429 when the caller, or the whole app, is over its AI allowance. */
export const enforceAiQuota = async (feature: AiFeature, userId: string, usesOwnKey: boolean, cost = 1): Promise<void> => {
  const admin = getSupabaseAdmin();
  for (const rule of buildRules(feature, userId, usesOwnKey)) {
    const { data, error } = await admin.rpc("consume_api_quota", {
      p_subject: rule.subject, p_bucket: rule.bucket, p_window_seconds: rule.windowSeconds, p_limit: rule.limit, p_cost: cost,
    });
    let allowed = data === true;
    if (error) {
      if (error.code !== "PGRST202") throw new HttpError(503, "AI usage limits are unavailable right now. Please try again.");
      console.warn("consume_api_quota is missing: apply supabase/migrations/005_api_usage_and_grants.sql. Using per-instance limits.");
      allowed = consumeInMemory(rule, cost);
    }
    if (!allowed) throw new HttpError(429, rule.message);
  }
};
