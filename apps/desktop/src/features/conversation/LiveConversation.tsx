import type { Accent, ConversationDetail } from "@accentforge/contracts";
import { type FormEvent, useCallback, useEffect, useId, useRef, useState } from "react";
import { formatClock } from "../../audio/level";
import { useMic, usePushToTalk } from "../../audio/useMic";
import { Drawer } from "../../components/Drawer";
import { LevelMeter, RecordButton } from "../../components/RecordButton";
import { SendIcon, SpeakerIcon, VolumeOffIcon } from "../../components/icons";
import { useStatus } from "../../components/status";
import { Button, IconButton, Input, Kbd, Notice, Tag } from "../../components/ui";
import { CONVERSATION, SCORE, TTS } from "../../config";
import { useApi } from "../../lib/apiContext";
import { formatUsd, plural } from "../../lib/text";
import { useModelAudio } from "../drill/useModelAudio";
import { Transcript } from "./Transcript";
import { TurnDetail } from "./TurnDetail";
import type { ClipPlayer } from "./clipPlayer";
import { type PartnerTurn, type UserTurn, correctionCount, speakableChunks } from "./live";
import { useLiveConversation } from "./useLiveConversation";

interface Props {
  detail: ConversationDetail;
  /** "Sarah, responsabile delle assunzioni". */
  partner: string;
  accent: Accent;
  speed: number;
  player: ClipPlayer;
  /** Just created: the partner says the opening line aloud. */
  fresh: boolean;
  modelsReady: boolean;
  asrReady: boolean;
  /** Ends the session; resolves when the wrap-up is ready (the parent then shows it). */
  onEnd: () => Promise<void>;
}

