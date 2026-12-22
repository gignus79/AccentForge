import type { WordScore } from "@accentforge/contracts";
import { SCORE_TONES, StateIcon } from "../../components/score";
import { SCORE } from "../../config";
import { TAB_STOP } from "../../lib/a11y";

interface Props {
  words: readonly WordScore[];
  /** `idx` of the open word, or null. */
  selected: number | null;
  onSelect: (idx: number) => void;
  /** Accessible name of the list. */
  label: string;
  size?: "md" | "lg";
}

const TEXT = { md: "text-lg", lg: "text-xl md:text-2xl" } as const;

/**
 * The words of a scored sentence, one button each. The state of a word is given by its icon,
 * its underline style and a spoken label, not by color alone.
 */
export function WordTokens({ words, selected, onSelect, label, size = "lg" }: Props) {
  return (
    <ul aria-label={label} className="flex flex-wrap gap-x-2 gap-y-2.5">
      {words.map((w) => {
        const tone = SCORE_TONES[w.color];
        const active = w.idx === selected;
        return (
          <li key={w.idx}>
            <button
              type="button"
              tabIndex={TAB_STOP}
              aria-pressed={active}
              onClick={() => onSelect(w.idx)}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-control border px-2.5 py-1 transition-shadow ${tone.surface} ${
                active ? "shadow-[0_0_0_2px_var(--af-surface),0_0_0_4px_var(--af-ink)]" : ""
              }`}
            >
              <StateIcon color={w.color} size={14} strokeWidth={2.8} className="shrink-0" />
              <span lang="en" className={`font-display font-semibold ${TEXT[size]} ${tone.mark}`}>
                {w.word}
              </span>
              <span className="sr-only">
                , {Math.round(w.score)} su {SCORE.max}, {tone.label}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** The word to open first: the weakest one, unless every word is fine. */
export function worstWord(words: readonly WordScore[]): number | null {
  const worst = [...words].sort((a, b) => a.score - b.score)[0];
  return worst && worst.color !== "green" ? worst.idx : null;
}
