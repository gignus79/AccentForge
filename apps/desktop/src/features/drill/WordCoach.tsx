import type { Accent, FocusItem, PhonemeScore, PhonemeTip, WordScore } from "@accentforge/contracts";
import { phonemeColor } from "../../components/score";
import { Disclosure } from "../../components/ui";
import { tipById, tipForPhoneme, useGuide } from "../../lib/guide";
import { SoundCard } from "../guide/SoundCard";
import type { ModelAudio } from "./useModelAudio";

export interface WordCoachProps {
  /** The word the user selected in the result, with its phonemes as scored by the engine. */
  word: WordScore;
  accent: Accent;
  /** The engine's "fix this first" list for the attempt: the items of this word are shown. */
  focus: readonly FocusItem[];
  audio: ModelAudio;
  modelsReady: boolean;
}

/** "atteso /θ/, rilevato /t/" for a scorer finding. */
export function findingText(f: Pick<FocusItem, "expected" | "detected" | "error_type">): string {
  if (f.error_type === "insertion") return `suono in più /${f.detected ?? "?"}/`;
  if (f.error_type === "deletion") return `/${f.expected ?? "?"}/ non pronunciato`;
  if (f.error_type === "substitution") {
    return `atteso /${f.expected ?? "?"}/, rilevato /${f.detected ?? "?"}/`;
  }
  return `/${f.expected ?? "?"}/ poco netto`;
}

/** The weakest sound of a word that is not fine, or null when every sound is green. */
function weakest(phonemes: readonly PhonemeScore[]): PhonemeScore | null {
  const weak = phonemes.filter((p) => phonemeColor(p) !== "green");
  return [...weak].sort((a, b) => a.score - b.score)[0] ?? null;
}

/**
 * Coaching for a single word: what to change in the mouth for the sounds the scorer flagged.
 * Everything shown comes from the engine: the finding from the local scorer, the explanation
 * from its articulation guide. The UI only looks the card up, it judges nothing (PRD §1.1).
 */
export function WordCoach({ word, accent, focus, audio, modelsReady }: WordCoachProps) {
  const guide = useGuide();
  const items = focus.filter((f) => f.word_idx === word.idx);

  if (items.length > 0) {
    return (
      <div className="space-y-3">
        {items.map((item) => (
          <Advice
            key={item.phoneme_idx}
            title={item.title_it}
            finding={findingText(item)}
            advice={item.advice_it}
            tip={tipById(guide, item.tip_id)}
            fromEngine
            accent={accent}
            audio={audio}
            modelsReady={modelsReady}
          />
        ))}
      </div>
    );
  }

  // Not among the first things to fix, but a sound of this word is still weak: show its card.
  const weak = weakest(word.phonemes);
  const tip = weak ? tipForPhoneme(guide, weak.expected) : null;
  if (!weak || !tip) return null;
  return (
    <Advice
      title={tip.title_it}
      finding={findingText(weak)}
      advice={tip.how_it}
      tip={tip}
      accent={accent}
      audio={audio}
      modelsReady={modelsReady}
    />
  );
}

function Advice({
  title,
  finding,
  advice,
  tip,
  fromEngine = false,
  accent,
  audio,
  modelsReady,
}: {
  title: string;
  finding: string;
  advice: string;
  tip: PhonemeTip | null;
  /** The advice was composed by the engine: it already carries the note about the accent. */
  fromEngine?: boolean;
  accent: Accent;
  audio: ModelAudio;
  modelsReady: boolean;
}) {
  return (
    <div className="rounded-control bg-brand-soft p-3.5">
      <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className="font-semibold text-brand-ink">{title}</span>
        <span className="font-ipa text-sm text-ink-2">{finding}</span>
      </p>
      <p className="mt-1 text-[0.9375rem] leading-relaxed">{advice}</p>
      {tip && (
        <Disclosure summary="Esercizi per questo suono" className="mt-3 bg-surface">
          <SoundCard
            tip={tip}
            accent={accent}
            audio={audio}
            modelsReady={modelsReady}
            omitHow={advice.includes(tip.how_it)}
            omitAccentNote={fromEngine}
          />
        </Disclosure>
      )}
    </div>
  );
}