/** A conversation in progress: the transcript and, under it, the microphone and the text field. */
export function LiveConversation({
  detail,
  partner,
  accent,
  speed,
  player,
  fresh,
  modelsReady,
  asrReady,
  onEnd,
}: Props) {
  const api = useApi();
  const { announce } = useStatus();
  const [muted, setMuted] = useState(false);
  const [draft, setDraft] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [ending, setEnding] = useState(false);
  const [endFailed, setEndFailed] = useState(false);
  const live = useLiveConversation(detail, player, muted);
  const audio = useModelAudio(accent, speed);
  const end = useRef<HTMLDivElement>(null);
  const hintId = useId();
  const partnerName = partner.split(",")[0] ?? partner;

  const mic = useMic({
    enabled: live.phase === "ready" && asrReady && !ending,
    limits: {
      maxSeconds: CONVERSATION.maxRecordSeconds,
      silenceMs: CONVERSATION.autoStopSilenceMs,
    },
    stoppedMessage: "Registrazione terminata. Trascrivo.",
    onRecorded: async (recording) =>
      live.send(recording.wav) ? null : "Non riesco a raggiungere il motore locale. Riprova.",
  });
  const recording = mic.phase === "recording";
  const busy = live.phase === "busy" || mic.phase === "processing";

  /** Says a line in the model voice (the opening line, or a replay). */
  const speak = useCallback(
    async (text: string) => {
      player.stop();
      try {
        for (const chunk of speakableChunks(text, TTS.maxChars)) {
          player.enqueue(await (await api.tts(chunk, accent, speed)).arrayBuffer());
        }
      } catch {
        // the line is on screen: a missing voice is not worth an error
      }
    },
    [api, accent, speed, player],
  );

  // The partner opens the conversation aloud.
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || !fresh || !modelsReady) return;
    opened.current = true;
    const first = detail.turns[0];
    if (detail.turns.length === 1 && first?.role === "assistant") void speak(first.text);
  }, [detail.turns, fresh, modelsReady, speak]);

  // Keep the latest turn in view.
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [live.turns]);

  // Tell screen-reader users what came back for their turn, once it is complete.
  const told = useRef(new Set<string>());
  useEffect(() => {
    for (const turn of live.turns) {
      if (turn.kind !== "user" || turn.pending || told.current.has(turn.key)) continue;
      told.current.add(turn.key);
      if (detail.turns.some((t) => t.turn_id === turn.turnId)) continue; // already there on open
      const parts = [
        turn.score !== null ? `pronuncia ${Math.round(turn.score)} su ${SCORE.max}` : null,
        turn.analysis ? plural(correctionCount(turn), "correzione", "correzioni") : null,
      ].filter((p) => p !== null);
      if (parts.length > 0) announce(`Il tuo turno: ${parts.join(", ")}.`);
    }
  }, [announce, detail.turns, live.turns]);

  usePushToTalk(
    live.phase === "ready" && asrReady && open === null && !ending,
    () => {
      player.unlock();
      player.stop();
      void mic.start(false);
    },
    () => void mic.stop(),
  );

  const startRecording = () => {
    player.unlock();
    player.stop();
    void mic.start(true);
  };

  const sendText = (e: FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || live.phase !== "ready") return;
    player.unlock();
    if (live.send(text)) setDraft("");
  };

  const finish = async () => {
    setEnding(true);
    setEndFailed(false);
    player.stop();
    await mic.cancel();
    try {
      await onEnd();
    } catch {
      setEndFailed(true);
      setEnding(false);
    }
  };

  const openTurn = live.turns.find((t): t is UserTurn => t.kind === "user" && t.key === open) ?? null;
  const userTurns = live.turns.filter((t) => t.kind === "user").length;

  const status =
    live.phase === "connecting"
      ? "Mi collego al motore locale…"
      : live.phase === "lost"
        ? "Connessione persa."
        : recording
          ? "Ti ascolto: mi fermo da solo quando smetti di parlare."
          : busy
            ? `${partnerName} sta rispondendo…`
            : live.speaking
              ? `${partnerName} sta parlando.`
              : "Tocca a te.";

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-sm text-ink-2">
          <Tag>{accent === "en-GB" ? "Britannico" : "Americano"}</Tag>
          <span>{plural(userTurns, "turno tuo", "turni tuoi")}</span>
          {live.costUsd > 0 && <span>· costo stimato {formatUsd(live.costUsd)}</span>}
        </div>
        <div className="flex items-center gap-2">
          <IconButton
            label={muted ? "Riattiva la voce del partner" : "Togli la voce del partner"}
            aria-pressed={muted}
            icon={muted ? <VolumeOffIcon /> : <SpeakerIcon />}
            onClick={() => setMuted((m) => !m)}
          />
          <Button variant="secondary" disabled={ending || recording} onClick={() => void finish()}>
            {ending ? "Preparo il riepilogo…" : "Termina e vedi il riepilogo"}
          </Button>
        </div>
      </div>

      {live.spendWarning && (
        <Notice tone="warn">Hai quasi raggiunto il limite di spesa mensile per Claude.</Notice>
      )}
      {endFailed && <Notice tone="error">Non sono riuscito a chiudere la conversazione. Riprova.</Notice>}

      <Transcript
        turns={live.turns}
        partner={partner}
        onDetail={(turn) => setOpen(turn.key)}
        onReplay={
          modelsReady
            ? (turn: PartnerTurn) => {
                player.unlock();
                void speak(turn.text);
              }
            : undefined
        }
      />

      <div
        ref={end}
        className="sticky bottom-0 -mx-4 scroll-mb-4 border-t border-line bg-canvas px-4 pt-4 pb-3 md:-mx-8 md:px-8"
      >
        <div className="mx-auto flex max-w-2xl flex-col items-center gap-3">
          <div id={hintId} role="status" className="text-center text-sm text-ink-2">
            {recording ? (
              <div className="inline-flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
                <span role="timer" aria-label="Durata della registrazione" className="font-medium tabular-nums text-ink">
                  {formatClock(mic.elapsedMs)} di {formatClock(CONVERSATION.maxRecordSeconds * 1000)}
                </span>
                <LevelMeter level={mic.level} className="w-24" />
                <span>{status}</span>
              </div>
            ) : (
              status
            )}
          </div>

          {live.phase === "lost" ? (
            <Button variant="primary" onClick={live.reconnect}>
              Riconnetti
            </Button>
          ) : (
            <div className="flex items-center gap-4">
              <RecordButton
                size="md"
                state={recording ? "recording" : busy ? "busy" : "idle"}
                level={mic.level}
                disabled={live.phase !== "ready" || !asrReady || ending}
                idleLabel="Parla"
                describedBy={hintId}
                onStart={startRecording}
                onStop={() => void mic.stop()}
              />
              {recording && (
                <Button size="sm" variant="ghost" onClick={() => void mic.cancel()}>
                  Annulla
                </Button>
              )}
            </div>
          )}

          {!recording && live.phase !== "lost" && (
            <p className="text-center text-xs text-ink-3">
              {asrReady ? (
                <>
                  Premi il microfono, oppure tieni premuto <Kbd>Spazio</Kbd> mentre parli.
                </>
              ) : (
                "Il riconoscimento vocale si sta ancora caricando: intanto puoi scrivere."
              )}
            </p>
          )}

          {(mic.error ?? live.notices.turn) && (
            <Notice tone="warn" className="w-full">
              {mic.error ?? live.notices.turn}
            </Notice>
          )}
          {live.notices.voice && !muted && (
            <Notice className="w-full">{live.notices.voice} La risposta è scritta qui sopra.</Notice>
          )}

          <form onSubmit={sendText} className="flex w-full items-center gap-2">
            <label htmlFor={`${hintId}-text`} className="sr-only">
              Scrivi la tua risposta in inglese
            </label>
            <Input
              id={`${hintId}-text`}
              lang="en"
              value={draft}
              maxLength={CONVERSATION.maxTextChars}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Oppure scrivi la tua risposta in inglese"
              autoComplete="off"
              disabled={live.phase === "lost" || ending}
            />
            <IconButton
              type="submit"
              variant="primary"
              label="Invia"
              icon={<SendIcon />}
              disabled={!draft.trim() || live.phase !== "ready" || recording || ending}
            />
          </form>
        </div>
      </div>

      <Drawer open={openTurn !== null} onClose={() => setOpen(null)} title="Il tuo turno">
        {openTurn && (
          <TurnDetail
            key={openTurn.key}
            turn={openTurn}
            accent={accent}
            audio={audio}
            modelsReady={modelsReady}
          />
        )}
      </Drawer>
    </div>
  );
}
