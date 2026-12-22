import type { Accent, AttemptDetail, AttemptListItem } from "@accentforge/contracts";
import { useCallback, useEffect, useState } from "react";
import { Drawer } from "../../components/Drawer";
import { ScoreRing } from "../../components/ScoreRing";
import { RetryIcon, StopIcon, VoiceIcon } from "../../components/icons";
import { StateBadge } from "../../components/score";
import { Button, Chip, Notice, Spinner, Tag } from "../../components/ui";
import { PROGRESS, SCORE } from "../../config";
import { useApi } from "../../lib/apiContext";
import { practiceFromText, setPracticeSet } from "../../lib/practice";
import { navigate } from "../../lib/route";
import { formatDateTime } from "../../lib/text";
import { FluencyFigures } from "../drill/FluencyPanel";
import { PhonemeChips } from "../drill/PhonemeChips";
import { WordCoach } from "../drill/WordCoach";
import { WordTokens, worstWord } from "../drill/WordTokens";
import { useAttemptAudio } from "../drill/useAttemptAudio";
import type { ModelAudio } from "../drill/useModelAudio";

type Mode = AttemptListItem["mode"];

const FILTERS: readonly (readonly [Mode | null, string])[] = [
  [null, "Tutto"],
  ["drill", "Allenamento"],
  ["conversation", "Conversazione"],
];

const MODE_LABEL: Record<Mode, string> = { drill: "Allenamento", conversation: "Conversazione" };

interface Props {
  audio: ModelAudio;
  modelsReady: boolean;
}

