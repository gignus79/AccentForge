import type { ConversationDetail } from "@accentforge/contracts";
import { useState } from "react";
import { colorOfScore, StateBadge } from "../../components/score";
import { Button, Card, Notice } from "../../components/ui";
import { SCORE } from "../../config";
import { useApi } from "../../lib/apiContext";
import { practiceFromRecovery, setPracticeSet } from "../../lib/practice";
import { navigate } from "../../lib/route";
import { formatUsd, plural } from "../../lib/text";

/**
 * The wrap-up of a finished conversation: what went well and what to work on (written by Claude,
 * or built locally when Claude is not available) and the sounds to practise, which come from the
 * local scorer.
 */
export function Summary({ detail }: { detail: ConversationDetail }) {
  const api = useApi();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const summary = detail.summary;
  if (!summary) return null;

  const sounds = summary.practice_sounds;
  const practise = async () => {
    setBusy(true);
    setError(null);
    try {
      const session = await api.recovery({ phonemes: sounds.flatMap((s) => s.phonemes) });
      const set = practiceFromRecovery(session);
      if (!set) {
        setError("Non ho trovato frasi per questi suoni.");
        return;
      }
      setPracticeSet(set);
      navigate("allenamento");
    } catch {
      setError("Non sono riuscito a preparare l'allenamento. Riprova.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <Card title="Com'è andata">
        <div className="space-y-4 text-[0.9375rem] leading-relaxed">
          <p className="text-base">{summary.overview_it}</p>
          {summary.points.length > 0 && (
            <ol className="space-y-3">
              {summary.points.map((point, i) => (
                <li key={point.title_it} className="flex gap-3">
                  <span
                    aria-hidden="true"
                    className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-brand-soft text-xs font-bold text-brand-ink"
                  >
                    {i + 1}
                  </span>
                  <div className="min-w-0">
                    <p className="font-semibold">{point.title_it}</p>
                    <p className="text-ink-2">{point.detail_it}</p>
                  </div>
                </li>
              ))}
            </ol>
          )}
          {summary.unavailable && (
            <Notice>
              Riepilogo preparato senza Claude, dai dati del motore locale. {summary.unavailable.message}
            </Notice>
          )}
          {detail.cost_usd > 0 && (
            <p className="text-sm text-ink-3">
              Costo stimato di questa conversazione: {formatUsd(detail.cost_usd)}.
            </p>
          )}
        </div>
      </Card>

      <Card title="Suoni da allenare">
        {sounds.length === 0 ? (
          <p className="text-[0.9375rem] text-ink-2">
            Nessun suono è emerso come punto debole in questa conversazione: servono alcuni turni
            parlati perché il motore possa dirlo.
          </p>
        ) : (
          <div className="space-y-4">
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {sounds.map((sound) => (
                <li key={sound.key} className="rounded-control border border-line p-3.5">
                  <p className="font-semibold">{sound.title_it}</p>
                  <p className="mt-1.5 flex flex-wrap items-center gap-2 text-sm text-ink-2">
                    <StateBadge color={colorOfScore(sound.mean_score)} />
                    <span className="tabular-nums">
                      media {Math.round(sound.mean_score)} su {SCORE.max}, in{" "}
                      {plural(sound.count, "parola", "parole")}
                    </span>
                  </p>
                  {sound.examples.length > 0 && (
                    <p className="mt-1.5 text-sm text-ink-2">
                      Per esempio: <span lang="en">{sound.examples.join(", ")}</span>
                    </p>
                  )}
                </li>
              ))}
            </ul>
            <Button variant="primary" disabled={busy} onClick={() => void practise()}>
              {busy ? "Preparo le frasi…" : "Allena questi suoni"}
            </Button>
            {error && <Notice tone="warn">{error}</Notice>}
          </div>
        )}
      </Card>
    </div>
  );
}
