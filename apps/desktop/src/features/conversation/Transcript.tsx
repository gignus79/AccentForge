import { ChevronRightIcon, SpeakerIcon } from "../../components/icons";
import { SCORE_TONES, StateBadge } from "../../components/score";
import { Button, IconButton, Tag } from "../../components/ui";
import { SCORE } from "../../config";
import { plural } from "../../lib/text";
import { type PartnerTurn, type Turn, type UserTurn, alignWords, correctionCount } from "./live";

interface Props {
  turns: readonly Turn[];
  /** Who the user talks to: "Sarah, responsabile delle assunzioni". */
  partner: string;
  /** Opens the corrections of one of the user's turns. */
  onDetail: (turn: UserTurn) => void;
  /** Plays a partner's line again; omitted when the voice is not available. */
  onReplay?: (turn: PartnerTurn) => void;
}

/** The conversation as a list of turns: the partner on the left, the user on the right. */
export function Transcript({ turns, partner, onDetail, onReplay }: Props) {
  return (
    <ol aria-label="Conversazione" className="space-y-4">
      {turns.map((turn) =>
        turn.kind === "partner" ? (
          <li key={turn.key} className="flex justify-start">
            <div className="max-w-[min(100%,36rem)] space-y-1">
              <p className="px-1 text-xs font-medium text-ink-2">{partner}</p>
              <div className="flex items-end gap-1">
                <p
                  lang="en"
                  aria-busy={turn.streaming}
                  className="rounded-card rounded-bl-md border border-line bg-surface px-4 py-3 text-[1.0625rem] leading-relaxed"
                >
                  {turn.text}
                  {turn.streaming && <span aria-hidden="true" className="ml-0.5 animate-pulse">▍</span>}
                </p>
                {onReplay && !turn.streaming && (
                  <IconButton
                    size="sm"
                    label="Riascolta questa battuta"
                    icon={<SpeakerIcon size={18} />}
                    onClick={() => onReplay(turn)}
                  />
                )}
              </div>
            </div>
          </li>
        ) : (
          <li key={turn.key} className="flex justify-end">
            <UserBubble turn={turn} onDetail={() => onDetail(turn)} />
          </li>
        ),
      )}
    </ol>
  );
}

function UserBubble({ turn, onDetail }: { turn: UserTurn; onDetail: () => void }) {
  const pieces = alignWords(turn.text, turn.words);
  const corrections = correctionCount(turn);
  const hasDetail =
    turn.attemptId !== null || turn.analysis !== null || turn.analysisNote !== null || turn.fluency !== null;

  return (
    <div className="max-w-[min(100%,36rem)] space-y-1">
      <p className="px-1 text-right text-xs font-medium text-ink-2">Tu</p>
      <div className="rounded-card rounded-br-md bg-brand-soft px-4 py-3">
        <p lang="en" className="text-[1.0625rem] leading-relaxed">
          {pieces.map((piece, i) => {
            const tone = piece.word && piece.word.color !== "green" ? SCORE_TONES[piece.word.color] : null;
            return (
              <span key={i}>
                {i > 0 && " "}
                {tone ? (
                  <span className={tone.mark}>
                    {piece.text}
                    <span lang="it" className="sr-only">
                      {" "}
                      ({tone.label})
                    </span>
                  </span>
                ) : (
                  piece.text
                )}
              </span>
            );
          })}
        </p>
        <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1.5">
          {turn.score !== null && turn.color !== null && (
            <span className="inline-flex items-center gap-1.5 text-sm">
              <StateBadge color={turn.color} />
              <span className="tabular-nums text-ink-2">
                pronuncia {Math.round(turn.score)} su {SCORE.max}
              </span>
            </span>
          )}
          {turn.attemptId === null && !turn.pending && <Tag>scritto</Tag>}
          {turn.analysis && (
            <Tag tone={corrections === 0 ? "good" : "brand"}>
              {corrections === 0 ? "nessuna correzione" : plural(corrections, "correzione", "correzioni")}
            </Tag>
          )}
          {turn.pending && (
            <span role="status" className="inline-flex items-center gap-1.5 text-sm text-ink-2">
              <span
                aria-hidden="true"
                className="size-3.5 animate-spin rounded-full border-2 border-line-strong border-t-brand"
              />
              Analizzo…
            </span>
          )}
          {hasDetail && (
            <Button
              size="sm"
              variant="ghost"
              className="ml-auto"
              aria-label={`Dettagli del turno: ${turn.text}`}
              onClick={onDetail}
            >
              Dettagli
              <ChevronRightIcon size={16} />
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
