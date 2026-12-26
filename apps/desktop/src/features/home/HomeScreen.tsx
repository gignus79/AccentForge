import type { AttemptListItem, WeaknessesResponse } from "@accentforge/contracts";
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { useMicChoice } from "../../audio/devices";
import { ScoreRing } from "../../components/ScoreRing";
import { TrendChart } from "../../components/TrendChart";
import { ConversationIcon, DrillIcon, FlameIcon } from "../../components/icons";
import { StateBadge, colorOfScore } from "../../components/score";
import { Button, ButtonLink, Card, Notice, PageHeader, Skeleton, Stat, Tag } from "../../components/ui";
import { HOME, SCORE } from "../../config";
import { TAB_STOP } from "../../lib/a11y";
import { useApi } from "../../lib/apiContext";
import type { ChartPoint } from "../../lib/chart";
import { useHasApiKey } from "../../lib/keyStatus";
import { practiceFromRecovery, setPracticeSet } from "../../lib/practice";
import { hrefFor, navigate } from "../../lib/route";
import { formatDateTime, plural } from "../../lib/text";
import type { ScreenProps } from "../../screens";

const SCORE_DOMAIN = [0, SCORE.max] as const;
const SCORE_REFERENCES = [
  { value: SCORE.green, label: "bene" },
  { value: SCORE.yellow, label: "quasi" },
] as const;
const PERIOD = `negli ultimi ${HOME.days} giorni`;
const outOf = (v: number) => `${Math.round(v)} su ${SCORE.max}`;

