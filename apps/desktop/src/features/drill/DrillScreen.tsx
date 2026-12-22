import type {
  Accent,
  DrillAttemptResponse,
  SentencesResponse,
  UserSettings,
  UserSettingsUpdate,
} from "@accentforge/contracts";
import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from "react";
import { formatClock } from "../../audio/level";
import type { Recording } from "../../audio/recorder";
import { Drawer } from "../../components/Drawer";
import { RecordButton } from "../../components/RecordButton";
import {
  BookIcon,
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ListIcon,
  ShuffleIcon,
  SpeakerIcon,
  StopIcon,
} from "../../components/icons";
import { SCORE_TONES } from "../../components/score";
import { useStatus } from "../../components/status";
import {
  Button,
  Card,
  EmptyState,
  IconButton,
  Kbd,
  Notice,
  PageHeader,
  Segmented,
  Skeleton,
  Tag,
} from "../../components/ui";
import { AUDIO, SCORE, TTS_SPEEDS } from "../../config";
import { TAB_STOP } from "../../lib/a11y";
import { useApi } from "../../lib/apiContext";
import { getPracticeSet, usePracticeSet } from "../../lib/practice";
import {
  PRACTICE_GROUP,
  type Selection,
  type SentenceBook,
  groupItems,
  groupLabel,
  neighbour,
  positionOf,
  randomOther,
  resolveSelection,
} from "../../lib/sentences";
import type { ScreenProps } from "../../screens";
import { SoundGuide } from "../guide/SoundGuide";
import { CoachingPanel } from "./CoachingPanel";
import { ScoreView } from "./ScoreView";
import { SentencePicker } from "./SentencePicker";
import { useAttempt, usePushToTalk } from "./useAttempt";
import { useModelAudio } from "./useModelAudio";

const ACCENTS = [
  ["en-US", "Americano"],
  ["en-GB", "Britannico"],
] as const;

const SPEEDS = TTS_SPEEDS.map((s) => [s, `${s}×`] as const);

const STEPS = ["Ascolta", "Registra", "Feedback"] as const;

