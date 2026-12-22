import type { FluencyMetrics, FluencyResponse } from "@accentforge/contracts";
import { useState } from "react";
import { Button, Notice, Spinner } from "../../components/ui";
import { ApiError } from "../../lib/api";
import { useApi } from "../../lib/apiContext";
import { paceLabel } from "../../lib/text";

/** Pace, pauses, fillers and repeated words, as measured by the engine on a recording. */
export function FluencyFigures({ metrics }: { metrics: FluencyMetrics }) {
  const figures: readonly (readonly [string, string])[] = [
    ["Ritmo", `${Math.round(metrics.wpm)} parole al minuto, ${paceLabel(metrics.pace)}`],
    [
      "Pause",
      metrics.pause_count === 0
        ? "nessuna"
        : `${metrics.pause_count}, la più lunga di ${(metrics.longest_pause_ms / 1000).toFixed(1)} s`,
    ],
    [
      "Riempitivi",
      metrics.filler_count === 0 ? "nessuno" : `${metrics.filler_count} (${metrics.fillers.join(", ")})`,
    ],
    [
      "Parole ripetute",
      metrics.repetition_count === 0
        ? "nessuna"
        : `${metrics.repetition_count} (${metrics.repetitions.join(", ")})`,
    ],
  ];
  return (
    <dl className="grid gap-x-6 gap-y-2 text-[0.9375rem] sm:grid-cols-2">
      {figures.map(([label, value]) => (
        <div key={label} className="flex gap-2">
          <dt className="shrink-0 font-medium">{label}:</dt>
          <dd className="min-w-0 text-ink-2">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * Rhythm of a drill attempt. It needs a transcription of the recording, which takes a moment:
 * it runs only when the user asks, so the score itself is never slowed down.
 * Render with key={attemptId}.
 */
export function FluencyPanel({ attemptId, asrReady }: { attemptId: number; asrReady: boolean }) {
  const api = useApi();
  const [state, setState] = useState<"idle" | "loading" | "failed">("idle");
  const [res, setRes] = useState<FluencyResponse | null>(null);

  const load = async () => {
    setState("loading");
    try {
      setRes(await api.fluency(attemptId));
      setState("idle");
    } catch (e) {
      setState(e instanceof ApiError && e.status === 503 ? "idle" : "failed");
      if (e instanceof ApiError && e.status === 503) {
        setRes({
          status: "unavailable",
          reason: null,
          message: "La trascrizione si sta ancora caricando: riprova tra qualche secondo.",
          transcript: null,
          metrics: null,
          word_check: null,
        });
      }
    }
  };

  if (res?.status === "ok" && res.metrics) {
    const missing = res.word_check?.missing ?? [];
    const extra = res.word_check?.extra ?? [];
    return (
      <div className="space-y-3">
        <FluencyFigures metrics={res.metrics} />
        {res.transcript && (
          <p className="text-[0.9375rem] text-ink-2">
            <span className="font-medium text-ink">Ho capito: </span>
            <span lang="en">“{res.transcript}”</span>
          </p>
        )}
        {(missing.length > 0 || extra.length > 0) && (
          <Notice tone="warn">
            {missing.length > 0 && (
              <p>
                Parole che non ho sentito: <span lang="en">{missing.join(", ")}</span>.
              </p>
            )}
            {extra.length > 0 && (
              <p>
                Parole in più: <span lang="en">{extra.join(", ")}</span>.
              </p>
            )}
          </Notice>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <p className="text-[0.9375rem] text-ink-2">
        Velocità, pause e parole saltate di questo tentativo.
      </p>
      {state === "loading" ? (
        <Spinner label="Analizzo il ritmo…" />
      ) : (
        <Button onClick={() => void load()} disabled={!asrReady}>
          Analizza ritmo e pause
        </Button>
      )}
      {!asrReady && state !== "loading" && (
        <p className="text-sm text-ink-3">La trascrizione non è ancora pronta.</p>
      )}
      {res?.status === "unavailable" && <Notice tone="warn">{res.message}</Notice>}
      {state === "failed" && <Notice tone="warn">Analisi del ritmo non riuscita. Riprova.</Notice>}
    </div>
  );
}
