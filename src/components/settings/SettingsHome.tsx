import React from "react";
import { Banknote, Bot, Coins, Database, Download, Eraser, FileSpreadsheet, FileUp, HardDrive, Landmark, UserRound } from "lucide-react";
import { card, Group, Row } from "./ui";

import type { SettingsScreen } from "./screens";

export interface SettingsStates { categories: string; currency: string; sheet: string; bank: string; backup: string; account: string; ai: string }

export const SettingsHome: React.FC<{ states: SettingsStates; showSetup: boolean; onOpen: (screen: SettingsScreen) => void}> = ({ states, showSetup, onOpen }) => (
  <div className="space-y-6 pb-10">
    <div className="grid items-start gap-x-4 gap-y-6 lg:grid-cols-2">
    <div className="min-w-0 space-y-6">
    <Group title="Budget">
      <Row icon={<Banknote size={20} />} label="Categories and targets" state={states.categories} onClick={() => onOpen("categories")} />
      <Row icon={<Coins size={20} />} label="Currency" state={states.currency} onClick={() => onOpen("currency")} />
    </Group>
    <Group title="Connections">
      <Row icon={<FileSpreadsheet size={20} />} label="Google Sheet" state={states.sheet} onClick={() => onOpen("google-sheet")} />
      <Row icon={<Landmark size={20} />} label="Bank" state={states.bank} onClick={() => onOpen("bank")} />
    </Group>
    <Group title="Account">
      <Row icon={<UserRound size={20} />} label="Account" state={states.account} onClick={() => onOpen("account")} />
    </Group>
    </div>
    <div className="min-w-0 space-y-6">
    <Group title="Your data">
      <Row icon={<FileUp size={20} />} label="Import a file" state="Excel or CSV" onClick={() => onOpen("import")} />
      <Row icon={<Download size={20} />} label="Export" state="Download everything as a file" onClick={() => onOpen("export")} />
      <Row icon={<HardDrive size={20} />} label="Backup and restore" state={states.backup} onClick={() => onOpen("backup")} />
    </Group>
    <details className={`${card} overflow-hidden`}>
      <summary className="flex min-h-[60px] cursor-pointer items-center px-4 py-3">
        <span className="min-w-0"><span className="block text-[15px] font-semibold">Advanced</span><span className="block text-[13px] text-fintech-muted">AI assistant, clear data{showSetup ? ", server setup" : ""}</span></span>
      </summary>
      <div className="divide-y divide-[var(--app-border)] border-t border-[var(--app-border)]">
        <Row icon={<Bot size={20} />} label="AI assistant" state={states.ai} onClick={() => onOpen("ai")} />
        <Row icon={<Eraser size={20} />} label="Clear data" state="Remove entries or categories, keep the account" onClick={() => onOpen("clear-data")} />
        {showSetup && <Row icon={<Database size={20} />} label="Server setup" state="Check this self-hosted server" onClick={() => onOpen("setup")} />}
      </div>
    </details>
    </div>
    </div>
    <p className="text-center text-xs text-fintech-muted"><a href="/privacy" className="underline">Privacy</a> · <a href="/docs" className="underline">Help</a> · VibeBudget v1.0.0</p>
  </div>
);