/** Listen → record → colors → coaching (PRD §5.2). */
export function DrillScreen({ modelsReady, asrReady }: ScreenProps) {
  const api = useApi();
  const { announce } = useStatus();
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [stored, setStored] = useState<SentencesResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // A targeted set prepared on another screen (recovery session, a sentence from the history)
  // is what the drill opens on.
  const practice = usePracticeSet();
  const [picked, setPicked] = useState<Selection | null>(() => {
    const first = getPracticeSet()?.sentences[0];
    return first ? { text: first.text, groupId: PRACTICE_GROUP } : null;
  });
  const [sessionId, setSessionId] = useState<number | null>(null);
  const [result, setResult] = useState<{ attempt: DrillAttemptResponse; recording: Recording } | null>(
    null,
  );
  const [practising, setPractising] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [listenedTo, setListenedTo] = useState<string | null>(null);
  const stage = useRef<HTMLElement>(null);
  const resultArea = useRef<HTMLDivElement>(null);
  const sentenceId = useId();
  const hintId = useId();

  const loadSentences = useCallback(
    () =>
      api
        .sentences()
        .then(setStored)
        .catch(() => setLoadError("Non riesco a caricare le frasi.")),
    [api],
  );

  const load = useCallback(() => {
    api
      .settings()
      .then((s) => setSettings(s.settings))
      .catch(() => setLoadError("Non riesco a leggere le impostazioni."));
    void loadSentences();
  }, [api, loadSentences]);

  useEffect(load, [load]);

  const reload = () => {
    setLoadError(null);
    load();
  };

  const sentences: SentenceBook | null = stored ? { ...stored, practice } : null;
  const selection = sentences ? resolveSelection(sentences, picked) : null;
  const current = selection?.text ?? "";
  const accent: Accent = settings?.accent ?? "en-US";
  const speed = settings?.tts_speed ?? 1;
  const audio = useModelAudio(accent, speed);

  const attempt = useAttempt({
    text: current,
    accent,
    sessionId,
    kind: "sentence",
    onScored: (scored, recording) => {
      setSessionId(scored.session_id);
      setResult({ attempt: scored, recording });
      setPractising(false);
      const { overall_score: score, color } = scored.result;
      announce(`Punteggio ${Math.round(score)} su ${SCORE.max}, ${SCORE_TONES[color].label}.`);
    },
  });
  const busy = attempt.phase !== "idle";

  // Space records the sentence, unless the single-word loop (which has its own), the sentence
  // list or the guide is open.
  usePushToTalk(
    modelsReady && current !== "" && !practising && !pickerOpen && !guideOpen,
    () => {
      audio.stop();
      void attempt.start(false);
    },
    () => void attempt.stop(),
  );

  // A new result may be below the fold: bring it into view.
  const attemptId = result?.attempt.attempt_id;
  useEffect(() => {
    if (attemptId !== undefined) resultArea.current?.scrollIntoView({ block: "start" });
  }, [attemptId]);

  const select = (next: Selection) => {
    setPicked(next);
    setResult(null);
    setPractising(false);
    setPickerOpen(false);
    setGuideOpen(false);
    attempt.clearError();
    audio.stop();
  };

  /** From the guide: open the curated sentences of a sound. */
  const practiseGroup = (groupId: string) => {
    const first = sentences ? groupItems(sentences, groupId)[0] : undefined;
    if (first) select({ text: first.text, groupId });
  };

  const move = (step: 1 | -1) => {
    if (!sentences || !selection) return;
    const text = neighbour(sentences, selection.groupId, selection.text, step);
    if (text) select({ text, groupId: selection.groupId });
  };

  const shuffle = () => {
    if (!sentences || !selection) return;
    const text = randomOther(sentences, selection.groupId, selection.text);
    if (text) select({ text, groupId: selection.groupId });
  };

  const save = async (update: UserSettingsUpdate) => {
    try {
      setSettings((await api.saveSettings(update)).settings);
    } catch {
      announce("Non sono riuscito a salvare la scelta.", { tone: "error", visible: true });
    }
  };

  const listen = async () => {
    if (await audio.play(current)) setListenedTo(current);
  };

  const record = () => {
    audio.stop();
    void attempt.start(true);
  };

  const retry = () => {
    stage.current?.scrollIntoView({ block: "start" });
    record();
  };

  if (!settings || !sentences) {
    return (
      <>
        <PageHeader title="Allenamento" />
        {loadError ? (
          <div className="space-y-4">
            <Notice tone="error">{loadError}</Notice>
            <Button variant="primary" onClick={reload}>
              Riprova
            </Button>
          </div>
        ) : (
          <div role="status" className="space-y-5">
            <span className="sr-only">Caricamento…</span>
            <Skeleton radius="stage" className="h-80 w-full" />
          </div>
        )}
      </>
    );
  }

  const label = selection ? groupLabel(sentences, selection.groupId) : "";
  const level = selection
    ? groupItems(sentences, selection.groupId).find((it) => it.text === current)?.level
    : null;
  const position = selection ? positionOf(sentences, selection) : null;
  const alone = (position?.total ?? 0) < 2;
  const modelState = audio.state?.text === current ? audio.state.status : null;
  const step = busy ? 2 : result ? 3 : listenedTo === current ? 2 : 1;

  return (
    <>
      <PageHeader
        title="Allenamento"
        description="Ascolta la frase, ripetila ad alta voce e guarda quali suoni rifinire."
        actions={
          <>
            <Segmented
              label="Accento"
              value={accent}
              options={ACCENTS}
              onChange={(a) => void save({ accent: a })}
            />
            <Segmented
              label="Velocità della voce modello"
              value={speed}
              options={SPEEDS}
              onChange={(s) => void save({ tts_speed: s })}
            />
            <Button size="sm" icon={<BookIcon size={16} />} onClick={() => setGuideOpen(true)}>
              Guida ai suoni
            </Button>
          </>
        }
      />

      {selection ? (
        <section
          ref={stage}
          aria-labelledby={sentenceId}
          className="scroll-mt-4 rounded-stage border border-line bg-surface p-5 shadow-stage md:p-8"
        >
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
            <ol aria-label="Passaggi" className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm">
              {STEPS.map((label, i) => {
                const n = i + 1;
                const done = n < step;
                const active = n === step;
                return (
                  <li
                    key={label}
                    aria-current={active ? "step" : undefined}
                    className="flex items-center gap-1.5"
                  >
                    {i > 0 && <span aria-hidden="true" className="h-px w-3 bg-line-strong sm:w-6" />}
                    <span
                      aria-hidden="true"
                      className={`flex size-6 items-center justify-center rounded-full text-xs font-bold ${
                        active
                          ? "bg-brand-gradient text-on-brand"
                          : done
                            ? "bg-brand-soft text-brand-ink"
                            : "bg-sunken text-ink-2"
                      }`}
                    >
                      {done ? <CheckIcon size={13} strokeWidth={3} /> : n}
                    </span>
                    <span className={active ? "font-semibold" : "text-ink-2"}>
                      {label}
                      {done && <span className="sr-only"> (fatto)</span>}
                    </span>
                  </li>
                );
              })}
            </ol>
            <Button
              size="sm"
              variant="soft"
              icon={<ListIcon size={16} />}
              disabled={busy}
              onClick={() => setPickerOpen(true)}
            >
              Scegli frase
            </Button>
          </div>

          <div className="mt-8 flex flex-col items-center text-center">
            <div className="flex flex-wrap items-center justify-center gap-2">
              {label && <Tag tone={selection.groupId === PRACTICE_GROUP ? "brand" : "neutral"}>{label}</Tag>}
              {level && <Tag>Livello {level}</Tag>}
            </div>
            <h2 id={sentenceId} className="sr-only">
              Frase da pronunciare
            </h2>
            <p
              lang="en"
              className="mt-4 max-w-[22ch] font-display text-[clamp(1.75rem,1.1rem+2.6vw,2.75rem)] leading-[1.15] font-semibold text-balance sm:max-w-[26ch]"
            >
              {current}
            </p>

            <div className="mt-5 flex items-center gap-1">
              <IconButton
                label="Frase precedente"
                icon={<ChevronLeftIcon />}
                disabled={busy || alone}
                onClick={() => move(-1)}
              />
              <span className="min-w-16 text-sm text-ink-2 tabular-nums">
                {position ? `${position.index} di ${position.total}` : ""}
              </span>
              <IconButton
                label="Frase successiva"
                icon={<ChevronRightIcon />}
                disabled={busy || alone}
                onClick={() => move(1)}
              />
              <IconButton
                label="Frase a caso"
                icon={<ShuffleIcon />}
                disabled={busy || alone}
                onClick={shuffle}
              />
            </div>
          </div>

          <div className="mt-8 flex items-start justify-center gap-8 sm:gap-12">
            <Control caption={modelState === "playing" ? "Ferma" : "Ascolta"}>
              <button
                type="button"
                tabIndex={TAB_STOP}
                aria-label={modelState === "playing" ? "Ferma la voce modello" : "Ascolta la voce modello"}
                disabled={!modelsReady || busy || modelState === "loading"}
                onClick={() => (modelState === "playing" ? audio.stop() : void listen())}
                className="inline-flex size-16 items-center justify-center rounded-full border border-line-strong bg-surface text-brand-ink transition-colors hover:bg-brand-soft disabled:cursor-not-allowed disabled:opacity-50"
              >
                {modelState === "loading" ? (
                  <span
                    aria-hidden="true"
                    className="size-6 animate-spin rounded-full border-[3px] border-line border-t-brand"
                  />
                ) : modelState === "playing" ? (
                  <StopIcon size={26} />
                ) : (
                  <SpeakerIcon size={28} />
                )}
              </button>
            </Control>
            <Control
              caption={
                attempt.phase === "recording" ? (
                  <span className="tabular-nums">
                    {formatClock(attempt.elapsedMs)} di {formatClock(AUDIO.maxRecordSeconds * 1000)}
                  </span>
                ) : attempt.phase === "scoring" ? (
                  "Valutazione…"
                ) : (
                  "Registra"
                )
              }
            >
              <RecordButton
                state={
                  attempt.phase === "recording" ? "recording" : attempt.phase === "scoring" ? "busy" : "idle"
                }
                level={attempt.level}
                disabled={!modelsReady || practising}
                describedBy={hintId}
                onStart={record}
                onStop={() => void attempt.stop()}
              />
            </Control>
          </div>

          <p id={hintId} className="mt-5 text-center text-sm text-ink-2">
            {attempt.phase === "recording" ? (
              "Leggi la frase: mi fermo da solo quando smetti di parlare."
            ) : (
              <>
                Puoi anche tenere premuto <Kbd>Spazio</Kbd> mentre parli e rilasciarlo alla fine.
              </>
            )}
          </p>

          {(!modelsReady || attempt.error || audio.error) && (
            <div className="mx-auto mt-5 max-w-xl space-y-3">
              {!modelsReady && (
                <Notice>Sto caricando i modelli: tra poco puoi ascoltare e registrare.</Notice>
              )}
              {attempt.error && <Notice tone="warn">{attempt.error}</Notice>}
              {audio.error && <Notice tone="warn">{audio.error}</Notice>}
            </div>
          )}
        </section>
      ) : (
        <EmptyState
          icon={<ListIcon />}
          title="Nessuna frase da allenare"
          action={
            <Button variant="primary" onClick={() => setPickerOpen(true)}>
              Aggiungi una frase
            </Button>
          }
        >
          Incolla un testo in inglese e allenati sulle frasi che ti servono davvero.
        </EmptyState>
      )}

      {result && (
        <div
          ref={resultArea}
          className="mt-6 grid scroll-mt-4 items-start gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]"
        >
          <Card title="Il tuo risultato">
            <ScoreView
              key={result.attempt.attempt_id}
              attempt={result.attempt}
              recording={result.recording}
              accent={accent}
              audio={audio}
              sessionId={sessionId}
              modelsReady={modelsReady}
              asrReady={asrReady}
              busy={busy}
              practising={practising}
              onPractise={setPractising}
              onSession={setSessionId}
              onRetry={retry}
              onNext={alone ? null : () => move(1)}
            />
          </Card>
          <Card title="I consigli di Claude">
            <CoachingPanel key={result.attempt.attempt_id} attemptId={result.attempt.attempt_id} />
          </Card>
        </div>
      )}

      <Drawer open={pickerOpen} onClose={() => setPickerOpen(false)} title="Scegli una frase">
        {pickerOpen && (
          <SentencePicker
            sentences={sentences}
            accent={accent}
            selected={selection}
            onSelect={select}
            onSentencesChanged={loadSentences}
          />
        )}
      </Drawer>

      <Drawer open={guideOpen} onClose={() => setGuideOpen(false)} title="Guida ai suoni">
        {guideOpen && (
          <SoundGuide accent={accent} audio={audio} modelsReady={modelsReady} onPractise={practiseGroup} />
        )}
      </Drawer>
    </>
  );
}

/** A round control with its caption underneath (the control itself carries the accessible name). */
function Control({ caption, children }: { caption: ReactNode; children: ReactNode }) {
  return (
    <div className="flex w-28 flex-col items-center gap-2.5">
      <div className="flex h-24 items-center justify-center">{children}</div>
      <span aria-hidden="true" className="text-sm font-medium text-ink-2">
        {caption}
      </span>
    </div>
  );
}
