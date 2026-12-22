// How a score state (green / yellow / red from the engine) looks. Color is never the only cue:
// each state has its own icon, text label and underline style.
import type { PhonemeScore, WordScore } from "@accentforge/contracts";
import { SCORE } from "../config";
import { AlmostIcon, CheckIcon, CrossIcon, type IconProps } from "./icons";

export type ScoreColor = WordScore["color"];

export interface ScoreTone {
  /** Italian label, also read by screen readers. */
  label: string;
  /** Soft background + readable ink + border, for tokens and chips. */
  surface: string;
  /** Ink only, on the normal surface. */
  ink: string;
  /** SVG stroke of gauges. */
  stroke: string;
  /** Underline style of a word (see index.css). */
  mark: string;
}

export const SCORE_TONES: Record<ScoreColor, ScoreTone> = {
  green: {
    label: "bene",
    surface: "bg-good-soft text-good-ink border-good",
    ink: "text-good-ink",
    stroke: "stroke-good",
    mark: "",
  },
  yellow: {
    label: "quasi",
    surface: "bg-near-soft text-near-ink border-near",
    ink: "text-near-ink",
    stroke: "stroke-near",
    mark: "mark-near",
  },
  red: {
    label: "da rivedere",
    surface: "bg-off-soft text-off-ink border-off",
    ink: "text-off-ink",
    stroke: "stroke-off",
    mark: "mark-off",
  },
};

const STATE_ICONS = { green: CheckIcon, yellow: AlmostIcon, red: CrossIcon } as const;

export function StateIcon({ color, ...props }: IconProps & { color: ScoreColor }) {
  const Icon = STATE_ICONS[color];
  return <Icon {...props} />;
}

export function colorOfScore(score: number): ScoreColor {
  if (score >= SCORE.green) return "green";
  return score >= SCORE.yellow ? "yellow" : "red";
}

/** A phoneme the scorer flagged (substituted, missing, extra) is never shown as fine. */
export function phonemeColor(p: Pick<PhonemeScore, "score" | "error_type">): ScoreColor {
  const color = colorOfScore(p.score);
  return p.error_type !== "none" && color === "green" ? "yellow" : color;
}

/** Small "icon + label" badge for a state. */
export function StateBadge({ color, className = "" }: { color: ScoreColor; className?: string }) {
  const tone = SCORE_TONES[color];
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold ${tone.surface} ${className}`}
    >
      <StateIcon color={color} size={12} strokeWidth={2.6} />
      {tone.label}
    </span>
  );
}
