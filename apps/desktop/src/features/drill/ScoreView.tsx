import type { Accent, DrillAttemptResponse } from "@accentforge/contracts";
import { useRef, useState } from "react";
import { type Recording, playSamples } from "../../audio/recorder";
import { ScoreRing } from "../../components/ScoreRing";
import { CheckIcon, ChevronRightIcon, RetryIcon } from "../../components/icons";
import { type ScoreColor, StateBadge } from "../../components/score";
import { Button, Disclosure, Notice, Tag } from "../../components/ui";
import { SCORE } from "../../config";
import { TAB_STOP } from "../../lib/a11y";
import { scoreDelta, scoreDeltaSentence } from "../../lib/text";
import { FluencyPanel } from "./FluencyPanel";
import { ListenPair } from "./ListenPair";
import { findingText } from "./WordCoach";
import { WordPanel } from "./WordPanel";
import { WordTokens, worstWord } from "./WordTokens";
import type { ModelAudio } from "./useModelAudio";

interface Props {
  attempt: DrillAttemptResponse;
  recording: Recording;
  accent: Accent;
  audio: ModelAudio;
  sessionId: number | null;
  modelsReady: boolean;
  /** The transcription model is loaded: rhythm can be analysed. */
  asrReady: boolean;
  /** A recording or a scoring is running: no new one can start. */
  busy: boolean;
  practising: boolean;
  onPractise: (on: boolean) => void;
  onSession: (sessionId: number) => void;
  onRetry: () => void;
  /** Null when the group has no other sentence. */
  onNext: (() => void) | null;
}

/** What each state means for the learner (the thresholds live in the engine). */
const LEGEND: readonly (readonly [ScoreColor, string])[] = [
  ["green", "suono corretto"],
  ["yellow", "vicino, da rifinire"],
  ["red", "diverso da quello atteso"],
];

/**
 * The result of one attempt, straight from the local scorer (PRD §5.2): overall score, what to
 * fix first, one token per word, detail of the selected word, A/B listening.
 * Render with key={attempt_id}.
 */
export function ScoreView({
  attempt,
  recording,
  accent,
  audio,
  sessionId,
  modelsReady,
  asrReady,
  busy,
  practising,
  onPractise,
  onSession,
  onRetry,
  onNext,
}: Props) {
  const { result, previous_overall_score, previous_word_scores, best_previous_score, focus } = attempt;
  const [selected, setSelected] = useState<number | null>(
    () => focus[0]?.word_idx ?? worstWord(result.words),
  );
  const panel = useRef<HTMLDivElement>(null);
  const word = result.words.find((w) => w.idx === selected) ?? null;
  const delta = scoreDelta(result.overall_score, previous_overall_score);
  const deltaText = scoreDeltaSentence(delta);
  const good = result.color === "green";
  const record =
    best_previous_score !== null && Math.round(result.overall_score) > Math.round(best_previous_score);

  const select = (idx: number) => {
    if (idx !== selected) onPractise(false);
    setSelected(idx);
  };

  const openFocus = (idx: number) => {
    select(idx);
    panel.current?.scrollIntoView({ block: "nearest" });
    panel.current?.focus();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
        <ScoreRing score={result.overall_score} color={result.color} label="Punteggio della frase" />
        <div className="min-w-0 flex-1 space-y-3">
          <div className="space-y-1.5">
            <p
              className={`text-[0.9375rem] font-medium ${
                delta?.startsWith("+") ? "text-good-ink" : delta?.startsWith("−") ? "text-off-ink" : "text-ink-2"
              }`}
            >
              {deltaText
                ? capitalize(deltaText)
                : best_previous_score !== null
                  ? "Primo tentativo di questa sessione"
                  : "Primo tentativo su questa frase"}
            </p>
            {record ? (
              <Tag tone="good">
                <CheckIcon size={12} strokeWidth={3} />
                Nuovo record su questa frase
              </Tag>
            ) : (
              best_previous_score !== null && (
                <p className="text-sm text-ink-2 tabular-nums">
                  Il tuo record su questa frase: {Math.round(best_previous_score)} su {SCORE.max}
                </p>
              )
            )}
          </div>
          <ListenPair
            what="frase intera"
            modelText={result.text}
            audio={audio}
            onMine={() => playSamples(recording.samples, recording.sampleRate)}
            modelDisabled={!modelsReady}
          />
        </div>
      </div>

      {attempt.mastered && (
        <Notice tone="success">
          Frase a posto: {attempt.green_streak} tentativi verdi di fila, senza parole da rivedere.
          {onNext ? " Puoi passare alla prossima." : ""}
        </Notice>
      )}

      {focus.length > 0 && (
        <section aria-label="Da sistemare per primi" className="space-y-2">
          <h3 className="font-semibold">Da sistemare per primi</h3>
          <ol className="space-y-1.5">
            {focus.map((f, i) => (
              <li key={`${f.word_idx}-${f.phoneme_idx}`}>
                <button
                  type="button"
                  tabIndex={TAB_STOP}
                  onClick={() => openFocus(f.word_idx)}
                  className="flex min-h-11 w-full items-center gap-3 rounded-control border border-line px-3 py-2 text-left transition-colors hover:bg-sunken"
                >
                  <span
                    aria-hidden="true"
                    className="flex size-6 shrink-0 items-center justify-center rounded-full bg-brand-soft text-xs font-bold text-brand-ink"
                  >
                    {i + 1}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span lang="en" className="font-display text-lg font-semibold">
                      {f.word}
                    </span>
                    <span className="text-[0.9375rem] text-ink-2">: {f.title_it}</span>
                    <span className="block font-ipa text-sm text-ink-2">{findingText(f)}</span>
                  </span>
                  <ChevronRightIcon size={18} className="shrink-0 text-ink-3" />
                </button>
              </li>
            ))}
          </ol>
        </section>
      )}

      <div className="space-y-3">
        <p className="text-sm text-ink-2">Scegli una parola per vedere i suoni uno per uno.</p>
        <WordTokens
          words={result.words}
          selected={selected}
          onSelect={select}
          label="Parole della frase"
        />
        <ul aria-label="Legenda" className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-ink-2">
          {LEGEND.map(([color, meaning]) => (
            <li key={color} className="inline-flex items-center gap-1.5">
              <StateBadge color={color} />
              {meaning}
            </li>
          ))}
        </ul>
      </div>

      <div ref={panel} tabIndex={-1} className="scroll-mt-4 outline-none">
        {word && (
          <WordPanel
            word={word}
            focus={focus}
            previousScore={previous_word_scores?.[word.idx] ?? null}
            recording={recording}
            accent={accent}
            audio={audio}
            sessionId={sessionId}
            modelsReady={modelsReady}
            practising={practising}
            onPractise={onPractise}
            onSession={onSession}
          />
        )}
      </div>

      <Disclosure summary="Ritmo e pause">
        <FluencyPanel key={attempt.attempt_id} attemptId={attempt.attempt_id} asrReady={asrReady} />
      </Disclosure>

      <div className="flex flex-wrap gap-3 border-t border-line pt-5">
        <Button
          variant={good ? "secondary" : "primary"}
          icon={<RetryIcon size={18} />}
          disabled={busy || !modelsReady}
          onClick={onRetry}
        >
          Riprova
        </Button>
        {onNext && (
          <Button variant={good ? "primary" : "secondary"} disabled={busy} onClick={onNext}>
            Frase successiva
          </Button>
        )}
      </div>
    </div>
  );
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
