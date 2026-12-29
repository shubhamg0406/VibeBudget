import type { TellerCredentials, TellerEnrollment } from "../types";

const SCRIPT_URL = "https://cdn.teller.io/connect/connect.js";

interface TellerConnectGlobal {
  setup: (options: Record<string, unknown>) => { open: () => void };
}

const getGlobal = () => (window as unknown as { TellerConnect?: TellerConnectGlobal }).TellerConnect;

/** Loaded only when needed, so people who do not use Teller never contact it. */
const loadTellerConnect = () => new Promise<TellerConnectGlobal>((resolve, reject) => {
  const loaded = getGlobal();
  if (loaded) return resolve(loaded);
  const script = document.createElement("script");
  const fail = () => {
    script.remove();
    reject(new Error("Could not load Teller Connect. Check your connection or ad blocker and try again."));
  };
  script.src = SCRIPT_URL;
  script.onload = () => { const api = getGlobal(); if (api) resolve(api); else fail(); };
  script.onerror = fail;
  document.head.appendChild(script);
});

export const openTellerConnect = async (
  credentials: Pick<TellerCredentials, "applicationId" | "environment">,
  handlers: { onSuccess: (enrollment: TellerEnrollment) => void; onExit: () => void; onFailure: (message: string) => void },
) => {
  const teller = await loadTellerConnect();
  teller.setup({
    applicationId: credentials.applicationId,
    environment: credentials.environment,
    products: ["transactions"],
    onSuccess: handlers.onSuccess,
    onExit: handlers.onExit,
    onFailure: (failure: { message?: string }) => handlers.onFailure(failure?.message || "Teller could not connect this bank."),
  }).open();
};
