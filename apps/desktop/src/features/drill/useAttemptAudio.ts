import { useCallback, useEffect, useRef, useState } from "react";
import { useApi } from "../../lib/apiContext";

/**
 * Plays the user's own recording of a saved attempt (kept on disk by the engine for the
 * retention period chosen in the settings).
 */
export function useAttemptAudio() {
  const api = useApi();
  const [playing, setPlaying] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const clip = useRef<{ audio: HTMLAudioElement; url: string } | null>(null);

  const stop = useCallback(() => {
    const current = clip.current;
    if (!current) return;
    clip.current = null;
    current.audio.pause();
    URL.revokeObjectURL(current.url);
    setPlaying(null);
  }, []);

  useEffect(() => stop, [stop]);

  const play = useCallback(
    async (attemptId: number) => {
      stop();
      setFailed(false);
      setPlaying(attemptId);
      try {
        const url = URL.createObjectURL(await api.attemptAudio(attemptId));
        const audio = new Audio(url);
        const mine = { audio, url };
        clip.current = mine;
        const done = () => {
          if (clip.current === mine) stop();
        };
        audio.onended = done;
        audio.onerror = () => {
          if (clip.current === mine) setFailed(true);
          done();
        };
        await audio.play();
      } catch {
        setFailed(true);
        stop();
        setPlaying(null);
      }
    },
    [api, stop],
  );

  return { playing, failed, play, stop };
}
