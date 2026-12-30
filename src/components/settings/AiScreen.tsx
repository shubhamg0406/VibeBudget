import React, { useState } from "react";
import { useFirebase } from "../../contexts/FirebaseContext";
import { AI_PROVIDER_DEFAULT_MODEL, AI_PROVIDER_LABELS, AI_PROVIDER_MODELS, type AiProvider } from "../../types";
import { card, Notice, primaryButton, Screen, secondaryButton } from "./ui";

const KEY_PAGES: Record<AiProvider, string> = { gemini: "https://aistudio.google.com", deepseek: "https://platform.deepseek.com" };

export const AiScreen: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const { aiConfig, saveAiConfig } = useFirebase();
  const [provider, setProvider] = useState<AiProvider>(aiConfig?.provider || "gemini");
  const [model, setModel] = useState(aiConfig?.model || AI_PROVIDER_DEFAULT_MODEL.gemini);
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  // A saved key belongs to one provider, so switching needs a new one.
  const savedKey = aiConfig?.provider === provider ? aiConfig.apiKey : "";
  const readsImages = provider === "gemini" && !model.includes("lite");

  const run = async (action: () => Promise<void>, done: string) => {
    setBusy(true); setMessage(null);
    try { await action(); setApiKey(""); setMessage({ tone: "success", text: done }); }
    catch (error) { setMessage({ tone: "danger", text: error instanceof Error ? error.message : "That could not be saved." }); }
    finally { setBusy(false); }
  };

  return (
    <Screen title="AI assistant" intro="Answers questions about your budget and reads receipts and screenshots. It works without setup when the server has a key. Add your own to use another model." onBack={onBack}>
      <form className={`${card} space-y-4 p-4`} onSubmit={(event) => { event.preventDefault(); void run(() => saveAiConfig({ provider, model, apiKey: apiKey.trim() || savedKey }), "Saved."); }}>
        <label className="block text-sm font-semibold">Service
          <select value={provider} onChange={(event) => { const next = event.target.value as AiProvider; setProvider(next); setModel(AI_PROVIDER_DEFAULT_MODEL[next]); }} className="mt-1 w-full font-normal">
            {(Object.keys(AI_PROVIDER_LABELS) as AiProvider[]).map((item) => <option key={item} value={item}>{AI_PROVIDER_LABELS[item]}</option>)}
          </select></label>
        <label className="block text-sm font-semibold">Model
          <select value={model} onChange={(event) => setModel(event.target.value)} className="mt-1 w-full font-normal">{AI_PROVIDER_MODELS[provider].map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select>
          <span className="mt-1 block text-[13px] font-normal text-fintech-muted">{readsImages ? "Can chat and read pictures." : "Can chat, but may not read pictures of receipts."}</span></label>
        <label className="block text-sm font-semibold">Your key
          <input type="password" autoComplete="off" value={apiKey} onChange={(event) => setApiKey(event.target.value)} placeholder={savedKey ? "Saved. Type to replace it" : "Paste your key"} className="mt-1 w-full font-normal" />
          <span className="mt-1 block text-[13px] font-normal text-fintech-muted">Get one from <a href={KEY_PAGES[provider]} target="_blank" rel="noreferrer" className="underline">{KEY_PAGES[provider].replace("https://", "")}</a>. It is saved in your profile, so use one you can cancel.</span></label>
        <button type="submit" disabled={busy || !(apiKey.trim() || savedKey)} className={`${primaryButton} w-full`}>{busy ? "Saving…" : "Save"}</button>
        {aiConfig && <button type="button" disabled={busy} onClick={() => void run(async () => { await saveAiConfig(null); setProvider("gemini"); setModel(AI_PROVIDER_DEFAULT_MODEL.gemini); }, "Your key was removed. The server's own key is used when there is one.")} className={`${secondaryButton} w-full`}>Remove my key</button>}
      </form>
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      <p className="px-1 text-[13px] text-fintech-muted">Questions and pictures you send go to the service you choose here. See <a href="/privacy" className="underline">Privacy</a>.</p>
    </Screen>
  );
};
