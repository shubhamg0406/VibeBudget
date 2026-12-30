import { Capacitor } from "@capacitor/core";
import { supabase } from "./supabase";

export const HOSTED_API = "https://vibebudget-chi.vercel.app";

/** The website and its API share an origin. The Android app ships only the website part. */
const getApiBase = () => {
  const configured = import.meta.env.VITE_API_BASE_URL;
  if (configured) return configured.replace(/\/+$/, "");
  return Capacitor.isNativePlatform() ? HOSTED_API : "";
};

export const getAuthToken = async (): Promise<string | null> => {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
};

/** Calls a VibeBudget API route as the signed-in user, and turns failures into readable errors. */
export const apiJson = async <T>(path: string, init: { method?: "GET" | "POST" | "DELETE"; body?: unknown } = {}): Promise<T> => {
  const token = await getAuthToken();
  if (!token) throw new Error("Sign in with Google first.");
  const response = await fetch(`${getApiBase()}${path}`, {
    method: init.method || (init.body === undefined ? "GET" : "POST"),
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init.body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const payload = await response.json().catch(() => null) as (T & { error?: string }) | null;
  if (!response.ok) throw new Error(payload?.error || `Request failed (${response.status}). Please try again.`);
  if (payload === null) throw new Error("The server sent an unreadable reply. Please try again.");
  return payload;
};
