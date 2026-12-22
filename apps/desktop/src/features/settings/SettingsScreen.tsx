import type { ApiKeyTestResult, SpendStatus, UserSettings } from "@accentforge/contracts";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { CheckIcon, TrashIcon } from "../../components/icons";
import { useStatus } from "../../components/status";
import {
  Button,
  Card,
  Field,
  Input,
  Notice,
  PageHeader,
  Segmented,
  Select,
  Skeleton,
  Spinner,
  Tag,
} from "../../components/ui";
import { RETENTION_DAYS } from "../../config";
import { ApiError } from "../../lib/api";
import { useApi } from "../../lib/apiContext";
import { formatUsd, plural } from "../../lib/text";
import { type ThemeMode, setThemeMode, useThemeMode } from "../../lib/theme";
import type { ScreenProps } from "../../screens";

const THEMES: readonly (readonly [ThemeMode, string])[] = [
  ["system", "Come il sistema"],
  ["light", "Chiaro"],
  ["dark", "Scuro"],
];

/** PRD §5.1. The API key is write-only: the engine stores it in the macOS Keychain. */
export function SettingsScreen(props: ScreenProps) {
  void props;
  const api = useApi();
  const { announce } = useStatus();
  const theme = useThemeMode();
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [draft, setDraft] = useState<UserSettings | null>(null);
  const [hasKey, setHasKey] = useState(false);
  const [usage, setUsage] = useState<SpendStatus | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    api
      .settings()
      .then((r) => {
        setSettings(r.settings);
        setDraft(r.settings);
        setHasKey(r.has_api_key);
      })
      .catch(() => setLoadFailed(true));
    api
      .usage()
      .then(setUsage)
      .catch(() => undefined); // the estimate is optional: the form works without it
  }, [api]);

  useEffect(load, [load]);

  if (!settings || !draft) {
    return (
      <>
        <PageHeader title="Impostazioni" />
        {loadFailed ? (
          <div className="space-y-4">
            <Notice tone="error">Non riesco a leggere le impostazioni dal motore locale.</Notice>
            <Button
              variant="primary"
              onClick={() => {
                setLoadFailed(false);
                load();
              }}
            >
              Riprova
            </Button>
          </div>
        ) : (
          <div role="status" className="space-y-5">
            <span className="sr-only">Caricamento…</span>
            <Skeleton radius="card" className="h-28 w-full" />
            <Skeleton radius="card" className="h-64 w-full" />
          </div>
        )}
      </>
    );
  }

  const set = <K extends keyof UserSettings>(k: K, v: UserSettings[K]) => setDraft({ ...draft, [k]: v });
  const dirty = JSON.stringify(draft) !== JSON.stringify(settings);

  const saveAll = async (e: FormEvent) => {
    e.preventDefault();
    if (!dirty || saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      const r = await api.saveSettings(draft);
      setSettings(r.settings);
      setDraft(r.settings);
      announce("Impostazioni salvate.", { tone: "success", visible: true });
      api
        .usage()
        .then(setUsage)
        .catch(() => undefined);
    } catch (err) {
      const detail = err instanceof ApiError && typeof err.detail === "object" ? JSON.stringify(err.detail) : "";
      setSaveError(`Un valore non è valido: controlla i campi e riprova. ${detail}`.trim());
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Impostazioni"
        description="Accento, voce modello e collegamento a Claude."
      />

      <div className="space-y-5">
        <Card title="Aspetto">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[0.9375rem] text-ink-2">Tema dell'interfaccia</p>
            <Segmented label="Tema" size="md" value={theme} options={THEMES} onChange={setThemeMode} />
          </div>
        </Card>

        <ApiKeyCard hasKey={hasKey} onChange={setHasKey} />

        <form onSubmit={(e) => void saveAll(e)} className="space-y-5" noValidate>
          <Card title="Pratica">
            <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
              <Field label="Accento">
                <Select
                  value={draft.accent}
                  onChange={(e) => set("accent", e.target.value as UserSettings["accent"])}
                >
                  <option value="en-US">Americano (en-US)</option>
                  <option value="en-GB">Britannico (en-GB)</option>
                </Select>
              </Field>
              <Field label="Lingua delle spiegazioni">
                <Select
                  value={draft.explanation_language}
                  onChange={(e) =>
                    set("explanation_language", e.target.value as UserSettings["explanation_language"])
                  }
                >
                  <option value="it">Italiano</option>
                  <option value="en">Inglese</option>
                </Select>
              </Field>
              <Field label="Voce modello americana">
                <Input
                  value={draft.tts_voice["en-US"] ?? ""}
                  spellCheck={false}
                  onChange={(e) => set("tts_voice", { ...draft.tts_voice, "en-US": e.target.value })}
                />
              </Field>
              <Field label="Voce modello britannica">
                <Input
                  value={draft.tts_voice["en-GB"] ?? ""}
                  spellCheck={false}
                  onChange={(e) => set("tts_voice", { ...draft.tts_voice, "en-GB": e.target.value })}
                />
              </Field>
              <Field
                label="Conserva le registrazioni per (giorni)"
                hint={`Da ${RETENTION_DAYS.min} a ${RETENTION_DAYS.max} giorni.`}
              >
                <Input
                  type="number"
                  inputMode="numeric"
                  min={RETENTION_DAYS.min}
                  max={RETENTION_DAYS.max}
                  value={draft.recording_retention_days}
                  onChange={(e) => set("recording_retention_days", Number(e.target.value))}
                />
              </Field>
            </div>
          </Card>

          <Card title="Claude">
            <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
              <Field label="Modello per i consigli">
                <Input
                  value={draft.coach_model}
                  spellCheck={false}
                  onChange={(e) => set("coach_model", e.target.value)}
                />
              </Field>
              <Field label="Modello veloce">
                <Input
                  value={draft.fast_model}
                  spellCheck={false}
                  onChange={(e) => set("fast_model", e.target.value)}
                />
              </Field>
              <Field label="Limite di spesa mensile (USD)" hint="0 = nessun limite.">
                <Input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step={0.5}
                  value={draft.monthly_spend_limit_usd}
                  onChange={(e) => set("monthly_spend_limit_usd", Number(e.target.value))}
                />
              </Field>
              {usage && (
                <div className="space-y-1.5">
                  <p className="text-sm font-medium">Spesa di questo mese (stimata)</p>
                  <p className="flex min-h-11 flex-wrap items-center gap-x-2 text-[0.9375rem] tabular-nums">
                    {formatUsd(usage.month_usd)}
                    {usage.limit_usd > 0 && ` di ${formatUsd(usage.limit_usd)}`}
                    {usage.blocked && <span className="font-medium text-off-ink">limite raggiunto</span>}
                    {!usage.blocked && usage.warning && (
                      <span className="font-medium text-near-ink">oltre l'80%</span>
                    )}
                  </p>
                </div>
              )}
            </div>
          </Card>

          {saveError && <Notice tone="error">{saveError}</Notice>}

          <div className="sticky bottom-0 -mx-1 flex flex-wrap items-center gap-3 border-t border-line bg-canvas px-1 py-3">
            <Button type="submit" variant="primary" disabled={!dirty || saving}>
              Salva le impostazioni
            </Button>
            {dirty && (
              <Button
                variant="ghost"
                onClick={() => {
                  setDraft(settings);
                  setSaveError(null);
                }}
              >
                Annulla le modifiche
              </Button>
            )}
            {saving && <Spinner label="Salvataggio…" />}
          </div>
        </form>

        <RecordingsCard retentionDays={settings.recording_retention_days} />
      </div>
    </>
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
    } catch {
      setError("Operazione non riuscita: il motore locale non risponde.");
    } finally {
      setBusy(false);
    }
  };

  const saveKey = (e: FormEvent) => {
    e.preventDefault();
    if (!key.trim() || busy) return;
    void run(async () => {
      try {
        await api.saveApiKey(key.trim());
      } catch {
        setError("Non sembra una chiave API Anthropic (inizia con sk-ant-).");
        return;
      }
      setKey("");
      onChange(true);
      setTest(await api.testApiKey());
    });
  };

  return (
    <Card
      title="Chiave API Anthropic"
      actions={
        <Tag tone={hasKey ? "good" : "neutral"}>
          {hasKey && <CheckIcon size={12} strokeWidth={2.8} />}
          {hasKey ? "Chiave salvata" : "Nessuna chiave salvata"}
        </Tag>
      }
    >
      <p className="mb-4 max-w-prose text-[0.9375rem] text-ink-2">
        Serve per i consigli scritti da Claude, le frasi nuove e la conversazione: colori e punteggi
        funzionano anche senza. La chiave viene salvata nel Portachiavi di macOS e non viene mai
        mostrata.
      </p>
      <form onSubmit={saveKey} className="flex flex-wrap items-end gap-3">
        <Field
          label={hasKey ? "Sostituisci la chiave salvata" : "Chiave API"}
          className="min-w-0 flex-1 basis-64"
        >
          <Input
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={key}
            onChange={(e) => setKey(e.target.value)}
            placeholder={hasKey ? "Chiave salvata" : "sk-ant-…"}
          />
        </Field>
        <Button type="submit" variant="primary" disabled={!key.trim() || busy}>
          Salva la chiave
        </Button>
        <Button
          disabled={!hasKey || busy}
          onClick={() => void run(async () => setTest(await api.testApiKey()))}
        >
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
      </form>
      <div className="mt-3 space-y-2 empty:hidden">
        {busy && <Spinner label="Un momento…" />}
        {test?.ok && <Notice tone="success">Chiave valida: Claude è raggiungibile.</Notice>}
        {test && !test.ok && <Notice tone="error">{test.message ?? "La chiave non funziona."}</Notice>}
        {error && <Notice tone="error">{error}</Notice>}
      </div>
    </Card>
  );
}