/** Where the app opens: how the user is doing, what to work on next, and whether all is set up. */
export function HomeScreen({ modelsReady, asrReady }: ScreenProps) {
  const api = useApi();
  const hasKey = useHasApiKey();
  const microphone = useMicChoice();
  const [data, setData] = useState<WeaknessesResponse | null>(null);
  const [recent, setRecent] = useState<AttemptListItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(() => {
    let cancelled = false;
    Promise.all([api.weaknesses(HOME.days), api.attempts(HOME.attemptsShown, 0)])
      .then(([weaknesses, attempts]) => {
        if (cancelled) return;
        setData(weaknesses);
        setRecent(attempts.items);
        setFailed(false);
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [api]);

  useEffect(load, [load]);

  const points = useMemo<ChartPoint[]>(
    () =>
      (data?.score_trend ?? []).map((d) => ({
        day: d.day,
        value: d.mean_score,
        note: plural(d.attempts, "tentativo", "tentativi"),
      })),
    [data],
  );

  /** A drill on the weakest sounds of the user's history. */
  const practiseWeakest = async () => {
    setPreparing(true);
    setNotice(null);
    try {
      const set = practiceFromRecovery(await api.recovery());
      if (!set) {
        setNotice("Non ho trovato frasi adatte a questi suoni.");
        return;
      }
      setPracticeSet(set);
      navigate("allenamento");
    } catch {
      setNotice("Non sono riuscito a preparare l'allenamento. Riprova.");
    } finally {
      setPreparing(false);
    }
  };

  const overview = data?.overview ?? null;
  const started = (overview?.attempts ?? 0) > 0;
  const streak = overview?.streak_days ?? 0;
  const sounds = (data?.sounds ?? []).slice(0, HOME.soundsShown);
  const mean = overview?.mean_score ?? null;

  const headline = !overview
    ? "Pronto a parlare inglese?"
    : !started
      ? "Inizia dalla prima frase"
      : "Riprendi da dove eri rimasto";
  const pitch = started
    ? "Qualche minuto al giorno conta più di una lunga sessione ogni tanto."
    : "Ascolta una frase, ripetila e guarda quali suoni rifinire. Bastano pochi minuti.";

  return (
    <>
      <PageHeader title="Home" description="Come stai andando e da dove riprendere." />

      <section
        aria-label="Riprendi"
        className="flex flex-wrap items-center justify-between gap-x-8 gap-y-6 rounded-stage border border-line bg-surface p-6 shadow-stage md:p-8"
      >
        <div className="min-w-0 flex-1 basis-72">
          {started && streak > 0 && (
            <p className="mb-2 inline-flex items-center gap-1.5 text-sm font-semibold text-brand-ink">
              <FlameIcon size={16} />
              {plural(streak, "giorno di fila", "giorni di fila")}
            </p>
          )}
          <h2 className="font-display text-2xl leading-tight font-bold text-balance md:text-3xl">{headline}</h2>
          <p className="mt-2 max-w-prose text-[0.9375rem] text-ink-2">{pitch}</p>
          <div className="mt-5 flex flex-wrap gap-3">
            <ButtonLink variant="primary" size="lg" href={hrefFor("allenamento")} icon={<DrillIcon size={20} />}>
              {started ? "Continua l'allenamento" : "Inizia l'allenamento"}
            </ButtonLink>
            <ButtonLink size="lg" href={hrefFor("conversazione")} icon={<ConversationIcon size={20} />}>
              Fai conversazione
            </ButtonLink>
          </div>
        </div>
        {mean !== null && (
          <div className="flex flex-col items-center gap-2">
            <ScoreRing
              score={mean}
              color={colorOfScore(mean)}
              size={128}
              label={`Punteggio medio ${PERIOD}`}
            />
            <p className="text-sm text-ink-2">media {PERIOD}</p>
          </div>
        )}
      </section>

      {failed && (
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <Notice tone="error" className="min-w-0 flex-1 basis-64">
            Non riesco a leggere i tuoi progressi dal motore locale.
          </Notice>
          <Button
            onClick={() => {
              setFailed(false);
              load();
            }}
          >
            Riprova
          </Button>
        </div>
      )}

      {!overview && !failed && (
        <div role="status" className="mt-5 space-y-5">
          <span className="sr-only">Caricamento…</span>
          <Skeleton radius="card" className="h-24 w-full" />
          <Skeleton radius="card" className="h-64 w-full" />
        </div>
      )}

      {overview && (
        <>
          <dl className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Giorni di fila" value={streak} hint="di pratica consecutiva" />
            <Stat label="Giorni di pratica" value={overview.practice_days} hint={PERIOD} />
            <Stat label="Tentativi" value={overview.attempts} hint={PERIOD} />
            <Stat
              label="Miglior punteggio"
              value={overview.best_score === null ? "–" : Math.round(overview.best_score)}
              hint={`su ${SCORE.max}`}
            />
          </dl>

          <div className="mt-5 grid items-start gap-5 lg:grid-cols-2">
            <Card
              title="Andamento"
              actions={
                <ButtonLink size="sm" variant="soft" href={hrefFor("progressi")}>
                  Tutti i progressi
                </ButtonLink>
              }
            >
              {points.length > 0 ? (
                <TrendChart
                  label="Punteggio medio per giorno"
                  points={points}
                  domain={SCORE_DOMAIN}
                  references={SCORE_REFERENCES}
                  format={outOf}
                  size="sm"
                  table={{ value: "Punteggio medio", note: "Tentativi" }}
                />
              ) : (
                <Empty>Dopo i primi tentativi vedrai qui come cambia il tuo punteggio, giorno per giorno.</Empty>
              )}
            </Card>

            <Card
              title="Suoni da rifinire"
              actions={
                sounds.length > 0 && (
                  <Button size="sm" variant="soft" disabled={preparing || !modelsReady} onClick={() => void practiseWeakest()}>
                    {preparing ? "Preparo…" : "Allenali ora"}
                  </Button>
                )
              }
            >
              {sounds.length > 0 ? (
                <ol className="divide-y divide-line">
                  {sounds.map((sound) => (
                    <li
                      key={sound.key}
                      className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3 first:pt-0 last:pb-0"
                    >
                      <div className="min-w-0">
                        <p className="font-medium">{sound.title_it}</p>
                        {sound.keyword && (
                          <p className="text-sm text-ink-2">
                            come in{" "}
                            <span lang="en" className="font-medium text-ink">
                              {sound.keyword}
                            </span>
                          </p>
                        )}
                      </div>
                      <span className="inline-flex items-center gap-1.5 text-sm">
                        <StateBadge color={colorOfScore(sound.mean_score)} />
                        <span className="text-ink-2 tabular-nums">media {outOf(sound.mean_score)}</span>
                      </span>
                    </li>
                  ))}
                </ol>
              ) : (
                <Empty>Registra qualche frase: ti dirò su quali suoni conviene lavorare.</Empty>
              )}
              {notice && (
                <Notice tone="warn" className="mt-3">
                  {notice}
                </Notice>
              )}
            </Card>

            <Card
              title="Ultimi tentativi"
              actions={
                (recent?.length ?? 0) > 0 && (
                  <ButtonLink size="sm" variant="soft" href={hrefFor("progressi")}>
                    Cronologia
                  </ButtonLink>
                )
              }
            >
              {recent && recent.length > 0 ? (
                <ol className="divide-y divide-line">
                  {recent.map((item) => (
                    <li
                      key={item.attempt_id}
                      className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3 first:pt-0 last:pb-0"
                    >
                      <div className="min-w-0 flex-1 basis-56">
                        <p lang="en" className="line-clamp-1 font-medium">
                          {item.text}
                        </p>
                        <p className="text-sm text-ink-2">{formatDateTime(item.created_at)}</p>
                      </div>
                      <span className="inline-flex items-center gap-1.5 text-sm">
                        <StateBadge color={item.color} />
                        <span className="text-ink-2 tabular-nums">{outOf(item.overall_score)}</span>
                      </span>
                    </li>
                  ))}
                </ol>
              ) : (
                <Empty>Ancora nessun tentativo: il primo compare qui appena lo registri.</Empty>
              )}
            </Card>

            <Card title="Tutto pronto?">
              <ul className="divide-y divide-line">
                <StatusRow
                  name="Claude"
                  state={hasKey === null ? null : hasKey ? "ok" : "todo"}
                  value={
                    hasKey === null
                      ? "Controllo…"
                      : hasKey
                        ? "Chiave salvata: consigli, frasi nuove e conversazione attivi"
                        : "Manca la chiave API: punteggi e colori funzionano lo stesso"
                  }
                  link={{ href: hrefFor("impostazioni"), label: "Gestisci la chiave" }}
                />
                <StatusRow
                  name="Microfono"
                  state="ok"
                  value={microphone ? microphone.label : "Ingresso predefinito del Mac"}
                  link={{ href: hrefFor("impostazioni"), label: "Scegli o prova il microfono" }}
                />
                <StatusRow
                  name="Modelli sul Mac"
                  state={modelsReady ? "ok" : null}
                  value={
                    !modelsReady
                      ? "In caricamento…"
                      : asrReady
                        ? "Pronti"
                        : "Pronti per l'allenamento; la trascrizione sta caricando"
                  }
                />
              </ul>
            </Card>
          </div>
        </>
      )}
    </>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="text-[0.9375rem] text-ink-2">{children}</p>;
}

/** One line of the set-up check. The state is a word, never a color alone. */
function StatusRow({
  name,
  state,
  value,
  link,
}: {
  name: string;
  /** null: still being checked or loading. */
  state: "ok" | "todo" | null;
  value: string;
  link?: { href: string; label: string };
}) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0">
      <div className="min-w-0 flex-1 basis-56">
        <p className="flex flex-wrap items-center gap-2 font-medium">
          {name}
          {state === "ok" && <Tag tone="good">A posto</Tag>}
          {state === "todo" && <Tag>Da fare</Tag>}
        </p>
        <p className="mt-0.5 text-sm text-ink-2">{value}</p>
      </div>
      {link && (
        <a
          href={link.href}
          tabIndex={TAB_STOP}
          className="inline-flex min-h-6 items-center text-sm font-medium text-brand-ink underline underline-offset-4"
        >
          {link.label}
        </a>
      )}
    </li>
  );
}
