import { Capacitor } from "@capacitor/core";
import { Browser } from "@capacitor/browser";
import { App } from "@capacitor/app";
import { supabase } from "./supabase";

/**
 * With Google's file picker set up, the app only asks for the files that someone picks. Without it
 * there is no way to pick one, so reading a private sheet needs the wider read-only permission.
 */
export const isPickerReady = Boolean(import.meta.env.VITE_GOOGLE_PICKER_API_KEY);
export const GOOGLE_FILE_SCOPES = ["https://www.googleapis.com/auth/drive.file", ...(isPickerReady ? [] : ["https://www.googleapis.com/auth/spreadsheets.readonly"])];

const isEmbeddedBrowser = () => {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent.toLowerCase();
  return (
    ua.includes("codex") ||
    ua.includes("electron") ||
    ua.includes("wv") ||
    ua.includes("webview")
  );
};

// On native, redirect to custom scheme so the system browser routes back to app.
// Must be added to Supabase Auth > URL Configuration > Redirect URLs.
const NATIVE_REDIRECT = "com.vibebudget.app://login-callback";

const signInWithBrowserPlugin = async (scopes?: string[]) => {

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: NATIVE_REDIRECT,
      scopes: scopes?.join(" "),
      skipBrowserRedirect: true,
    },
  });
  if (error) throw error;
  if (!data.url) throw new Error("No OAuth URL returned");

  // Listen before opening the browser, or a fast redirect could be missed.
  let finish: (url: string | null) => void = () => undefined;
  const callback = new Promise<string | null>((resolve) => { finish = resolve; });
  const listeners = [
    await App.addListener("appUrlOpen", ({ url }) => { if (url.startsWith(NATIVE_REDIRECT)) finish(url); }),
    // Android reports the closed browser just before the link that closed it.
    await Browser.addListener("browserFinished", () => { setTimeout(() => finish(null), 1500); }),
  ];
  try {
    await Browser.open({ url: data.url });
    const callbackUrl = await callback;
    if (!callbackUrl) throw new Error("Sign-in was cancelled.");
    const params = new URL(callbackUrl).searchParams;
    const code = params.get("code");
    if (!code) throw new Error(params.get("error_description") || "Google sign-in did not finish. Please try again.");
    await Browser.close().catch(() => undefined);
    const { error: sessionError } = await supabase.auth.exchangeCodeForSession(code);
    if (sessionError) throw sessionError;
  } finally {
    await Promise.all(listeners.map((listener) => listener.remove()));
  }
};

const redirectTo =
  typeof window !== "undefined"
    ? `${window.location.origin}/dashboard`
    : undefined;

export const signInWithGoogle = async (
  withDriveScopes = false,
): Promise<void> => {
  const scopes = withDriveScopes
    ? GOOGLE_FILE_SCOPES
    : undefined;

  if (Capacitor.isNativePlatform()) {
    return await signInWithBrowserPlugin(scopes);
  }

  if (isEmbeddedBrowser()) {
    await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo,
        scopes: scopes?.join(" "),
        skipBrowserRedirect: false,
      },
    });
    return;
  }

  try {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo,
        scopes: scopes?.join(" "),
      },
    });
    if (error) throw error;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error || "");
    if (
      message.includes("popup") ||
      message.includes("closed") ||
      message.includes("cancelled")
    ) {
      await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo,
          scopes: scopes?.join(" "),
          skipBrowserRedirect: false,
        },
      });
      return;
    }
    throw error;
  }
};
