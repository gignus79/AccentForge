import type { SoundStat } from "@accentforge/contracts";
import { useState } from "react";
import { type ScoreColor, StateBadge, colorOfScore } from "../../components/score";
import { Button } from "../../components/ui";
import { PROGRESS, SCORE } from "../../config";
import { changeText, plural } from "../../lib/text";

/** The fill carries the state; the track is the soft step of the same color. */
const METER: Record<ScoreColor, { track: string; fill: string }> = {
  green: { track: "bg-good-soft", fill: "bg-good" },
  yellow: { track: "bg-near-soft", fill: "bg-near" },
  red: { track: "bg-off-soft", fill: "bg-off" },
};

interface Props {
  sounds: readonly SoundStat[];
  /** `key` of the sound whose practice session is being prepared. */
  busyKey: string | null;
  onPractise: (sound: SoundStat) => void;
  /** Opens the guide card of a sound. */
  onGuide: (tipId: string) => void;
}

/** The user's sounds from the weakest up: how often they go wrong, what they turn into, where. */
export function SoundList({ sounds, busyKey, onPractise, onGuide }: Props) {
  const [all, setAll] = useState(false);
  const shown = all ? sounds : sounds.slice(0, PROGRESS.soundsShown);

  return (
    <div className="space-y-4">
      <ol className="grid gap-3 lg:grid-cols-2">
        {shown.map((sound) => {
          const color = colorOfScore(sound.mean_score);
          const meter = METER[color];
          const change = changeText(sound.change);
          const confusions = sound.confusions.filter((c) => c.count > 0);
          return (
            <li key={sound.key} className="flex flex-col gap-2.5 rounded-control border border-line p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <h3 className="font-semibold">{sound.title_it}</h3>
                {sound.keyword && (
                  <p className="text-sm text-ink-2">
                    come in <span lang="en" className="font-medium text-ink">{sound.keyword}</span>
                  </p>
                )}
              </div>

              <div aria-hidden="true" className={`h-2 overflow-hidden rounded-full ${meter.track}`}>
                <div
                  className={`h-full rounded-full ${meter.fill}`}
                  style={{ width: `${Math.max(0, Math.min(SCORE.max, sound.mean_score))}%` }}
                />
              </div>

              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-2">
                <StateBadge color={color} />
                <span className="tabular-nums">
                  media {Math.round(sound.mean_score)} su {SCORE.max}
                </span>
              </p>
              <p className="text-sm text-ink-2 tabular-nums">
                sbagliato {sound.error_count} {sound.error_count === 1 ? "volta" : "volte"} su {sound.count}
                {change && `, ${change}`}
              </p>

              {confusions.length > 0 && (
                <p className="text-sm">
                  <span className="text-ink-2">Di solito diventa </span>
                  {confusions.map((c, i) => (
                    <span key={c.detected ?? "none"}>
                      {i > 0 && ", "}
                      {c.detected ? (
                        <span className="font-ipa font-semibold">/{c.detected}/</span>
                      ) : (
                        <span className="font-semibold">muto</span>
                      )}{" "}
                      <span className="text-ink-2 tabular-nums">({plural(c.count, "volta", "volte")})</span>
                    </span>
                  ))}
                </p>
              )}
              {sound.examples.length > 0 && (
                <p className="text-sm text-ink-2">
                  Nelle parole: <span lang="en">{sound.examples.join(", ")}</span>
                </p>
              )}

              <div className="mt-auto flex flex-wrap gap-2 pt-1">
                <Button
                  size="sm"
                  variant="soft"
                  disabled={busyKey !== null}
                  aria-label={`Allena: ${sound.title_it}`}
                  onClick={() => onPractise(sound)}
                >
                  {busyKey === sound.key ? "Preparo le frasi…" : "Allena"}
                </Button>
                {sound.tip_id && (
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Come si pronuncia: ${sound.title_it}`}
                    onClick={() => sound.tip_id && onGuide(sound.tip_id)}
                  >
                    Come si pronuncia
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      {sounds.length > PROGRESS.soundsShown && (
        <Button size="sm" variant="ghost" aria-expanded={all} onClick={() => setAll((a) => !a)}>
          {all ? "Mostra solo i più deboli" : `Mostra tutti i ${sounds.length} suoni`}
        </Button>
      )}
    </div>
  );
}