/** Every scored attempt, newest first: open one to see its words again and replay it. */
export function History({ audio, modelsReady }: Props) {
  const api = useApi();
  const [mode, setMode] = useState<Mode | null>(null);
  const [items, setItems] = useState<AttemptListItem[] | null>(null);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<AttemptListItem | null>(null);

  const fetchPage = useCallback(
    (offset: number, filter: Mode | null) =>
      api.attempts(PROGRESS.historyPageSize, offset, filter ?? undefined),
    [api],
  );

  useEffect(() => {
    let cancelled = false;
    fetchPage(0, mode)
      .then((page) => {
        if (cancelled) return;
        setItems(page.items);
        setTotal(page.total);
        setFailed(false);
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [fetchPage, mode]);

  const more = async () => {
    if (!items) return;
    setLoading(true);
    try {
      const page = await fetchPage(items.length, mode);
      setItems([...items, ...page.items]);
      setTotal(page.total);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      <div role="group" aria-label="Filtra la cronologia" className="flex flex-wrap gap-2">
        {FILTERS.map(([value, label]) => (
          <Chip key={label} active={mode === value} onClick={() => setMode(value)}>
            {label}
          </Chip>
        ))}
      </div>

      {failed && <Notice tone="error">Non riesco a caricare la cronologia.</Notice>}
      {items === null ? (
        !failed && <Spinner label="Carico la cronologia…" />
      ) : items.length === 0 ? (
        <p className="text-[0.9375rem] text-ink-2">
          {mode === null ? "Ancora nessun tentativo." : "Nessun tentativo di questo tipo."}
        </p>
      ) : (
        <>
          <ul className="divide-y divide-line">
            {items.map((item) => (
              <li
                key={item.attempt_id}
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3 first:pt-0"
              >
                <div className="min-w-0 flex-1 basis-64">
                  <p lang="en" className="line-clamp-2 font-medium">
                    {item.text}
                  </p>
                  <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-2">
                    <span>{formatDateTime(item.created_at)}</span>
                    <Tag>{MODE_LABEL[item.mode]}</Tag>
                    {item.session_title && <span>{item.session_title}</span>}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="inline-flex items-center gap-1.5 text-sm">
                    <StateBadge color={item.color} />
                    <span className="tabular-nums text-ink-2">
                      {Math.round(item.overall_score)} su {SCORE.max}
                    </span>
                  </span>
                  <Button
                    size="sm"
                    variant="secondary"
                    aria-label={`Dettagli del tentativo del ${formatDateTime(item.created_at)}: ${item.text}`}
                    onClick={() => setOpen(item)}
                  >
                    Dettagli
                  </Button>
                </div>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p role="status" className="text-sm text-ink-2">
              {items.length} di {total}
            </p>
            {items.length < total && (
              <Button size="sm" variant="ghost" disabled={loading} onClick={() => void more()}>
                {loading ? "Carico…" : "Mostra altri"}
              </Button>
            )}
          </div>
        </>
      )}

      <Drawer open={open !== null} onClose={() => setOpen(null)} title="Tentativo">
        {open && (
          <AttemptView key={open.attempt_id} item={open} audio={audio} modelsReady={modelsReady} />
        )}
      </Drawer>
    </div>
  );
}

/** One past attempt in full. Render with key={attempt_id}. */
function AttemptView({
  item,
  audio,
  modelsReady,
}: {
  item: AttemptListItem;
  audio: ModelAudio;
  modelsReady: boolean;
}) {
  const api = useApi();
  const mine = useAttemptAudio();
  const [detail, setDetail] = useState<AttemptDetail | null>(null);
  const [failed, setFailed] = useState(false);
  const [picked, setPicked] = useState<number | null | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    api
      .attemptDetail(item.attempt_id)
      .then((d) => !cancelled && setDetail(d))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [api, item.attempt_id]);

  const selected =
    picked !== undefined
      ? picked
      : detail
        ? (detail.focus[0]?.word_idx ?? worstWord(detail.words))
        : null;
  const word = detail?.words.find((w) => w.idx === selected) ?? null;
  const accent: Accent = item.accent;
  const sentence = detail?.target_text ?? (item.mode === "drill" ? item.text : null);

  const retry = () => {
    if (!sentence) return;
    setPracticeSet(practiceFromText(sentence));
    navigate("allenamento");
  };

  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <p className="flex flex-wrap items-center gap-2 text-sm text-ink-2">
          <span>{formatDateTime(item.created_at)}</span>
          <Tag>{MODE_LABEL[item.mode]}</Tag>
          <Tag>{accent === "en-GB" ? "Britannico" : "Americano"}</Tag>
        </p>
        <div className="flex items-center gap-4">
          <ScoreRing score={item.overall_score} color={item.color} size={84} showState={false} label="Punteggio del tentativo" />
          <p lang="en" className="min-w-0 font-display text-lg leading-snug font-semibold">
            {item.text}
          </p>
        </div>
        {!item.comparable && (
          <Notice>
            Valutato con una versione precedente del motore
            {detail ? ` (${detail.scorer_version})` : ""}: resta in cronologia, ma non entra nelle
            statistiche.
          </Notice>
        )}
        <div className="flex flex-wrap gap-2">
          {item.has_audio && (
            <Button
              size="sm"
              icon={mine.playing === null ? <VoiceIcon size={16} /> : <StopIcon size={16} />}
              onClick={() => {
                if (mine.playing !== null) return mine.stop();
                audio.stop();
                void mine.play(item.attempt_id);
              }}
            >
              {mine.playing === null ? "Riascoltati" : "Ferma"}
            </Button>
          )}
          {sentence && (
            <Button size="sm" variant="soft" icon={<RetryIcon size={16} />} onClick={retry}>
              Riprova questa frase
            </Button>
          )}
        </div>
        {mine.failed && <Notice tone="warn">La registrazione non è più disponibile.</Notice>}
        {!item.has_audio && (
          <p className="text-sm text-ink-3">
            La registrazione è stata eliminata; il punteggio resta.
          </p>
        )}
      </section>

      <section className="space-y-3">
        <h3 className="font-display text-lg font-semibold">Parola per parola</h3>
        {detail ? (
          <>
            <WordTokens
              words={detail.words}
              selected={selected}
              onSelect={setPicked}
              label="Parole del tentativo"
              size="md"
            />
            {word && (
              <div className="space-y-4 rounded-card border border-line p-4">
                <PhonemeChips phonemes={word.phonemes} />
                <WordCoach word={word} accent={accent} focus={detail.focus} audio={audio} modelsReady={modelsReady} />
              </div>
            )}
          </>
        ) : failed ? (
          <Notice tone="warn">Non riesco a caricare il dettaglio di questo tentativo.</Notice>
        ) : (
          <Spinner label="Carico il dettaglio…" />
        )}
      </section>

      {detail?.fluency && (
        <section className="space-y-3">
          <h3 className="font-display text-lg font-semibold">Ritmo</h3>
          <FluencyFigures metrics={detail.fluency} />
          {detail.transcript && (
            <p className="text-sm text-ink-2">
              Ho capito: <span lang="en">“{detail.transcript}”</span>
            </p>
          )}
        </section>
      )}
    </div>
  );
}
