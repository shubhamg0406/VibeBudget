import type { AiProviderConfig } from "../types";
import { HttpError } from "./http.js";

export interface ServerAiKey { apiKey?: string; model?: string }

const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";

export interface ResolvedAiConfig { config: AiProviderConfig; usesOwnKey: boolean }

/** Uses the caller's own key when they sent one, otherwise the app owner's Gemini key. */
export const resolveAiConfig = (raw: unknown, serverKey?: ServerAiKey): ResolvedAiConfig => {
  const own = raw as Partial<AiProviderConfig> | null | undefined;
  if (own && typeof own === "object" && typeof own.apiKey === "string" && own.apiKey.trim()) {
    if (own.provider !== "gemini" && own.provider !== "deepseek") throw new HttpError(400, "Unsupported AI provider.");
    const model = own.model || (own.provider === "gemini" ? DEFAULT_GEMINI_MODEL : "deepseek-chat");
    if (typeof model !== "string" || !/^[\w.-]{1,80}$/.test(model)) throw new HttpError(400, "Invalid AI model name.");
    return { config: { provider: own.provider, model, apiKey: own.apiKey.trim() }, usesOwnKey: true };
  }
  const apiKey = serverKey?.apiKey || process.env.GEMINI_API_KEY || "";
  if (!apiKey) throw new HttpError(500, "AI is not configured. Add your own key in Settings → AI assistant, or set GEMINI_API_KEY on the server.");
  return { config: { provider: "gemini", model: serverKey?.model || process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL, apiKey }, usesOwnKey: false };
};
