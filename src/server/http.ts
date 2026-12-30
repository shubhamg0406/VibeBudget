import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** The parts of a request/response that Vercel functions and Express share. */
export interface ApiRequest {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: any;
}
export interface ApiResponse {
  status: (code: number) => any;
  json: (payload: unknown) => any;
  setHeader?: (name: string, value: string) => any;
  end?: () => any;
}

export const getSupabaseAdmin = (): SupabaseClient => {
  const url = process.env.VITE_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) throw new HttpError(500, "Supabase credentials not configured.");
  return createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
};

export const getBearerToken = (req: ApiRequest): string | null => {
  const header = req.headers?.authorization;
  const value = Array.isArray(header) ? header[0] : header;
  if (!value?.startsWith("Bearer ")) return null;
  return value.slice("Bearer ".length).trim() || null;
};

export interface AuthenticatedUser { id: string; email: string | null }

/** Resolves the signed-in user from the Bearer token. Never trust an id sent by the client. */
export const requireUser = async (req: ApiRequest): Promise<AuthenticatedUser> => {
  const token = getBearerToken(req);
  if (!token) throw new HttpError(401, "Missing authorization token.");
  const { data, error } = await getSupabaseAdmin().auth.getUser(token);
  if (error || !data.user) throw new HttpError(401, "Invalid or expired authentication token.");
  return { id: data.user.id, email: data.user.email ?? null };
};

// The Android app is served from its own local origin and calls the hosted API.
const NATIVE_APP_ORIGINS = ["https://localhost", "capacitor://localhost"];

/** Adds CORS headers for the native app. Returns true when a preflight was answered. */
const handleCors = (req: ApiRequest, res: ApiResponse): boolean => {
  const origin = req.headers?.origin;
  if (typeof origin === "string" && NATIVE_APP_ORIGINS.includes(origin)) {
    res.setHeader?.("Access-Control-Allow-Origin", origin);
    res.setHeader?.("Vary", "Origin");
    res.setHeader?.("Access-Control-Allow-Headers", "Authorization, Content-Type");
    res.setHeader?.("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
  }
  if (req.method !== "OPTIONS") return false;
  res.status(204);
  res.end?.();
  return true;
};

export const sendError = (res: ApiResponse, error: unknown, fallback: string) => {
  if (error instanceof HttpError) return res.status(error.status).json({ error: error.message });
  // Database and provider internals go to the server log, not to the caller.
  console.error(fallback, error instanceof Error ? error.message : (error as { message?: string } | null)?.message || "unknown error");
  return res.status(500).json({ error: fallback });
};

/** Wraps a route so that it only runs for a verified, signed-in user. */
export const authenticatedRoute = (
  method: "GET" | "POST" | "DELETE",
  failureMessage: string,
  run: (req: any, res: any, user: AuthenticatedUser) => Promise<unknown> | unknown,
) => async (req: any, res: any) => {
  if (handleCors(req, res)) return undefined;
  if (req.method !== method) return res.status(405).json({ error: "Method not allowed." });
  try {
    const user = await requireUser(req);
    return await run(req, res, user);
  } catch (error) {
    return sendError(res, error, failureMessage);
  }
};
