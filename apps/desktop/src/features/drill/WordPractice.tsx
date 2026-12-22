import type { Accent, FocusItem, WordScore } from "@accentforge/contracts";
import { useEffect, useId, useRef, useState } from "react";
import { formatClock } from "../../audio/level";
import { type Recording, playSamples } from "../../audio/recorder";
import { LevelMeter, RecordButton } from "../../components/RecordButton";
import { ScoreRing } from "../../components/ScoreRing";
import { ChevronLeftIcon, SpeakerIcon, StopIcon, VoiceIcon } from "../../components/icons";
import { SCORE_TONES, type ScoreColor, StateBadge } from "../../components/score";
import { useStatus } from "../../components/status";
import { Button, Kbd, Notice } from "../../components/ui";
import { AUDIO, SCORE, UI } from "../../config";
import { scoreDelta, scoreDeltaSentence } from "../../lib/text";
import { PhonemeChips } from "./PhonemeChips";
import { WordCoach } from "./WordCoach";
import { useAttempt, usePushToTalk } from "./useAttempt";
import type { ModelAudio } from "./useModelAudio";

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

interface Try {
  id: number;
  score: number;
  color: ScoreColor;
  words: WordScore[];
  focus: FocusItem[];
  /** Green attempts in a row at this word, and whether that reaches the engine's bar. */
  streak: number;
  mastered: boolean;
  recording: Recording;
}

interface Props {
  /** The word to practise, as written in the sentence. */
  word: string;
  accent: Accent;
  /** Word attempts are saved in the same practice session as the sentence. */
  sessionId: number | null;
  audio: ModelAudio;
  modelsReady: boolean;
  onSession: (sessionId: number) => void;
  onClose: () => void;
}

/**
 * Mini-loop on one word: listen to the model, record just that word, see its sounds, repeat.
 * The word is scored by the same local scorer as a sentence (an attempt whose text is the word).
 */
export function WordPractice({ word, accent, sessionId, audio, modelsReady, onSession, onClose }: Props) {
  const { announce } = useStatus();
  const [tries, setTries] = useState<Try[]>([]); // latest first
  const [minePlaying, setMinePlaying] = useState(false);
  const region = useRef<HTMLDivElement>(null);
  const headingId = useId();
  const hintId = useId();

  const attempt = useAttempt({
    text: word,
    accent,
    sessionId,
    kind: "word",
    onScored: (scored, recording) => {
      onSession(scored.session_id);
      const { overall_score: score, color, words } = scored.result;
      setTries((prev) =>
        [
          {
            id: scored.attempt_id,
            score,
            color,
            words,
            focus: scored.focus,
            streak: scored.green_streak,
            mastered: scored.mastered,
            recording,
          },
          ...prev,
        ].slice(0, UI.wordAttemptsShown),
      );
      announce(
        `${word}: ${Math.round(score)} su ${SCORE.max}, ${SCORE_TONES[color].label}.${
          scored.mastered ? " Parola a posto." : ""
        }`,
      );
    },
  });
  usePushToTalk(
    modelsReady,
    () => void attempt.start(false),
    () => void attempt.stop(),
  );

  // The panel appears in place of a button: focus moves to it, so Space records straight away.
  useEffect(() => {
    region.current?.focus();
  }, []);

  const latest = tries[0];
  const delta = latest ? scoreDeltaSentence(scoreDelta(latest.score, tries[1]?.score)) : null;
  const model = audio.state?.text === word ? audio.state.status : null;
  const recording = attempt.phase === "recording";

  const playMine = async (mine: Recording) => {
    audio.stop();
    setMinePlaying(true);
    try {
      await playSamples(mine.samples, mine.sampleRate);
    } finally {
      setMinePlaying(false);
    }
  };

  return (
    <div
      ref={region}
      tabIndex={-1}
      role="group"
      aria-labelledby={headingId}
      className="rounded-card bg-sunken p-4 outline-none"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 id={headingId} className="font-semibold">
          Solo la parola{" "}
          <span lang="en" className="font-display text-lg">
            {word}
          </span>
        </h4>
        <Button size="sm" variant="ghost" icon={<ChevronLeftIcon size={16} />} onClick={onClose}>
          Torna alla frase
        </Button>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-3">
        <Button
          icon={model === "playing" ? <StopIcon size={18} /> : <SpeakerIcon size={18} />}
          disabled={!modelsReady || model === "loading" || attempt.phase !== "idle"}
          onClick={() => (model === "playing" ? audio.stop() : void audio.play(word))}
        >
          {model === "playing" ? "Ferma" : "Ascolta"}
        </Button>
        <RecordButton
          size="md"
          state={recording ? "recording" : attempt.phase === "scoring" ? "busy" : "idle"}
          level={attempt.level}
          disabled={!modelsReady}
          idleLabel={`Registra la parola ${word}`}
          describedBy={hintId}
          onStart={() => {
            audio.stop();
            void attempt.start(true);
          }}
          onStop={() => void attempt.stop()}
        />
        <div id={hintId} className="min-w-0 text-sm text-ink-2">
          {recording ? (
            <div className="flex items-center gap-2">
              <span role="timer" aria-label="Durata della registrazione" className="font-medium tabular-nums text-ink">
                {formatClock(attempt.elapsedMs)} di {formatClock(AUDIO.maxRecordSeconds * 1000)}
              </span>
              <LevelMeter level={attempt.level} className="w-20" />
            </div>
          ) : attempt.phase === "scoring" ? (
            "Valutazione in corso…"
          ) : (
            <>
              Registra, oppure tieni premuto <Kbd>Spazio</Kbd> mentre parli
            </>
          )}
        </div>
      </div>

      {attempt.error && (
        <Notice tone="warn" className="mt-3">
          {attempt.error}
        </Notice>
      )}

      {latest && (
        <div className="mt-4 space-y-4 border-t border-line pt-4">
          <div className="flex flex-wrap items-center gap-4">
            <ScoreRing
              key={latest.id}
              score={latest.score}
              color={latest.color}
              size={76}
              showState={false}
              label={`Punteggio della parola ${word}`}
            />
            <div className="min-w-0 space-y-2">
              <div className="flex flex-wrap items-center gap-2.5">
                <StateBadge color={latest.color} />
                <Button
                  size="sm"
                  icon={<VoiceIcon size={16} />}
                  disabled={minePlaying}
                  onClick={() => void playMine(latest.recording)}
                >
                  Riascoltati
                </Button>
              </div>
              {delta && <p className="text-sm text-ink-2">{capitalize(delta)}</p>}
            </div>
          </div>
          {latest.mastered && (
            <Notice tone="success">
              Parola a posto: {latest.streak} tentativi verdi di fila. Torna alla frase e riprovala
              intera.
            </Notice>
          )}
          <PhonemeChips phonemes={latest.words.flatMap((w) => w.phonemes)} />
          {latest.words.map((w) => (
            <WordCoach
              key={w.idx}
              word={w}
              accent={accent}
              focus={latest.focus}
              audio={audio}
              modelsReady={modelsReady}
            />
          ))}
          {tries.length > 1 && (
            <p className="text-sm text-ink-2">
              Ultimi tentativi:{" "}
              <span className="font-medium tabular-nums text-ink">
                {[...tries]
                  .reverse()
                  .map((t) => Math.round(t.score))
                  .join(", ")}
              </span>
            </p>
          )}
        </div>
      )}
    </div>
  );
}
