import type { SoundStat, UserSettings, WeaknessesResponse } from "@accentforge/contracts";
import { useEffect, useMemo, useState } from "react";
import { Drawer } from "../../components/Drawer";
import { TrendChart } from "../../components/TrendChart";
import { ProgressIcon } from "../../components/icons";
import {
  Button,
  ButtonLink,
  Card,
  Disclosure,
  EmptyState,
  Notice,
  PageHeader,
  Segmented,
  Skeleton,
  Stat,
} from "../../components/ui";
import { PROGRESS, SCORE } from "../../config";
import { TAB_STOP } from "../../lib/a11y";
import { useApi } from "../../lib/apiContext";
import type { ChartPoint } from "../../lib/chart";
import { tipById, useGuide } from "../../lib/guide";
import { practiceFromRecovery, setPracticeSet } from "../../lib/practice";
import { hrefFor, navigate } from "../../lib/route";
import { formatDay, plural } from "../../lib/text";
import type { ScreenProps } from "../../screens";
import { useModelAudio } from "../drill/useModelAudio";
import { SoundCard } from "../guide/SoundCard";
import { History } from "./History";
import { SoundList } from "./SoundList";

type Period = (typeof PROGRESS.periods)[number];

const PERIODS = PROGRESS.periods.map((d) => [d, `${d} giorni`] as const);

const SCORE_DOMAIN = [0, SCORE.max] as const;
const SCORE_REFERENCES = [
  { value: SCORE.green, label: "bene" },
  { value: SCORE.yellow, label: "quasi" },
] as const;

/** Key of the recovery session on the user's weakest sounds, as opposed to one sound's `key`. */
const ALL_WEAK = "*";

const outOf = (v: number) => `${Math.round(v)} su ${SCORE.max}`;
const oneDecimal = (v: number) => v.toFixed(1).replace(".", ",");