/** The user's recordings stay on this Mac; they can all be removed at any time. */
function RecordingsCard({ retentionDays }: { retentionDays: number }) {
  const api = useApi();
  const { announce } = useStatus();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [removed, setRemoved] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);

  const remove = async () => {
    setBusy(true);
    setFailed(false);
    try {
      const count = await api.deleteRecordings();
      setRemoved(count);
      setConfirming(false);
      announce(count === 0 ? "Nessuna registrazione da eliminare." : "Registrazioni eliminate.", {
        tone: "success",
      });
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="Le tue registrazioni">
      <p className="max-w-prose text-[0.9375rem] text-ink-2">
        La tua voce resta su questo Mac: le registrazioni non vengono mai inviate altrove e si
        eliminano da sole dopo {plural(retentionDays, "giorno", "giorni")}. Puoi eliminarle tutte
        adesso: punteggi e progressi restano.
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        {confirming ? (
          <>
            <p className="basis-full text-[0.9375rem] font-medium">
              Elimino tutte le registrazioni? Non si possono recuperare.
            </p>
            <Button variant="danger" disabled={busy} onClick={() => void remove()}>
              {busy ? "Elimino…" : "Sì, elimina tutto"}
            </Button>
            <Button variant="ghost" disabled={busy} onClick={() => setConfirming(false)}>
              Annulla
            </Button>
          </>
        ) : (
          <Button
            icon={<TrashIcon size={18} />}
            onClick={() => {
              setRemoved(null);
              setConfirming(true);
            }}
          >
            Elimina tutte le registrazioni
          </Button>
        )}
      </div>
      <div className="mt-3 space-y-2 empty:hidden">
        {removed !== null && (
          <Notice tone="success">
            {removed === 0
              ? "Non c'erano registrazioni da eliminare."
              : `${plural(removed, "registrazione eliminata", "registrazioni eliminate")}.`}
          </Notice>
        )}
        {failed && <Notice tone="error">Non sono riuscito a eliminare le registrazioni.</Notice>}
      </div>
    </Card>
  );
}
