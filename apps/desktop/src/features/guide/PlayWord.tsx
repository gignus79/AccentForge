import { SpeakerIcon, StopIcon } from "../../components/icons";
import { TAB_STOP } from "../../lib/a11y";
import type { ModelAudio } from "../drill/useModelAudio";

/** An English word the user can hear in the model voice. */
export function PlayWord({
  word,
  audio,
  disabled = false,
}: {
  word: string;
  audio: ModelAudio;
  disabled?: boolean;
}) {
  const state = audio.state?.text === word ? audio.state.status : null;
  return (
    <button
      type="button"
      tabIndex={TAB_STOP}
      disabled={disabled || state === "loading"}
      aria-label={state === "playing" ? `Ferma: ${word}` : `Ascolta: ${word}`}
      onClick={() => (state === "playing" ? audio.stop() : void audio.play(word))}
      className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-3 text-[0.9375rem] font-medium transition-colors hover:bg-sunken disabled:cursor-not-allowed disabled:opacity-50"
    >
      {state === "playing" ? (
        <StopIcon size={14} className="shrink-0 text-brand-ink" />
      ) : (
        <SpeakerIcon size={14} className="shrink-0 text-brand-ink" />
      )}
      <span lang="en">{word}</span>
    </button>
  );
}
