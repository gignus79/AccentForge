import type { ApiKeyTestResult, SpendStatus, UserSettings } from "@accentforge/contracts";
import { useEffect, useState } from "react";
import { Button, Card, Notice, Spinner } from "../../components/ui";
import { ApiError } from "../../lib/api";
import { useApi } from "../../lib/apiContext";
import { formatUsd } from "../../lib/text";

/** PRD §5.1. The API key is write-only: the engine stores it in the macOS Keychain. */
export function SettingsScreen() {
  const api = useApi();
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [draft, setDraft] = useState<UserSettings | null>(null);
  const [hasKey, setHasKey] = useState(false);
  const [usage, setUsage] = useState<SpendStatus | null>(null);
  const [message, setMessage] = useState<{ tone: "info" | "error"; text: string } | null>(null);

  useEffect(() => {
    api.settings().then((r) => {
      setSettings(r.settings);
      setDraft(r.settings);
      setHasKey(r.has_api_key);
    });
    api.usage().then(setUsage);
  }, [api]);

  if (!settings || !draft) return <Spinner label="Caricamento…" />;

  const set = <K extends keyof UserSettings>(k: K, v: UserSettings[K]) => setDraft({ ...draft, [k]: v });
  const dirty = JSON.stringify(draft) !== JSON.stringify(settings);

  const saveAll = async () => {
    try {
      const r = await api.saveSettings(draft);
      setSettings(r.settings);
      setDraft(r.settings);
      setMessage({ tone: "info", text: "Impostazioni salvate." });
      setUsage(await api.usage());
    } catch (e) {
      const detail = e instanceof ApiError && typeof e.detail === "object" ? JSON.stringify(e.detail) : "";
      setMessage({ tone: "error", text: `Valore non valido. ${detail}` });
    }
  };

  return (
    <div className="space-y-5">
      <ApiKeyCard hasKey={hasKey} onChange={setHasKey} />

      <Card title="Pratica">
        <div className="grid grid-cols-2 gap-4">
          <Field label="Accento">
            <select value={draft.accent} onChange={(e) => set("accent", e.target.value as UserSettings["accent"])} className={INPUT}>
              <option value="en-US">Americano (en-US)</option>
              <option value="en-GB">Britannico (en-GB)</option>
            </select>
          </Field>
          <Field label="Lingua delle spiegazioni">
            <select
              value={draft.explanation_language}
              onChange={(e) => set("explanation_language", e.target.value as UserSettings["explanation_language"])}
              className={INPUT}
            >
              <option value="it">Italiano</option>
              <option value="en">Inglese</option>
            </select>
          </Field>
          <Field label="Voce modello en-US">
            <input value={draft.tts_voice["en-US"]} onChange={(e) => set("tts_voice", { ...draft.tts_voice, "en-US": e.target.value })} className={INPUT} />
          </Field>
          <Field label="Voce modello en-GB">
            <input value={draft.tts_voice["en-GB"]} onChange={(e) => set("tts_voice", { ...draft.tts_voice, "en-GB": e.target.value })} className={INPUT} />
          </Field>
          <Field label="Conserva le registrazioni (giorni)">
            <input
              type="number"
              min={0}
              value={draft.recording_retention_days}
              onChange={(e) => set("recording_retention_days", Number(e.target.value))}
              className={INPUT}
            />
          </Field>
        </div>
      </Card>

      <Card title="Claude">
        <div className="grid grid-cols-2 gap-4">
          <Field label="Modello coaching">
            <input value={draft.coach_model} onChange={(e) => set("coach_model", e.target.value)} className={INPUT} />
          </Field>
          <Field label="Modello veloce">
            <input value={draft.fast_model} onChange={(e) => set("fast_model", e.target.value)} className={INPUT} />
          </Field>
          <Field label="Limite di spesa mensile (USD, 0 = nessuno)">
            <input
              type="number"
              min={0}
              step={0.5}
              value={draft.monthly_spend_limit_usd}
              onChange={(e) => set("monthly_spend_limit_usd", Number(e.target.value))}
              className={INPUT}
            />
          </Field>
          {usage && (
            <Field label="Spesa di questo mese (stimata)">
              <p className="py-2 text-[15px]">
                {formatUsd(usage.month_usd)}
                {usage.limit_usd > 0 && ` di ${formatUsd(usage.limit_usd)}`}
                {usage.blocked && <span className="ml-2 text-rose-700">limite raggiunto</span>}
                {!usage.blocked && usage.warning && <span className="ml-2 text-amber-700">oltre l'80%</span>}
              </p>
            </Field>
          )}
        </div>
      </Card>

      <div className="flex items-center gap-3">
        <Button variant="primary" disabled={!dirty} onClick={() => void saveAll()}>
          Salva
        </Button>
        {dirty && (
          <Button variant="ghost" onClick={() => setDraft(settings)}>
            Annulla
          </Button>
        )}
        {message && <span className={`text-sm ${message.tone === "error" ? "text-rose-700" : "text-emerald-700"}`}>{message.text}</span>}
      </div>
    </div>
  );
}

const INPUT =
  "w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-[15px] focus:border-stone-500 focus:outline-none";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-sm text-stone-600">{label}</span>
      {children}
    </label>
  );
}

function ApiKeyCard({ hasKey, onChange }: { hasKey: boolean; onChange: (has: boolean) => void }) {
  const api = useApi();
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [test, setTest] = useState<ApiKeyTestResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    setTest(null);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };

  const saveKey = () =>
    run(async () => {
      try {
        await api.saveApiKey(key.trim());
        setKey("");
        onChange(true);
        setTest(await api.testApiKey());
      } catch {
        setError("Non sembra una chiave API Anthropic (inizia con sk-ant-).");
      }
    });

  return (
    <Card title="Chiave API Anthropic">
      <p className="mb-3 text-sm text-stone-600">
        Serve solo per il coaching testuale di Claude: colori e punteggi funzionano anche senza. La chiave viene salvata nel
        Portachiavi di macOS e non è mai mostrata.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={key}
          onChange={(e) => setKey(e.target.value)}
          placeholder={hasKey ? "•••••••• (chiave salvata)" : "sk-ant-…"}
          className={`${INPUT} max-w-sm font-mono`}
        />
        <Button variant="primary" disabled={!key.trim() || busy} onClick={() => void saveKey()}>
          Salva chiave
        </Button>
        <Button disabled={!hasKey || busy} onClick={() => void run(async () => setTest(await api.testApiKey()))}>
          Verifica
        </Button>
        <Button
          variant="ghost"
          disabled={!hasKey || busy}
          onClick={() =>
            void run(async () => {
              await api.deleteApiKey();
              onChange(false);
            })
          }
        >
          Rimuovi
        </Button>
        {busy && <Spinner />}
      </div>
      <div className="mt-3 space-y-2">
        {test?.ok && <Notice>Chiave valida: Claude è raggiungibile.</Notice>}
        {test && !test.ok && <Notice tone="error">{test.message}</Notice>}
        {error && <Notice tone="error">{error}</Notice>}
      </div>
    </Card>
  );
}
