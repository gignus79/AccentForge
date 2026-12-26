// One microphone cycle (record → hand the recording over), shared by the drill, the single-word
// practice and the conversation. Also the push-to-talk key.
import { useCallback, useEffect, useRef, useState } from "react";
import { useStatus } from "../components/status";
import { AUDIO } from "../config";
import { LevelSignal } from "./level";
import { type Heard, Recorder, type RecorderLimits, type Recording } from "./recorder";

export type MicPhase = "idle" | "recording" | "processing";

export interface MicOptions {
  /** False while there is nothing to record for: start() does nothing. */
  enabled: boolean;
  /** Maximum length and silence that ends a hands-free recording (default: the drill's). */
  limits?: RecorderLimits;
  /** Announced to screen readers when the recording ends. */
  stoppedMessage: string;
  /**
   * Receives a finished recording, unless it holds only the room or comes from a microphone
   * that sends nothing: those end in a message instead. The phase stays "processing"
   * until the promise settles; it resolves to a message to show the user when something went
   * wrong, else null.
   */
  onRecorded: (recording: Recording) => Promise<string | null>;
}

const MIC_UNAVAILABLE =
  "Microfono non disponibile: controlla il permesso in Impostazioni di Sistema › Privacy e sicurezza › Microfono.";
const RECORDING_FAILED = "Registrazione non riuscita. Riprova.";
const RELEASED_TOO_SOON = "Tieni premuto Spazio mentre parli e rilascialo alla fine.";

/** Why a recording is not handed over: nobody spoke, or the microphone sent nothing. */
export function notHeardMessage(heard: Extract<Heard, "nothing" | "no_signal">, device: string): string {
  const name = device ? ` «${device}»` : "";
  return heard === "no_signal"
    ? `Dal microfono${name} non arriva alcun segnale. Scegline un altro in Impostazioni › Microfono.`
    : `Non ti ho sentito: parla più vicino al microfono${name}. Puoi provarlo in Impostazioni › Microfono.`;
}

export function useMic(options: MicOptions) {
  const { announce } = useStatus();
  const [recorder] = useState(() => new Recorder());
  const [level] = useState(() => new LevelSignal());
  const [phase, setPhase] = useState<MicPhase>("idle");
  const [elapsedMs, setElapsedMs] = useState(0);
  const [error, setError] = useState<string | null>(null);

  // Handlers read the latest options and phase without being re-created on every render.
  const latest = useRef(options);
  const phaseNow = useRef<MicPhase>("idle");
  const starting = useRef(false);
  const stopRequested = useRef(false);
  useEffect(() => {
    latest.current = options;
  });

  const go = useCallback((next: MicPhase) => {
    phaseNow.current = next;
    setPhase(next);
  }, []);

  const stop = useCallback(async () => {
    if (starting.current) {
      stopRequested.current = true; // released before the microphone opened
      return;
    }
    if (phaseNow.current !== "recording") return;
    go("processing");
    level.set(-Infinity);
    announce(latest.current.stoppedMessage);
    try {
      const recording = await recorder.stop();
      setError(
        recording.heard === "nothing" || recording.heard === "no_signal"
          ? notHeardMessage(recording.heard, recording.device)
          : await latest.current.onRecorded(recording),
      );
    } catch {
      setError(RECORDING_FAILED);
    } finally {
      go("idle");
    }
  }, [announce, go, level, recorder]);

  /** `handsFree`: stop by itself after a silence. Otherwise the caller stops (push-to-talk). */
  const start = useCallback(
    async (handsFree: boolean) => {
      if (starting.current || phaseNow.current !== "idle" || !latest.current.enabled) return;
      setError(null);
      setElapsedMs(0);
      starting.current = true;
      stopRequested.current = false;
      try {
        const input = await recorder.start(
          handsFree,
          { onLevel: (dbfs) => level.set(dbfs), onAutoStop: () => void stop() },
          latest.current.limits,
        );
        if (input.missing) {
          announce(`Il microfono scelto («${input.missing}») non è collegato: uso quello predefinito.`, {
            visible: true,
          });
        }
      } catch {
        await recorder.cancel();
        starting.current = false;
        setError(MIC_UNAVAILABLE);
        return;
      }
      starting.current = false;
      if (stopRequested.current) {
        await recorder.cancel();
        setError(RELEASED_TOO_SOON);
        return;
      }
      go("recording");
      announce("Registrazione avviata.");
    },
    [announce, go, level, recorder, stop],
  );

  /** Drops the recording in progress without handing it over. */
  const cancel = useCallback(async () => {
    if (phaseNow.current !== "recording") return;
    await recorder.cancel();
    level.set(-Infinity);
    go("idle");
    announce("Registrazione annullata.");
  }, [announce, go, level, recorder]);

  useEffect(() => {
    if (phase !== "recording") return;
    const t0 = performance.now();
    const timer = setInterval(() => setElapsedMs(performance.now() - t0), AUDIO.timerTickMs);
    return () => clearInterval(timer);
  }, [phase]);

  // Leaving the screen mid-recording releases the microphone.
  useEffect(() => () => void recorder.cancel(), [recorder]);

  const clearError = useCallback(() => setError(null), []);
  return { phase, level, elapsedMs, error, clearError, start, stop, cancel };
}

export type Mic = ReturnType<typeof useMic>;

const INTERACTIVE =
  'button, a[href], input, select, textarea, summary, [role="radio"], [contenteditable="true"], dialog[open]';

/**
 * Push-to-talk: hold the space bar to record, release to stop (PRD §5.2). Space keeps its normal
 * meaning on focused controls (buttons, fields, the options of a group), so keyboard users lose
 * nothing: it records only when focus is on the page itself.
 */
export function usePushToTalk(enabled: boolean, onDown: () => void, onUp: () => void): void {
  // The handlers and the "key is held" flag outlive re-renders: the phase changes (and the
  // component re-renders) between the key going down and coming back up.
  const handlers = useRef({ onDown, onUp });
  const held = useRef(false);
  useEffect(() => {
    handlers.current = { onDown, onUp };
  });

  useEffect(() => {
    if (!enabled) return;
    const onControl = (e: KeyboardEvent) =>
      e.target instanceof Element && e.target.closest(INTERACTIVE) !== null;
    const down = (e: KeyboardEvent) => {
      if (e.code !== "Space") return;
      if (held.current) return e.preventDefault(); // auto-repeat while held: do not scroll
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || onControl(e)) return;
      e.preventDefault();
      held.current = true;
      handlers.current.onDown();
    };
    const up = (e: KeyboardEvent) => {
      if (e.code !== "Space" || !held.current) return;
      e.preventDefault();
      held.current = false;
      handlers.current.onUp();
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      if (held.current) {
        held.current = false;
        handlers.current.onUp(); // disabled mid-hold: never leave a recording running
      }
    };
  }, [enabled]);
}