/** Where the user stands: trend, weakest sounds, rhythm, recurring grammar slips, history. */
export function ProgressScreen({ modelsReady }: ScreenProps) {
  const api = useApi();
  const guide = useGuide();
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [days, setDays] = useState<Period>(PROGRESS.defaultPeriod);
  const [data, setData] = useState<WeaknessesResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tipId, setTipId] = useState<string | null>(null);
  const audio = useModelAudio(settings?.accent ?? "en-US", settings?.tts_speed ?? 1);

  useEffect(() => {
    let cancelled = false;
    api
      .settings()
      .then((s) => !cancelled && setSettings(s.settings))
      .catch(() => undefined); // only the model voice needs them
    return () => {
      cancelled = true;
    };
  }, [api]);

  useEffect(() => {
    let cancelled = false;
    api
      .weaknesses(days)
      .then((w) => {
        if (cancelled) return;
        setData(w);
        setFailed(false);
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [api, days]);

  // While another period loads, the previous one stays on screen, dimmed.
  const stale = data !== null && data.overview.days !== days && !failed;

  const practise = async (key: string, phonemes?: string[]) => {
    setBusy(key);
    setNotice(null);
    try {
      const set = practiceFromRecovery(await api.recovery(phonemes ? { phonemes } : {}));
      if (!set) {
        setNotice("Non ho trovato frasi adatte a questi suoni.");
        return;
      }
      setPracticeSet(set);
      navigate("allenamento");
    } catch {
      setNotice("Non sono riuscito a preparare l'allenamento. Riprova.");
    } finally {
      setBusy(null);
    }
  };

  const scorePoints = useMemo<ChartPoint[]>(
    () =>
      (data?.score_trend ?? []).map((d) => ({
        day: d.day,
        value: d.mean_score,
        note: plural(d.attempts, "tentativo", "tentativi"),
      })),
    [data],
  );
  const fluency = useMemo(() => data?.fluency_trend ?? [], [data]);
  const fluencyCharts = useMemo(
    () =>
      [
        {
          label: "Parole al minuto",
          format: (v: number) => `${Math.round(v)} parole al minuto`,
          short: undefined,
          value: (d: (typeof fluency)[number]) => d.wpm,
        },
        {
          label: "Pause per tentativo",
          format: (v: number) => `${oneDecimal(v)} pause per tentativo`,
          short: oneDecimal,
          value: (d: (typeof fluency)[number]) => d.pauses_per_attempt,
        },
        {
          label: "Riempitivi per tentativo",
          format: (v: number) => `${oneDecimal(v)} riempitivi per tentativo`,
          short: oneDecimal,
          value: (d: (typeof fluency)[number]) => d.fillers_per_attempt,
        },
      ].map((chart) => ({
        ...chart,
        points: fluency.map((d) => ({ day: d.day, value: chart.value(d) })),
      })),
    [fluency],
  );

  const overview = data?.overview;
  const tip = tipById(guide, tipId);
  const empty = overview !== undefined && overview.attempts === 0;

  return (
    <>
      <PageHeader
        title="Progressi"
        description="Come sta andando la tua pronuncia: i suoni che migliorano, quelli da allenare e tutti i tentativi fatti."
      />

      <div className="space-y-6">
        <Segmented label="Periodo" value={days} options={PERIODS} onChange={setDays} />

        {failed && <Notice tone="error">Non riesco a caricare i tuoi progressi dal motore locale.</Notice>}
        {notice && <Notice tone="warn">{notice}</Notice>}

        {data === null || overview === undefined ? (
          !failed && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Skeleton radius="card" className="h-24" />
                <Skeleton radius="card" className="h-24" />
                <Skeleton radius="card" className="h-24" />
                <Skeleton radius="card" className="h-24" />
              </div>
              <Skeleton radius="card" className="h-64" />
            </div>
          )
        ) : empty ? (
          <EmptyState
            icon={<ProgressIcon />}
            title={`Nessun tentativo negli ultimi ${days} giorni`}
            action={
              <ButtonLink variant="primary" href={hrefFor("allenamento")}>
                Vai all'allenamento
              </ButtonLink>
            }
          >
            Registra qualche frase: qui trovi l'andamento del punteggio e i suoni su cui conviene
            lavorare.
          </EmptyState>
        ) : (
          <div aria-busy={stale} className={`space-y-6 transition-opacity ${stale ? "opacity-60" : ""}`}>
            <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat
                label="Punteggio medio"
                value={overview.mean_score === null ? "–" : Math.round(overview.mean_score)}
                hint={
                  overview.best_score === null
                    ? `su ${SCORE.max}`
                    : `su ${SCORE.max} · migliore ${Math.round(overview.best_score)}`
                }
              />
              <Stat
                label="Tentativi"
                value={overview.attempts}
                hint={`${overview.drill_attempts} in allenamento · ${overview.conversation_turns} in conversazione`}
              />
              <Stat
                label="Giorni di pratica"
                value={overview.practice_days}
                hint={`negli ultimi ${overview.days}`}
              />
              <Stat
                label="Serie attuale"
                value={overview.streak_days}
                hint={overview.streak_days === 1 ? "giorno di fila" : "giorni di fila"}
              />
            </dl>

            {overview.excluded_attempts > 0 && (
              <Notice>
                {plural(overview.excluded_attempts, "tentativo non è contato", "tentativi non sono contati")}
                : sono stati valutati con una versione precedente del motore e i punteggi non
                sarebbero confrontabili.
              </Notice>
            )}

            <Card title="Andamento del punteggio">
              <p className="mb-4 text-[0.9375rem] text-ink-2">
                La media dei tuoi tentativi, giorno per giorno.
              </p>
              <TrendChart
                label="Punteggio medio per giorno"
                points={scorePoints}
                domain={SCORE_DOMAIN}
                references={SCORE_REFERENCES}
                format={outOf}
                table={{ value: "Punteggio medio", note: "Tentativi" }}
              />
            </Card>

            <Card
              title="I suoni su cui lavorare"
              actions={
                data.sounds.length > 0 && (
                  <Button
                    variant="primary"
                    disabled={busy !== null}
                    onClick={() => void practise(ALL_WEAK)}
                  >
                    {busy === ALL_WEAK ? "Preparo le frasi…" : "Allena i miei punti deboli"}
                  </Button>
                )
              }
            >
              {data.sounds.length === 0 ? (
                <p className="text-[0.9375rem] text-ink-2">
                  Servono ancora alcuni tentativi per capire quali suoni ti danno più filo da
                  torcere.
                </p>
              ) : (
                <SoundList
                  sounds={data.sounds}
                  busyKey={busy}
                  onPractise={(sound: SoundStat) => void practise(sound.key, sound.phonemes)}
                  onGuide={setTipId}
                />
              )}
            </Card>

            {data.insertions.length > 0 && (
              <Card title="Suoni in più">
                <p className="mb-3 text-[0.9375rem] text-ink-2">
                  Suoni che aggiungi e che in inglese non ci sono: tipico di chi parla italiano.
                </p>
                <ul className="grid gap-3 sm:grid-cols-2">
                  {data.insertions.map((insertion) => (
                    <li key={insertion.key} className="rounded-control border border-line p-3.5">
                      <p className="font-semibold">{insertion.title_it}</p>
                      <p className="mt-1 text-sm text-ink-2 tabular-nums">
                        {plural(insertion.count, "volta", "volte")}
                        {insertion.examples.length > 0 && (
                          <>
                            {" "}
                            · per esempio in <span lang="en">{insertion.examples.join(", ")}</span>
                          </>
                        )}
                      </p>
                    </li>
                  ))}
                </ul>
              </Card>
            )}

            {fluency.length > 0 && (
              <Card title="Ritmo e scorrevolezza">
                <p className="mb-4 text-[0.9375rem] text-ink-2">
                  Misurati sui turni di conversazione e sulle frasi di cui hai chiesto l'analisi del
                  ritmo.
                </p>
                <div className="grid gap-x-6 gap-y-5 md:grid-cols-3">
                  {fluencyCharts.map((chart) => (
                    <figure key={chart.label} className="min-w-0">
                      <figcaption className="mb-1 text-sm font-medium">{chart.label}</figcaption>
                      <TrendChart
                        label={`${chart.label}, per giorno`}
                        points={chart.points}
                        format={chart.format}
                        formatShort={chart.short}
                        size="sm"
                      />
                    </figure>
                  ))}
                </div>
                <Disclosure summary="Mostra i dati in tabella" className="mt-4">
                  <div role="group" aria-label="Ritmo e scorrevolezza: tabella" tabIndex={TAB_STOP} className="max-h-64 overflow-auto rounded-control">
                    <table className="w-full text-left text-sm">
                      <caption className="sr-only">Ritmo e scorrevolezza, per giorno</caption>
                      <thead>
                        <tr className="border-b border-line text-ink-2">
                          {["Giorno", "Parole al minuto", "Pause per tentativo", "Riempitivi per tentativo", "Tentativi"].map(
                            (heading) => (
                              <th key={heading} scope="col" className="py-1.5 pr-4 font-medium">
                                {heading}
                              </th>
                            ),
                          )}
                        </tr>
                      </thead>
                      <tbody>
                        {fluency.map((d) => (
                          <tr key={d.day} className="border-b border-line last:border-0">
                            <th scope="row" className="py-1.5 pr-4 font-normal whitespace-nowrap">
                              {formatDay(d.day)}
                            </th>
                            <td className="py-1.5 pr-4 tabular-nums">{Math.round(d.wpm)}</td>
                            <td className="py-1.5 pr-4 tabular-nums">{oneDecimal(d.pauses_per_attempt)}</td>
                            <td className="py-1.5 pr-4 tabular-nums">{oneDecimal(d.fillers_per_attempt)}</td>
                            <td className="py-1.5 tabular-nums">{d.attempts}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Disclosure>
              </Card>
            )}

            {data.grammar.length > 0 && (
              <Card title="Grammatica nelle conversazioni">
                <p className="mb-3 text-[0.9375rem] text-ink-2">
                  Le correzioni che Claude ti ha fatto più spesso, per tipo.
                </p>
                <div className="space-y-2">
                  {data.grammar.map((category) => (
                    <Disclosure
                      key={category.category}
                      summary={
                        <span className="flex flex-wrap items-baseline gap-x-2">
                          <span>{category.label_it}</span>
                          <span className="text-sm font-normal text-ink-2 tabular-nums">
                            {plural(category.count, "correzione", "correzioni")}
                          </span>
                        </span>
                      }
                    >
                      <ul className="space-y-3">
                        {category.examples.map((example, i) => (
                          <li key={i}>
                            <p lang="en">
                              <del className="text-off-ink decoration-2">{example.span}</del>
                              <span aria-hidden="true" className="mx-2 text-ink-3">
                                →
                              </span>
                              <span lang="it" className="sr-only">
                                , meglio:{" "}
                              </span>
                              <ins className="font-semibold text-good-ink no-underline">{example.correction}</ins>
                            </p>
                            <p className="mt-0.5 text-sm text-ink-2">{example.explanation}</p>
                          </li>
                        ))}
                      </ul>
                    </Disclosure>
                  ))}
                </div>
              </Card>
            )}
          </div>
        )}

        <Card title="Cronologia">
          <History audio={audio} modelsReady={modelsReady} />
        </Card>
      </div>

      <Drawer open={tip !== null} onClose={() => setTipId(null)} title={tip?.title_it ?? "Suono"}>
        {tip && (
          <SoundCard
            tip={tip}
            accent={settings?.accent ?? "en-US"}
            audio={audio}
            modelsReady={modelsReady}
          />
        )}
      </Drawer>
    </>
  );
}
