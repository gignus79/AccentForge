import { useState } from "react";
import { SpeakerIcon, StopIcon, VoiceIcon } from "../../components/icons";
import { Button } from "../../components/ui";
import type { ModelAudio } from "./useModelAudio";

interface Props {
  /** What is compared, for the accessible names: "frase intera", "parola think". */
  what: string;
  /** Text the model voice says. */
  modelText: string;
  audio: ModelAudio;
  /** Plays the user's own recording of the same text; resolves when it ends. */
  onMine: () => Promise<void>;
  mineDisabled?: boolean;
  modelDisabled?: boolean;
}

/** A/B listening: the model voice next to the user's own recording. */
export function ListenPair({
  what,
  modelText,
  audio,
  onMine,
  mineDisabled = false,
  modelDisabled = false,
}: Props) {
  const [minePlaying, setMinePlaying] = useState(false);
  const model = audio.state?.text === modelText ? audio.state.status : null;

  const playMine = async () => {
    audio.stop();
    setMinePlaying(true);
    try {
      await onMine();
    } finally {
      setMinePlaying(false);
    }
  };

  return (
    <div className="inline-flex flex-wrap items-center gap-2">
      <Button
        size="sm"
        aria-label={model === "playing" ? `Ferma il modello: ${what}` : `Modello: ${what}`}
        icon={
          model === "loading" ? (
            <span
              aria-hidden="true"
              className="size-4 animate-spin rounded-full border-2 border-line border-t-brand"
            />
          ) : model === "playing" ? (
            <StopIcon size={16} />
          ) : (
            <SpeakerIcon size={16} />
          )
        }
        disabled={modelDisabled || model === "loading"}
        onClick={() => (model === "playing" ? audio.stop() : void audio.play(modelText))}
      >
        Modello
      </Button>
      <Button
        size="sm"
        aria-label={`Tu: ${what}`}
        icon={<VoiceIcon size={16} />}
        disabled={mineDisabled || minePlaying}
        onClick={() => void playMine()}
      >
        Tu
      </Button>
    </div>
  );
}
