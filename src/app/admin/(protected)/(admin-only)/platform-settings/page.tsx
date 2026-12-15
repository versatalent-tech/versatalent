"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SimpleMainLayout } from "@/components/layout/SimpleMainLayout";
import { AdminBackLink } from "@/components/admin/AdminBackLink";
import { api, errorMessage, selectClass } from "@/components/crm/shared";
import type { SettingKind, SettingValue } from "@/lib/platform/settings-catalog";

interface SettingRow {
  key: string;
  label: string;
  description: string;
  kind: SettingKind;
  value: SettingValue;
  default: SettingValue;
  confirmed: boolean;
  usingDefault: boolean;
  min?: number;
  max?: number;
  choices?: readonly string[];
}

interface FlagRow {
  key: string;
  label: string;
  description: string;
  enabled: boolean;
}

const CHOICE_LABELS: Record<string, string> = {
  always: "Always",
  when_conflicting: "Only when it clashes with booked work",
  never: "Never",
};

/** Shown in the unit people think in; stored as minutes, pence or basis points */
function toDisplay(kind: SettingKind, value: SettingValue): string {
  if (kind === "pence") return (Number(value) / 100).toFixed(2);
  if (kind === "basis_points") return String(Number(value) / 100);
  return String(value);
}

function fromDisplay(kind: SettingKind, text: string): number {
  if (kind === "pence") return Math.round(Number(text) * 100);
  if (kind === "basis_points") return Math.round(Number(text) * 100);
  return Math.round(Number(text));
}

const UNIT: Partial<Record<SettingKind, string>> = { minutes: "minutes", pence: "£", basis_points: "%" };

function SettingEditor({ row, onSaved }: { row: SettingRow; onSaved: () => void }) {
  const [text, setText] = useState(toDisplay(row.kind, row.value));
  const [bool, setBool] = useState(row.value === true);
  const [choice, setChoice] = useState(String(row.value));
  const [confirmed, setConfirmed] = useState(row.confirmed);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const value = row.kind === "boolean" ? bool : row.kind === "choice" ? choice : fromDisplay(row.kind, text);
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      await api("/api/admin/platform-settings", { method: "PUT", json: { type: "setting", key: row.key, value, confirmed } });
      setSaved(true);
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const id = `setting-${row.key}`;
  return (
    <form onSubmit={save} className="grid gap-2 border-t py-4 md:grid-cols-[1fr_16rem_auto] md:items-center">
      <div>
        <label htmlFor={id} className="font-medium">
          {row.label}
          {!row.confirmed && <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-900">To confirm</span>}
        </label>
        <p className="text-sm text-gray-600">{row.description}</p>
      </div>
      <div className="space-y-1">
        {row.kind === "boolean" ? (
          <label className="flex items-center gap-2 text-sm">
            <input id={id} type="checkbox" checked={bool} onChange={(e) => setBool(e.target.checked)} />
            {bool ? "Yes" : "No"}
          </label>
        ) : row.kind === "choice" ? (
          <select id={id} className={selectClass} value={choice} onChange={(e) => setChoice(e.target.value)}>
            {row.choices?.map((c) => (
              <option key={c} value={c}>
                {CHOICE_LABELS[c] ?? c}
              </option>
            ))}
          </select>
        ) : (
          <div className="flex items-center gap-2">
            {row.kind === "pence" && <span aria-hidden>£</span>}
            <Input id={id} type="number" step={row.kind === "minutes" ? 1 : 0.01} value={text} onChange={(e) => setText(e.target.value)} required />
            {row.kind !== "pence" && <span className="text-sm text-gray-500">{UNIT[row.kind]}</span>}
          </div>
        )}
        <label className="flex items-center gap-2 text-xs text-gray-600">
          <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
          Confirmed by VersaTalent
        </label>
      </div>
      <div className="flex items-center gap-2">
        <Button type="submit" size="sm" variant="outline" disabled={busy}>
          {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Save
        </Button>
        {saved && <span className="text-xs text-green-700">Saved</span>}
      </div>
      {error && (
        <p className="text-sm text-red-700 md:col-span-3" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

export default function PlatformSettingsPage() {
  const [data, setData] = useState<{ settings: SettingRow[]; flags: FlagRow[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyFlag, setBusyFlag] = useState<string | null>(null);

  const load = useCallback(() => {
    api<{ settings: SettingRow[]; flags: FlagRow[] }>("/api/admin/platform-settings").then(setData).catch((err) => setError(errorMessage(err)));
  }, []);
  useEffect(load, [load]);

  const toggle = async (flag: FlagRow) => {
    setBusyFlag(flag.key);
    setError(null);
    try {
      await api("/api/admin/platform-settings", { method: "PUT", json: { type: "flag", key: flag.key, enabled: !flag.enabled } });
      load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusyFlag(null);
    }
  };

  const group = (prefix: string) => data?.settings.filter((s) => s.key.startsWith(prefix)) ?? [];

  return (
    <SimpleMainLayout>
      <section className="bg-gradient-to-br from-black via-gray-900 to-black py-10 md:py-12">
        <div className="container mx-auto px-4">
          <AdminBackLink />
          <h1 className="mb-1 text-3xl font-bold text-white md:text-4xl">
            Platform <span className="text-gold">Settings</span>
          </h1>
          <p className="text-gray-300">Switch features on when they&apos;re ready, and set the figures they use. Every change is recorded.</p>
        </div>
      </section>
      <div className="container mx-auto max-w-4xl space-y-8 px-4 py-8">
        {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
        {!data ? (
          <Loader2 className="h-6 w-6 animate-spin text-gray-400" aria-label="Loading" />
        ) : (
          <>
            <section>
              <h2 className="mb-2 text-xl font-semibold">Features</h2>
              <ul className="divide-y rounded-lg border bg-white">
                {data.flags.map((flag) => (
                  <li key={flag.key} className="flex items-center justify-between gap-4 p-4">
                    <div>
                      <p className="font-medium">{flag.label}</p>
                      <p className="text-sm text-gray-600">{flag.description}</p>
                    </div>
                    <Button
                      size="sm"
                      variant={flag.enabled ? "default" : "outline"}
                      role="switch"
                      aria-checked={flag.enabled}
                      aria-label={flag.label}
                      disabled={busyFlag === flag.key}
                      onClick={() => toggle(flag)}
                    >
                      {flag.enabled ? "On" : "Off"}
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
            {[
              ["availability.", "Talent availability"],
              ["creative.", "VersaTalent Creative"],
            ].map(([prefix, title]) => (
              <section key={prefix}>
                <h2 className="mb-2 text-xl font-semibold">{title}</h2>
                <div className="rounded-lg border bg-white px-4">
                  {group(prefix).map((row) => (
                    <SettingEditor key={`${row.key}-${String(row.value)}-${row.confirmed}`} row={row} onSaved={load} />
                  ))}
                </div>
              </section>
            ))}
          </>
        )}
      </div>
    </SimpleMainLayout>
  );
}
