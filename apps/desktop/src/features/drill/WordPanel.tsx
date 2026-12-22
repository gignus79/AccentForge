import type { Accent, FocusItem, WordScore } from "@accentforge/contracts";
import { useEffect, useId, useRef } from "react";
import { type Recording, playSamples } from "../../audio/recorder";
import { sliceMs } from "../../audio/wav";
import { MicIcon } from "../../components/icons";
import { StateBadge } from "../../components/score";
import { Button } from "../../components/ui";
import { SCORE, UI } from "../../config";
import { scoreDelta } from "../../lib/text";
import { ListenPair } from "./ListenPair";
import { PhonemeChips } from "./PhonemeChips";
import { WordCoach } from "./WordCoach";
import { WordPractice } from "./WordPractice";
import type { ModelAudio } from "./useModelAudio";

interface Props {
  word: WordScore;
  /** The engine's "fix this first" list of the attempt. */
  focus: readonly FocusItem[];
  /** Score of the same word in the previous attempt at this sentence, when there is one. */
  previousScore: number | null;
  /** The recording of the whole sentence: the word is a slice of it. */
  recording: Recording;
  accent: Accent;
  audio: ModelAudio;
  sessionId: number | null;
  modelsReady: boolean;
  /** The single-word loop is open. */
  practising: boolean;
  onPractise: (on: boolean) => void;
  onSession: (sessionId: number) => void;
}

/** Detail of the word selected in the result: its sounds, A/B listening, single-word practice. */
export function WordPanel({
  word,
  focus,
  previousScore,
  recording,
  accent,
  audio,
  sessionId,
  modelsReady,
  practising,
  onPractise,
  onSession,
}: Props) {
  const headingId = useId();
  const practiseButton = useRef<HTMLButtonElement>(null);
  const wasPractising = useRef(false);

  // Closing the single-word loop gives focus back to the button that opened it.
  useEffect(() => {
    if (wasPractising.current && !practising) practiseButton.current?.focus();
    wasPractising.current = practising;
  }, [practising]);

  const hasTiming = word.start_ms !== null && word.end_ms !== null;
  const playMine = async () => {
    if (word.start_ms === null || word.end_ms === null) return;
    // A little margin: a word cut exactly at its edges sounds clipped.
    const slice = sliceMs(
      recording.samples,
      recording.sampleRate,
      word.start_ms - UI.wordSlicePadMs,
      word.end_ms + UI.wordSlicePadMs,
    );
    await playSamples(slice, recording.sampleRate);
  };
  const delta = scoreDelta(word.score, previousScore);

  return (
    <section aria-labelledby={headingId} className="rounded-card border border-line p-4 md:p-5">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          <h3 id={headingId} lang="en" className="font-display text-2xl font-semibold">
            {word.word}
          </h3>
          <StateBadge color={word.color} />
          <span className="text-sm text-ink-2 tabular-nums">
            {Math.round(word.score)} su {SCORE.max}
            {delta && previousScore !== null && (
              <span
                className={`ml-2 font-medium ${
                  delta.startsWith("+") ? "text-good-ink" : delta.startsWith("−") ? "text-off-ink" : ""
                }`}
              >
                <span aria-hidden="true">{delta === "=" ? "come prima" : `${delta} rispetto a prima`}</span>
                <span className="sr-only">
                  , nel tentativo precedente {Math.round(previousScore)} su {SCORE.max}
                </span>
              </span>
            )}
          </span>
        </div>
        <ListenPair
          what={`parola ${word.word}`}
          modelText={word.word}
          audio={audio}
          onMine={playMine}
          mineDisabled={!hasTiming}
          modelDisabled={!modelsReady}
        />
      </div>

      <div className="mt-4 space-y-4">
        <PhonemeChips phonemes={word.phonemes} />
        <WordCoach word={word} accent={accent} focus={focus} audio={audio} modelsReady={modelsReady} />

        <div>
          {practising ? (
            <WordPractice
              key={word.word}
              word={word.word}
              accent={accent}
              sessionId={sessionId}
              audio={audio}
              modelsReady={modelsReady}
              onSession={onSession}
              onClose={() => onPractise(false)}
            />
          ) : (
            <Button
              ref={practiseButton}
              variant="soft"
              icon={<MicIcon size={18} />}
              onClick={() => onPractise(true)}
            >
              Allena solo questa parola
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}
