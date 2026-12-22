import type { PhonemeScore } from "@accentforge/contracts";
import { SCORE_TONES, StateIcon, phonemeColor } from "../../components/score";
import { SCORE } from "../../config";
import { errorTypeLabel } from "../../lib/text";

/** One sentence for a screen reader: "Atteso θ, rilevato t: sostituito, 32 su 100". */
function describe(p: PhonemeScore): string {
  const score = `${Math.round(p.score)} su ${SCORE.max}`;
  if (p.error_type === "insertion") return `Suono in più: ${p.detected ?? "?"}, ${score}`;
  if (p.error_type === "deletion") return `Atteso ${p.expected ?? "?"}, non pronunciato, ${score}`;
  if (p.error_type === "substitution") {
    return `Atteso ${p.expected ?? "?"}, rilevato ${p.detected ?? "?"}: sostituito, ${score}`;
  }
  return `${p.expected ?? "?"}: ${SCORE_TONES[phonemeColor(p)].label}, ${score}`;
}

const ROW = "flex h-7 items-center justify-center font-ipa leading-none";

/**
 * The sounds of a word, one chip each, read like a fraction: the expected sound on top, what the
 * scorer heard below. The outcome is given by icon, score and (for errors) a word, not by color
 * alone.
 */
export function PhonemeChips({
  phonemes,
  className = "",
}: {
  phonemes: readonly PhonemeScore[];
  className?: string;
}) {
  if (phonemes.length === 0) return null;
  return (
    <div className={`flex items-start gap-2 ${className}`}>
      {/* Key for the two rows, aligned with them. */}
      <div aria-hidden="true" className="shrink-0 pt-px text-right text-xs text-ink-3">
        <div className="flex h-7 items-center justify-end">atteso</div>
        <div className="mt-px flex h-7 items-center justify-end">rilevato</div>
      </div>
      <ul className="flex min-w-0 flex-wrap gap-x-1.5 gap-y-3">
        {phonemes.map((p) => {
          const color = phonemeColor(p);
          const tone = SCORE_TONES[color];
          return (
            <li key={p.idx} className="flex w-14 flex-col items-center">
              <span className="sr-only">{describe(p)}</span>
              <div
                aria-hidden="true"
                className={`w-full overflow-hidden rounded-control border text-center ${tone.surface}`}
              >
                <div className={`${ROW} text-xl font-semibold`}>{p.expected ?? "–"}</div>
                <div className={`${ROW} border-t border-current/25 text-base`}>
                  {p.detected ?? "–"}
                </div>
                <div className="flex h-6 items-center justify-center gap-1 border-t border-current/25 text-xs font-semibold tabular-nums">
                  <StateIcon color={color} size={11} strokeWidth={2.8} />
                  {Math.round(p.score)}
                </div>
              </div>
              {p.error_type !== "none" && (
                <span aria-hidden="true" className={`mt-1 text-xs font-medium ${tone.ink}`}>
                  {errorTypeLabel(p.error_type)}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
