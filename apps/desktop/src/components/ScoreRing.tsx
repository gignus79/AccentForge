import type { CSSProperties } from "react";
import { SCORE } from "../config";
import { SCORE_TONES, type ScoreColor, StateIcon } from "./score";

export interface ScoreRingProps {
  /** 0–100. */
  score: number;
  color: ScoreColor;
  /** Diameter in CSS pixels. */
  size?: number;
  /** What the score measures, for screen readers ("Punteggio della frase"). */
  label?: string;
  /** Show the state (icon + word) under the number. Off for small rings. */
  showState?: boolean;
  className?: string;
}

const STROKE_RATIO = 0.085;

/** Circular 0–100 gauge. The arc fills once when a new score appears. */
export function ScoreRing({
  score,
  color,
  size = 136,
  label = "Punteggio",
  showState = true,
  className = "",
}: ScoreRingProps) {
  const tone = SCORE_TONES[color];
  const value = Math.max(0, Math.min(SCORE.max, Math.round(score)));
  const stroke = size * STROKE_RATIO;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - value / SCORE.max);

  return (
    <div
      role="img"
      aria-label={`${label}: ${value} su ${SCORE.max}, ${tone.label}`}
      className={`relative inline-flex shrink-0 items-center justify-center ${className}`}
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" strokeWidth={stroke} className="stroke-line" />
        <circle
          key={value}
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className={`animate-ring-fill ${tone.stroke}`}
          style={{ "--ring-length": circumference } as CSSProperties}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center" aria-hidden="true">
        <span
          className="font-display leading-none font-bold tabular-nums"
          style={{ fontSize: size * (showState ? 0.33 : 0.38) }}
        >
          {value}
        </span>
        {showState && (
          <span className={`mt-1 inline-flex items-center gap-1 text-xs font-semibold ${tone.ink}`}>
            <StateIcon color={color} size={12} strokeWidth={2.6} />
            {tone.label}
          </span>
        )}
      </div>
    </div>
  );
}
