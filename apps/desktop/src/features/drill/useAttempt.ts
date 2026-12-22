// One record → score cycle against the engine, shared by the sentence drill and the
// single-word practice.
import type { Accent, DrillAttemptResponse } from "@accentforge/contracts";
import { useEffect, useRef } from "react";
import type { Recording } from "../../audio/recorder";
import { useMic } from "../../audio/useMic";
import { useApi } from "../../lib/apiContext";
import { type AttemptKind, audioErrorMessage } from "../../lib/text";

export { usePushToTalk } from "../../audio/useMic";

export type AttemptPhase = "idle" | "recording" | "scoring";

export interface AttemptTarget {
  /** What the user reads: a sentence or a single word. */
  text: string;
  accent: Accent;
  sessionId: number | null;
  kind: AttemptKind;
  onScored: (attempt: DrillAttemptResponse, recording: Recording) => void;
}

export function useAttempt(target: AttemptTarget) {
  const api = useApi();
  const latest = useRef(target);
  useEffect(() => {
    latest.current = target;
  });

  const mic = useMic({
    enabled: target.text !== "",
    stoppedMessage: "Registrazione terminata. Valutazione in corso.",
    onRecorded: async (recording) => {
      const { text, accent, sessionId, kind, onScored } = latest.current;
      try {
        const out = await api.attempt(recording.wav, text, accent, sessionId);
        if (out.ok) {
          onScored(out.attempt, recording);
          return null;
        }
        if ("audioError" in out) return audioErrorMessage(out.audioError.code, kind);
        if (out.status === 503) {
          return "Il modello di valutazione si sta ancora caricando: riprova tra qualche secondo.";
        }
        return `Valutazione non riuscita (${out.status}). ${out.message}`.trim();
      } catch {
        return "Valutazione non riuscita: il motore locale non risponde.";
      }
    },
  });

  const phase: AttemptPhase = mic.phase === "processing" ? "scoring" : mic.phase;
  return {
    phase,
    level: mic.level,
    elapsedMs: mic.elapsedMs,
    error: mic.error,
    clearError: mic.clearError,
    start: mic.start,
    stop: mic.stop,
  };
}

export type Attempt = ReturnType<typeof useAttempt>;
