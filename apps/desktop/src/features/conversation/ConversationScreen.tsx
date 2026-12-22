import type {
  ConversationCreate,
  ConversationDetail,
  ConversationListItem,
  ScenarioInfo,
  UserSettings,
} from "@accentforge/contracts";
import { type FormEvent, type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { Drawer } from "../../components/Drawer";
import {
  BriefcaseIcon,
  ChatIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ConversationIcon,
  ForkIcon,
  type IconProps,
  PencilIcon,
  PlaneIcon,
  TeamIcon,
} from "../../components/icons";
import { StateBadge, colorOfScore } from "../../components/score";
import {
  Button,
  ButtonLink,
  Card,
  EmptyState,
  Field,
  Notice,
  PageHeader,
  Skeleton,
  Tag,
  Textarea,
} from "../../components/ui";
import { CONVERSATION, SCORE } from "../../config";
import { TAB_STOP } from "../../lib/a11y";
import { useApi } from "../../lib/apiContext";
import { hrefFor } from "../../lib/route";
import { formatDateTime, plural } from "../../lib/text";
import type { ScreenProps } from "../../screens";
import { useModelAudio } from "../drill/useModelAudio";
import { LiveConversation } from "./LiveConversation";
import { Summary } from "./Summary";
import { Transcript } from "./Transcript";
import { TurnDetail } from "./TurnDetail";
import { ClipPlayer } from "./clipPlayer";
import { type UserTurn, turnsFromDetail } from "./live";

const SCENARIO_ICONS: Record<string, (props: IconProps) => ReactNode> = {
  briefcase: BriefcaseIcon,
  users: TeamIcon,
  plane: PlaneIcon,
  utensils: ForkIcon,
  chat: ChatIcon,
};

/** Who the user talks to when the scenario does not name anyone (a scenario of their own). */
const DEFAULT_PARTNER = "Il tuo interlocutore";

type View =
  | { kind: "home" }
  | { kind: "live"; detail: ConversationDetail; fresh: boolean }
  | { kind: "review"; detail: ConversationDetail };

/** Free conversation with a partner played by Claude, scored turn by turn (PRD §5.3). */
export function ConversationScreen({ modelsReady, asrReady }: ScreenProps) {
  const api = useApi();
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [hasKey, setHasKey] = useState(true);
  const [scenarios, setScenarios] = useState<ScenarioInfo[] | null>(null);
  const [past, setPast] = useState<ConversationListItem[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [view, setView] = useState<View>({ kind: "home" });
  const [starting, setStarting] = useState<string | null>(null);
  const [startNotice, setStartNotice] = useState<string | null>(null);
  const [custom, setCustom] = useState("");
  // One audio context for the whole screen: it is unlocked by the click that starts a conversation.
  const player = useMemo(() => new ClipPlayer(), []);
  useEffect(() => () => player.dispose(), [player]);

  const loadPast = useCallback(
    () =>
      api
        .conversations()
        .then(setPast)
        .catch(() => setPast([])),
    [api],
  );

  const load = useCallback(() => {
    api
      .settings()
      .then((s) => {
        setSettings(s.settings);
        setHasKey(s.has_api_key);
      })
      .catch(() => setLoadError("Non riesco a leggere le impostazioni."));
    api
      .scenarios()
      .then(setScenarios)
      .catch(() => setLoadError("Non riesco a caricare gli scenari."));
    void loadPast();
  }, [api, loadPast]);

  useEffect(load, [load]);

  const partnerOf = (scenarioId: string | null): string =>
    scenarios?.find((s) => s.id === scenarioId)?.partner_it ?? DEFAULT_PARTNER;

  const start = async (key: string, request: ConversationCreate) => {
    if (starting !== null || !settings) return;
    player.unlock();
    setStarting(key);
    setStartNotice(null);
    try {
      const started = await api.startConversation({ ...request, accent: settings.accent });
      if (started.status === "ok" && started.conversation) {
        setCustom("");
        setView({ kind: "live", detail: started.conversation, fresh: true });
      } else {
        setStartNotice(
          started.unavailable?.message ?? "Non sono riuscito ad avviare la conversazione.",
        );
      }
    } catch {
      setStartNotice("Non sono riuscito ad avviare la conversazione. Riprova.");
    } finally {
      setStarting(null);
    }
  };

  const open = async (item: ConversationListItem) => {
    if (starting !== null) return;
    player.unlock();
    setStarting(`open-${item.session_id}`);
    setStartNotice(null);
    try {
      const detail = await api.conversation(item.session_id);
      setView(
        detail.ended_at === null ? { kind: "live", detail, fresh: false } : { kind: "review", detail },
      );
    } catch {
      setStartNotice("Non riesco ad aprire questa conversazione.");
    } finally {
      setStarting(null);
    }
  };

  const backHome = () => {
    player.stop();
    setView({ kind: "home" });
    void loadPast();
  };

  const back = (
    <Button variant="ghost" icon={<ChevronLeftIcon size={18} />} onClick={backHome}>
      Tutte le conversazioni
    </Button>
  );

  if (view.kind === "live" && settings) {
    const detail = view.detail;
    return (
      <>
        <PageHeader
          title={detail.title}
          description={`Parli con ${partnerOf(detail.scenario_id)}. Ogni tuo turno riceve un voto di pronuncia e le correzioni.`}
          actions={back}
        />
        <LiveConversation
          key={detail.session_id}
          detail={detail}
          partner={partnerOf(detail.scenario_id)}
          accent={detail.accent}
          speed={settings.tts_speed}
          player={player}
          fresh={view.fresh}
          modelsReady={modelsReady}
          asrReady={asrReady}
          onEnd={async () => {
            const ended = await api.endConversation(detail.session_id);
            setView({ kind: "review", detail: ended });
          }}
        />
      </>
    );
  }

  if (view.kind === "review" && settings) {
    return (
      <Review
        detail={view.detail}
        partner={partnerOf(view.detail.scenario_id)}
        speed={settings.tts_speed}
        modelsReady={modelsReady}
        back={back}
      />
    );
  }

  const submitCustom = (e: FormEvent) => {
    e.preventDefault();
    const prompt = custom.trim();
    if (prompt) void start("custom", { custom_prompt: prompt });
  };

  return (
    <>
      <PageHeader
        title="Conversazione"
        description="Parla a ruota libera con un interlocutore in inglese. A ogni turno: voto di pronuncia, correzioni e un modo più naturale di dirlo."
      />

      <div className="space-y-6">
        {loadError && (
          <Notice tone="error">
            {loadError}{" "}
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setLoadError(null);
                load();
              }}
            >
              Riprova
            </Button>
          </Notice>
        )}
        {!hasKey && (
          <Notice tone="warn">
            L'interlocutore è Claude: per conversare serve la tua chiave API di Anthropic.{" "}
            <a
              tabIndex={TAB_STOP}
              href={hrefFor("impostazioni")}
              className="font-semibold underline underline-offset-2"
            >
              Aggiungila nelle Impostazioni
            </a>
            . L'allenamento sulle frasi funziona anche senza.
          </Notice>
        )}
        {!asrReady && (
          <Notice>
            Il riconoscimento vocale si sta ancora caricando: puoi già iniziare e scrivere le tue
            risposte, il microfono si attiva appena è pronto.
          </Notice>
        )}
        {startNotice && <Notice tone="warn">{startNotice}</Notice>}

        <Card title="Scegli uno scenario">
          {scenarios === null ? (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              <Skeleton radius="card" className="h-36" />
              <Skeleton radius="card" className="h-36" />
              <Skeleton radius="card" className="h-36" />
            </div>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {scenarios.map((scenario) => {
                const Icon = SCENARIO_ICONS[scenario.icon] ?? ChatIcon;
                const busy = starting === scenario.id;
                return (
                  <li key={scenario.id}>
                    <button
                      type="button"
                      tabIndex={TAB_STOP}
                      disabled={starting !== null || !settings}
                      aria-busy={busy}
                      onClick={() => void start(scenario.id, { scenario_id: scenario.id })}
                      className="group flex h-full w-full flex-col gap-2 rounded-card border border-line bg-surface p-4 text-left transition-colors hover:border-brand hover:bg-brand-soft disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="flex size-10 items-center justify-center rounded-full bg-brand-soft text-brand-ink group-hover:bg-surface">
                          <Icon size={20} />
                        </span>
                        <Tag>livello {scenario.level}</Tag>
                      </span>
                      <span className="font-display text-lg font-semibold">{scenario.title_it}</span>
                      <span className="text-[0.9375rem] leading-snug text-ink-2">
                        {scenario.description_it}
                      </span>
                      <span className="mt-auto flex items-center justify-between gap-2 pt-1 text-sm text-ink-2">
                        <span>Con {scenario.partner_it}</span>
                        <span className="inline-flex items-center gap-0.5 font-semibold text-brand-ink">
                          {busy ? "Avvio…" : "Inizia"}
                          <ChevronRightIcon size={16} />
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card title="Oppure descrivi tu la situazione">
          <form onSubmit={submitCustom} className="space-y-3">
            <Field
              label="Di cosa vuoi parlare?"
              hint={`In italiano o in inglese, fino a ${CONVERSATION.customPromptMaxChars} caratteri. Per esempio: «Devo presentare il mio progetto a un cliente americano».`}
            >
              <Textarea
                rows={3}
                value={custom}
                maxLength={CONVERSATION.customPromptMaxChars}
                onChange={(e) => setCustom(e.target.value)}
              />
            </Field>
            <Button
              type="submit"
              variant="primary"
              icon={<PencilIcon size={18} />}
              disabled={!custom.trim() || starting !== null || !settings}
            >
              {starting === "custom" ? "Avvio…" : "Inizia questa conversazione"}
            </Button>
          </form>
        </Card>

        <Card title="Le tue conversazioni">
          {past === null ? (
            <Skeleton className="h-16" />
          ) : past.length === 0 ? (
            <EmptyState icon={<ConversationIcon />} title="Ancora nessuna conversazione">
              Scegli uno scenario qui sopra: bastano pochi turni per avere un riepilogo con i suoni
              da allenare.
            </EmptyState>
          ) : (
            <ul className="divide-y divide-line">
              {past.map((item) => {
                const ended = item.ended_at !== null;
                return (
                  <li
                    key={item.session_id}
                    className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold">{item.title}</p>
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-2">
                        <span>{formatDateTime(item.started_at)}</span>
                        <span>· {plural(item.user_turns, "turno", "turni")}</span>
                        {item.mean_score !== null && (
                          <span className="inline-flex items-center gap-1.5">
                            · <StateBadge color={colorOfScore(item.mean_score)} />
                            <span className="tabular-nums">
                              {Math.round(item.mean_score)} su {SCORE.max}
                            </span>
                          </span>
                        )}
                        {!ended && <Tag tone="brand">in corso</Tag>}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant={ended ? "secondary" : "soft"}
                      disabled={starting !== null}
                      aria-label={`${ended ? "Rivedi" : "Riprendi"}: ${item.title}, ${formatDateTime(item.started_at)}`}
                      onClick={() => void open(item)}
                    >
                      {ended ? "Rivedi" : "Riprendi"}
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <p className="text-sm text-ink-3">
          La pronuncia è sempre valutata sul tuo Mac dal motore locale: a Claude arriva solo il testo
          di quello che dici.{" "}
          <ButtonLink size="sm" variant="ghost" href={hrefFor("allenamento")}>
            Vai all'allenamento
          </ButtonLink>
        </p>
      </div>
    </>
  );
}

/** A finished conversation: the wrap-up, then every turn with its corrections. */
function Review({
  detail,
  partner,
  speed,
  modelsReady,
  back,
}: {
  detail: ConversationDetail;
  partner: string;
  speed: number;
  modelsReady: boolean;
  back: ReactNode;
}) {
  const audio = useModelAudio(detail.accent, speed);
  const turns = useMemo(() => turnsFromDetail(detail), [detail]);
  const [open, setOpen] = useState<string | null>(null);
  const openTurn = turns.find((t): t is UserTurn => t.kind === "user" && t.key === open) ?? null;

  return (
    <>
      <PageHeader
        title={detail.title}
        description={`Conversazione del ${formatDateTime(detail.started_at)} con ${partner}.`}
        actions={back}
      />
      <div className="space-y-6">
        <Summary detail={detail} />
        <Card title="La conversazione, turno per turno">
          <Transcript turns={turns} partner={partner} onDetail={(turn) => setOpen(turn.key)} />
        </Card>
      </div>
      <Drawer open={openTurn !== null} onClose={() => setOpen(null)} title="Il tuo turno">
        {openTurn && (
          <TurnDetail
            key={openTurn.key}
            turn={openTurn}
            accent={detail.accent}
            audio={audio}
            modelsReady={modelsReady}
          />
        )}
      </Drawer>
    </>
  );
}
