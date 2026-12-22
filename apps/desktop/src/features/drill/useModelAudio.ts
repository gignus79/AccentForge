// Playback of the model voice (a sentence or a single word) from the engine's /tts, with the
// audio kept in memory so an A/B comparison never waits twice.
import type { Accent } from "@accentforge/contracts";
import { useCallback, useEffect, useState } from "react";
import { ApiError } from "../../lib/api";
import { useApi } from "../../lib/apiContext";

export type ModelAudioState = { text: string; status: "loading" | "playing" } | null;

/** Object URLs by text|accent|speed, plus the one clip that is playing. */
class ModelPlayer {
  private urls = new Map<string, string>();
  private current: HTMLAudioElement | null = null;

  url(key: string): string | undefined {
    return this.urls.get(key);
  }

  remember(key: string, blob: Blob): string {
    const url = URL.createObjectURL(blob);
    this.urls.set(key, url);
    return url;
  }

  /** Starts a clip (stopping the previous one); `onEnd` fires when it finishes by itself. */
  async play(url: string, onEnd: () => void): Promise<void> {
    this.stop();
    const audio = new Audio(url);
    this.current = audio;
    audio.onended = () => {
      if (this.current === audio) {
        this.current = null;
        onEnd();
      }
    };
    await audio.play();
  }

  stop(): void {
    this.current?.pause();
    this.current = null;
  }

  dispose(): void {
    this.stop();
    this.urls.forEach((u) => URL.revokeObjectURL(u));
    this.urls.clear();
  }
}

export function useModelAudio(accent: Accent, speed: number) {
  const api = useApi();
  const [player] = useState(() => new ModelPlayer());
  const [state, setState] = useState<ModelAudioState>(null);
  const [error, setError] = useState<string | null>(null);

  const stop = useCallback(() => {
    player.stop();
    setState(null);
  }, [player]);

  /** Resolves to true when the clip started playing. */
  const play = useCallback(
    async (text: string): Promise<boolean> => {
      if (!text) return false;
      setError(null);
      setState({ text, status: "loading" });
      const key = `${text}|${accent}|${speed}`;
      try {
        const url = player.url(key) ?? player.remember(key, await api.tts(text, accent, speed));
        await player.play(url, () => setState(null));
        setState({ text, status: "playing" });
        return true;
      } catch (e) {
        setState(null);
        setError(
          e instanceof ApiError && e.status === 503
            ? "La voce modello si sta ancora caricando: riprova tra qualche secondo."
            : "Riproduzione non riuscita.",
        );
        return false;
      }
    },
    [api, accent, speed, player],
  );

  useEffect(() => () => player.dispose(), [player]);

  return { state, error, play, stop };
}

export type ModelAudio = ReturnType<typeof useModelAudio>;
