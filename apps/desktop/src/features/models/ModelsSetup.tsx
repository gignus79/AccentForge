import type { ComponentStatus, ModelsStatusResponse } from "@accentforge/contracts";
import { useEffect, useState } from "react";
import { DownloadIcon } from "../../components/icons";
import { Button, Notice } from "../../components/ui";
import { MODELS } from "../../config";
import { useApi } from "../../lib/apiContext";
import { componentLabel, formatBytes } from "../../lib/text";

interface Props {
  /** State of the models as the engine's health check reports it. */
  components: readonly ComponentStatus[];
  /** A download or a new load was started: the caller should watch the health check again. */
  onStarted: () => void;
}

/**
 * First-run set-up of the local models (PRD §3.8): what is missing, a button to download it and
 * the progress of each download. Renders nothing once every model is on disk and loading.
 */
export function ModelsSetup({ components, onStarted }: Props) {
  const api = useApi();
  const [status, setStatus] = useState<ModelsStatusResponse | null>(null);
  const [starting, setStarting] = useState(false);
  const [failed, setFailed] = useState(false);

  const needsAttention = components.some((c) => c.status === "not_downloaded" || c.status === "error");

  // A download may already be running (started before the window was reopened).
  useEffect(() => {
    if (!needsAttention) return;
    let cancelled = false;
    api
      .modelsStatus()
      .then((s) => !cancelled && setStatus(s))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [api, needsAttention]);

  const downloading = status?.models.some((m) => m.download.state === "downloading") ?? false;
  useEffect(() => {
    if (!downloading) return;
    const timer = setInterval(() => {
      api
        .modelsStatus()
        .then((s) => {
          setStatus(s);
          // The engine loads a model as soon as its download ends.
          if (!s.models.some((m) => m.download.state === "downloading")) onStarted();
        })
        .catch(() => undefined);
    }, MODELS.statusPollMs);
    return () => clearInterval(timer);
  }, [api, downloading, onStarted]);

  const rows = components
    .map((component) => {
      const download = status?.models.find((m) => m.name === component.name)?.download ?? null;
      const state =
        download?.state === "downloading"
          ? ("downloading" as const)
          : download?.state === "error"
            ? ("download_failed" as const)
            : component.status === "error"
              ? ("load_failed" as const)
              : component.status === "not_downloaded" && download?.state !== "done"
                ? ("missing" as const)
                : null;
      return state ? { component, download, state } : null;
    })
    .filter((row) => row !== null);

  if (rows.length === 0) return null;

  const start = async () => {
    setStarting(true);
    setFailed(false);
    try {
      setStatus(await api.downloadModels());
      onStarted();
    } catch {
      setFailed(true);
    } finally {
      setStarting(false);
    }
  };

  const onlyLoadFailures = rows.every((row) => row.state === "load_failed");

  return (
    <section
      aria-labelledby="models-setup-title"
      className="mb-6 rounded-card border border-line-strong bg-surface p-5 md:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h2 id="models-setup-title" className="font-display text-lg font-semibold">
            {onlyLoadFailures ? "Un modello non si è caricato" : "Mancano i modelli sul tuo Mac"}
          </h2>
          <p className="mt-1 max-w-prose text-[0.9375rem] text-ink-2">
            {onlyLoadFailures
              ? "Riprova a caricarlo: se il problema resta, riavvia l'app."
              : "AccentForge valuta la pronuncia con modelli che girano in locale. Si scaricano una volta sola: serve internet solo per questo passaggio, poi restano sul tuo Mac."}
          </p>
        </div>
        {!downloading && (
          <Button
            variant="primary"
            icon={onlyLoadFailures ? undefined : <DownloadIcon size={18} />}
            disabled={starting}
            onClick={() => void start()}
          >
            {onlyLoadFailures ? "Riprova" : starting ? "Avvio…" : "Scarica i modelli"}
          </Button>
        )}
      </div>

      <ul className="mt-4 space-y-3">
        {rows.map(({ component, download, state }) => {
          const label = componentLabel(component);
          const total = download?.bytes_total ?? null;
          const done = download?.bytes_done ?? 0;
          const percent = total && total > 0 ? Math.min(100, Math.round((done / total) * 100)) : null;
          return (
            <li key={component.name}>
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 text-[0.9375rem]">
                <span className="font-medium first-letter:uppercase">{label}</span>
                <span className="text-sm text-ink-2 tabular-nums">
                  {state === "downloading" &&
                    (total
                      ? `${formatBytes(done)} di ${formatBytes(total)}`
                      : done > 0
                        ? formatBytes(done)
                        : "Preparo lo scaricamento…")}
                  {state === "missing" && "Da scaricare"}
                  {state === "download_failed" && "Scaricamento non riuscito"}
                  {state === "load_failed" && "Non si è caricato"}
                </span>
              </div>
              {state === "downloading" && (
                <div
                  role="progressbar"
                  aria-label={`Scaricamento: ${label}`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={percent ?? undefined}
                  className="mt-1.5 h-2 overflow-hidden rounded-full bg-brand-soft"
                >
                  <div
                    className={`h-full rounded-full bg-brand-gradient ${percent === null ? "w-1/3 animate-pulse" : ""}`}
                    style={percent === null ? undefined : { width: `${percent}%` }}
                  />
                </div>
              )}
              {(state === "download_failed" || state === "load_failed") && (
                <p className="mt-1 text-sm break-words text-off-ink">
                  {(state === "download_failed" ? download?.error : component.error) ??
                    "Errore senza dettagli."}
                </p>
              )}
            </li>
          );
        })}
      </ul>

      {failed && (
        <Notice tone="error" className="mt-4">
          Il motore locale non risponde: riprova tra un momento.
        </Notice>
      )}
    </section>
  );
}
