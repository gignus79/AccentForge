import type { Accent, DrillAttemptResponse, SentencesResponse, UserSettings } from "@accentforge/contracts";
import { useCallback, useEffect, useRef, useState } from "react";
import { Recorder, type Recording } from "../../audio/recorder";
import { Button, Card, Notice, Spinner } from "../../components/ui";
import { TTS_SPEEDS } from "../../config";
import { ApiError } from "../../lib/api";
import { useApi } from "../../lib/apiContext";
import { AUDIO_ERROR_MESSAGES } from "../../lib/text";
import { CoachingPanel } from "./CoachingPanel";
import { ScoreView } from "./ScoreView";
import { SentencePicker } from "./SentencePicker";

type Phase = "idle" | "recording" | "scoring";

/** Listen → record → colors → coaching (PRD §5.2, Phase 1 DoD). */
export function DrillScreen({ modelsReady }: { modelsReady: boolean }) {
  const api = useApi();
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [sentences, setSentences] = useState<SentencesResponse | null>(null);
  const [target, setTarget] = useState("");
  const [sessionId, setSessionId] = useState<number | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [level, setLevel] = useState(-Infinity);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ attempt: DrillAttemptResponse; recording: Recording } | null>(null);
  const [modelBusy, setModelBusy] = useState(false);
  const recorder = useRef(new Recorder());
  const modelAudio = useRef(new Map<string, string>()); // text|accent|speed → object URL

  const loadSentences = useCallback(() => {
    api.sentences().then(setSentences).catch(() => setError("Impossibile caricare le frasi."));
  }, [api]);

  useEffect(() => {
    api
      .settings()
      .then((s) => setSettings(s.settings))
      .catch(() => setError("Impossibile leggere le impostazioni."));
    loadSentences();
  }, [api, loadSentences]);

  // Until the user picks one, the first curated sentence.
  const current = target || (sentences?.groups[0]?.sentences[0]?.text ?? "");
  const accent: Accent = settings?.accent ?? "en-US";
  const speed = settings?.tts_speed ?? 1;

  const save = async (update: Partial<UserSettings>) => {
    const res = await api.saveSettings(update);
    setSettings(res.settings);
  };

  const selectTarget = (text: string) => {
    setTarget(text);
    setResult(null);
    setError(null);
  };

  const playModel = async () => {
    if (!current) return;
    const key = `${current}|${accent}|${speed}`;
    setModelBusy(true);
    try {
      let url = modelAudio.current.get(key);
      if (!url) {
        url = URL.createObjectURL(await api.tts(current, accent, speed));
        modelAudio.current.set(key, url);
      }
      await new Audio(url).play();
    } catch (e) {
      setError(e instanceof ApiError && e.status === 503 ? "La voce modello si sta ancora caricando." : "Riproduzione non riuscita.");
    } finally {
      setModelBusy(false);
    }
  };

  const stopAndScore = useCallback(async () => {
    if (!recorder.current.active) return;
    setPhase("scoring");
    setLevel(-Infinity);
    try {
      const recording = await recorder.current.stop();
      const out = await api.attempt(recording.wav, current, accent, sessionId);
      if (out.ok) {
        setSessionId(out.attempt.session_id);
        setResult({ attempt: out.attempt, recording });
      } else if ("audioError" in out) {
        setError(AUDIO_ERROR_MESSAGES[out.audioError.code]);
      } else if (out.status === 503) {
        setError("Il modello di valutazione si sta ancora caricando: riprova tra qualche secondo.");
      } else {
        setError(`Valutazione non riuscita (${out.status}). ${out.message}`);
      }
    } catch {
      setError("Valutazione non riuscita: il motore locale non risponde.");
    } finally {
      setPhase("idle");
    }
  }, [api, current, accent, sessionId]);

  const startRecording = useCallback(
    async (handsFree: boolean) => {
      if (phase !== "idle" || !current) return;
      setError(null);
      try {
        await recorder.current.start(handsFree, {
          onLevel: setLevel,
          onAutoStop: () => void stopAndScore(),
        });
        setPhase("recording");
      } catch {
        await recorder.current.cancel();
        setError("Microfono non disponibile: controlla il permesso in Impostazioni di Sistema › Privacy › Microfono.");
      }
    },
    [phase, current, stopAndScore],
  );

  // Push-to-talk: hold the space bar (ignored while typing).
  useEffect(() => {
    const typing = (e: KeyboardEvent) =>
      e.target instanceof HTMLElement && ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName);
    const down = (e: KeyboardEvent) => {
      if (e.code !== "Space" || e.repeat || typing(e) || !modelsReady) return;
      e.preventDefault();
      void startRecording(false);
    };
    const up = (e: KeyboardEvent) => {
      if (e.code !== "Space" || typing(e)) return;
      e.preventDefault();
      void stopAndScore();
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, [startRecording, stopAndScore, modelsReady]);

  if (!settings || !sentences) {
    return error ? <Notice tone="error">{error}</Notice> : <Spinner label="Caricamento…" />;
  }

  return (
    <div className="space-y-5">
      <Card
        title="Frase"
        actions={
          <div className="flex items-center gap-2">
            <Segmented
              value={accent}
              options={[
                ["en-US", "US"],
                ["en-GB", "UK"],
              ]}
              onChange={(a) => void save({ accent: a })}
            />
            <Segmented
              value={speed}
              options={TTS_SPEEDS.map((s) => [s, `${s}×`] as const)}
              onChange={(s) => void save({ tts_speed: s })}
            />
          </div>
        }
      >
        <SentencePicker
          sentences={sentences}
          selected={current}
          onSelect={selectTarget}
          onSentencesChanged={loadSentences}
        />
      </Card>

      <Card>
        <p className="mb-4 text-2xl leading-snug font-medium">{current || "Scegli una frase"}</p>
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={() => void playModel()} disabled={!current || modelBusy || !modelsReady}>
            {modelBusy ? <Spinner /> : "▶"} Ascolta
          </Button>
          {phase === "recording" ? (
            <Button variant="danger" onClick={() => void stopAndScore()}>
              ■ Stop
            </Button>
          ) : (
            <Button
              variant="primary"
              onClick={() => void startRecording(true)}
              disabled={!current || phase !== "idle" || !modelsReady}
            >
              ● Registra
            </Button>
          )}
          {phase === "recording" && <LevelMeter dbfs={level} />}
          {phase === "scoring" && <Spinner label="Valutazione…" />}
          {phase === "idle" && (
            <span className="text-sm text-stone-500">
              oppure tieni premuto <kbd className="rounded bg-stone-200 px-1.5 py-0.5 text-xs">Spazio</kbd>
            </span>
          )}
        </div>
        {!modelsReady && <p className="mt-3 text-sm text-stone-500">Attendi il caricamento dei modelli…</p>}
        {error && (
          <div className="mt-4">
            <Notice tone="warn">{error}</Notice>
          </div>
        )}
      </Card>

      {result && (
        <>
          <Card title="Risultato">
            <ScoreView attempt={result.attempt} recording={result.recording} onPlayModel={() => void playModel()} />
          </Card>
          <Card title="Coaching">
            <CoachingPanel key={result.attempt.attempt_id} attemptId={result.attempt.attempt_id} />
          </Card>
        </>
      )}
    </div>
  );
}

function Segmented<T extends string | number>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="flex rounded-lg bg-stone-100 p-0.5">
      {options.map(([v, label]) => (
        <button
          key={String(v)}
          type="button"
          onClick={() => onChange(v)}
          className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
            v === value ? "bg-white shadow-sm" : "text-stone-500 hover:text-stone-900"
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/** Live input level, so the user sees the microphone is working. */
function LevelMeter({ dbfs }: { dbfs: number }) {
  const floor = -60;
  const pct = Number.isFinite(dbfs) ? Math.max(0, Math.min(100, ((dbfs - floor) / -floor) * 100)) : 0;
  return (
    <div className="flex items-center gap-2 text-sm text-rose-700">
      <span className="size-2.5 animate-pulse rounded-full bg-rose-600" />
      <div className="h-2 w-40 overflow-hidden rounded-full bg-stone-200">
        <div className="h-full bg-rose-500 transition-[width] duration-75" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
