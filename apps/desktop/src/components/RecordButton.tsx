import { type CSSProperties, type RefObject, useEffect, useRef } from "react";
import { type LevelSignal, levelFraction } from "../audio/level";
import { AUDIO } from "../config";
import { TAB_STOP } from "../lib/a11y";
import { MicIcon, StopIcon } from "./icons";

/** Writes the live level (0–1) to the `--level` CSS variable of an element. */
function useLevelVar(level: LevelSignal, target: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const write = (dbfs: number) =>
      target.current?.style.setProperty("--level", String(levelFraction(dbfs, AUDIO.meterFloorDbfs)));
    write(level.value);
    return level.subscribe(write);
  }, [level, target]);
}

export type RecordState = "idle" | "recording" | "busy";

export interface RecordButtonProps {
  state: RecordState;
  level: LevelSignal;
  onStart: () => void;
  onStop: () => void;
  disabled?: boolean;
  size?: "md" | "lg";
  /** Accessible name while idle. */
  idleLabel?: string;
  /** Id of a visible hint (e.g. the keyboard shortcut) read after the name. */
  describedBy?: string;
}

const SIZES = { md: { box: "size-16", icon: 26 }, lg: { box: "size-24", icon: 38 } } as const;

/** The round record control: a halo around it follows the microphone level while recording. */
export function RecordButton({
  state,
  level,
  onStart,
  onStop,
  disabled = false,
  size = "lg",
  idleLabel = "Registra",
  describedBy,
}: RecordButtonProps) {
  const root = useRef<HTMLSpanElement>(null);
  useLevelVar(level, root);
  const recording = state === "recording";
  const s = SIZES[size];
  const haloScale = { transform: "scale(calc(1.08 + var(--level, 0) * 0.5))" } satisfies CSSProperties;

  return (
    <span ref={root} className="relative inline-flex items-center justify-center">
      {recording && (
        <span
          aria-hidden="true"
          data-testid="record-halo"
          className={`absolute ${s.box} animate-level-pulse rounded-full bg-danger/25 transition-transform duration-75`}
          style={haloScale}
        />
      )}
      <button
        type="button"
        tabIndex={TAB_STOP}
        aria-label={recording ? "Ferma la registrazione" : state === "busy" ? "Valutazione in corso" : idleLabel}
        aria-describedby={describedBy}
        disabled={disabled || state === "busy"}
        onClick={recording ? onStop : onStart}
        className={`relative inline-flex ${s.box} items-center justify-center rounded-full text-on-brand shadow-pop transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
          recording ? "bg-danger" : "bg-brand-gradient hover:bg-brand-gradient-hover"
        }`}
      >
        {state === "busy" ? (
          <span
            aria-hidden="true"
            className="size-1/3 animate-spin rounded-full border-[3px] border-on-brand/40 border-t-on-brand"
          />
        ) : recording ? (
          <StopIcon size={s.icon} />
        ) : (
          <MicIcon size={s.icon} />
        )}
      </button>
    </span>
  );
}

/** Horizontal input-level bar. `className` sets its width (default w-32). */
export function LevelMeter({ level, className = "w-32" }: { level: LevelSignal; className?: string }) {
  const root = useRef<HTMLDivElement>(null);
  useLevelVar(level, root);
  return (
    <div
      ref={root}
      aria-hidden="true"
      className={`h-2 overflow-hidden rounded-full bg-line ${className}`}
    >
      <div
        className="h-full origin-left rounded-full bg-danger transition-transform duration-75"
        style={{ transform: "scaleX(var(--level, 0))" }}
      />
    </div>
  );
}
