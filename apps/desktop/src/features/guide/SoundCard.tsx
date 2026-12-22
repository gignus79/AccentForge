import type { Accent, PhonemeTip } from "@accentforge/contracts";
import { useState } from "react";
import { Button } from "../../components/ui";
import { UI } from "../../config";
import type { ModelAudio } from "../drill/useModelAudio";
import { PlayWord } from "./PlayWord";

interface Props {
  tip: PhonemeTip;
  accent: Accent;
  audio: ModelAudio;
  modelsReady: boolean;
  /** Leave out "how to make it" when the caller already printed that text. */
  omitHow?: boolean;
  /** Leave out the note about the user's accent when the caller already printed it. */
  omitAccentNote?: boolean;
}

/**
 * One card of the articulation guide for Italian speakers: how the sound is made, the typical
 * Italian mistake, a self-check, and words to hear and repeat. The text comes from the engine
 * (config/phoneme_tips.toml); the card works offline.
 */
export function SoundCard({
  tip,
  accent,
  audio,
  modelsReady,
  omitHow = false,
  omitAccentNote = false,
}: Props) {
  const [allPairs, setAllPairs] = useState(false);
  const pairs = tip.minimal_pairs ?? [];
  const shownPairs = allPairs ? pairs : pairs.slice(0, UI.minimalPairsShown);
  const words = tip.practice_words ?? [];
  const accentNote = tip.accent_notes_it?.[accent];

  return (
    <div className="space-y-3.5 text-[0.9375rem] leading-relaxed">
      <dl className="space-y-2.5">
        {!omitHow && (
          <div>
            <dt className="text-sm font-semibold text-ink">Come si fa</dt>
            <dd className="text-ink-2">{tip.how_it}</dd>
          </div>
        )}
        <div>
          <dt className="text-sm font-semibold text-ink">L'errore tipico di chi parla italiano</dt>
          <dd className="text-ink-2">{tip.italian_trap_it}</dd>
        </div>
        {tip.check_it && (
          <div>
            <dt className="text-sm font-semibold text-ink">Come controllare da solo</dt>
            <dd className="text-ink-2">{tip.check_it}</dd>
          </div>
        )}
        {accentNote && !omitAccentNote && (
          <div>
            <dt className="text-sm font-semibold text-ink">Nel tuo accento</dt>
            <dd className="text-ink-2">{accentNote}</dd>
          </div>
        )}
      </dl>

      {pairs.length > 0 && (
        <div>
          <p className="text-sm font-semibold">Coppie da distinguere</p>
          <p className="text-sm text-ink-2">
            Ascolta le due parole una dopo l'altra: cambia solo quel suono.
          </p>
          <ul className="mt-2 space-y-2">
            {shownPairs.map((pair) => (
              <li key={pair.join("|")} className="flex flex-wrap items-center gap-1.5">
                {pair.map((w, i) => (
                  <span key={w} className="inline-flex items-center gap-1.5">
                    {i > 0 && (
                      <span aria-hidden="true" className="text-sm text-ink-3">
                        non
                      </span>
                    )}
                    <PlayWord word={w} audio={audio} disabled={!modelsReady} />
                  </span>
                ))}
              </li>
            ))}
          </ul>
          {pairs.length > UI.minimalPairsShown && !allPairs && (
            <Button size="sm" variant="ghost" className="mt-1.5" onClick={() => setAllPairs(true)}>
              Mostra altre {pairs.length - UI.minimalPairsShown} coppie
            </Button>
          )}
        </div>
      )}

      {words.length > 0 && (
        <div>
          <p className="text-sm font-semibold">Parole per allenarti</p>
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {words.map((w) => (
              <li key={w}>
                <PlayWord word={w} audio={audio} disabled={!modelsReady} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
