import type { DrillAttemptResponse, WordScore } from "@accentforge/contracts";
import { useState } from "react";
import { playSamples, type Recording } from "../../audio/recorder";
import { sliceMs } from "../../audio/wav";
import { Button } from "../../components/ui";
import { COLOR_CLASSES, COLOR_LABEL, errorTypeLabel, scoreDelta } from "../../lib/text";

interface Props {
  attempt: DrillAttemptResponse;
  recording: Recording;
  onPlayModel: () => void;
}

/** Word colors straight from the local scorer (PRD §5.2), phoneme detail on click, A/B playback. */
export function ScoreView({ attempt, recording, onPlayModel }: Props) {
  const { result, previous_overall_score } = attempt;
  const [selected, setSelected] = useState<number | null>(() => worstWord(result.words));
  const word = result.words.find((w) => w.idx === selected) ?? null;
  const delta = scoreDelta(result.overall_score, previous_overall_score);

  const playMine = () => void playSamples(recording.samples, recording.sampleRate);
  const playWord = (w: WordScore) => {
    if (w.start_ms === null || w.end_ms === null) return;
    void playSamples(sliceMs(recording.samples, recording.sampleRate, w.start_ms, w.end_ms), recording.sampleRate);
  };

  return (
    <div className="space-y-5">
      <div className="flex items-end justify-between gap-4">
        <div>
          <div className="text-5xl font-semibold tabular-nums">{Math.round(result.overall_score)}</div>
          <div className="text-sm text-stone-500">
            punteggio complessivo
            {delta && (
              <span
                className={`ml-2 font-medium ${delta.startsWith("+") ? "text-emerald-700" : delta === "=" ? "" : "text-rose-700"}`}
              >
                {delta} rispetto al tentativo precedente
              </span>
            )}
          </div>
        </div>
        <div className="flex gap-2">
          <Button onClick={onPlayModel}>▶ Modello</Button>
          <Button onClick={playMine}>▶ Tu</Button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {result.words.map((w) => (
          <button
            key={w.idx}
            type="button"
            onClick={() => setSelected(w.idx)}
            title={`${Math.round(w.score)} · ${COLOR_LABEL[w.color]}`}
            className={`rounded-lg px-2.5 py-1 text-xl ring-1 transition ${COLOR_CLASSES[w.color]} ${
              w.idx === selected ? "ring-2 ring-stone-900" : ""
            }`}
          >
            {w.word}
          </button>
        ))}
      </div>

      {word && (
        <div className="rounded-xl bg-stone-50 p-4 ring-1 ring-stone-200">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <span className="text-lg font-medium">{word.word}</span>
              <span className="ml-2 text-sm text-stone-500">
                {Math.round(word.score)} · {COLOR_LABEL[word.color]}
              </span>
            </div>
            <Button variant="ghost" onClick={() => playWord(word)} disabled={word.start_ms === null}>
              ▶ Ascolta la tua parola
            </Button>
          </div>
          <table className="w-full text-sm">
            <thead className="text-left text-stone-500">
              <tr>
                <th className="py-1 font-normal">Atteso</th>
                <th className="py-1 font-normal">Rilevato</th>
                <th className="py-1 font-normal">Esito</th>
                <th className="py-1 text-right font-normal">Punteggio</th>
              </tr>
            </thead>
            <tbody>
              {word.phonemes.map((p) => (
                <tr key={p.idx} className="border-t border-stone-200">
                  <td className="py-1.5 font-mono text-base">{p.expected ? `/${p.expected}/` : "—"}</td>
                  <td className="py-1.5 font-mono text-base">{p.detected ? `/${p.detected}/` : "—"}</td>
                  <td className="py-1.5">{errorTypeLabel(p.error_type)}</td>
                  <td className="py-1.5 text-right tabular-nums">{Math.round(p.score)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function worstWord(words: WordScore[]): number | null {
  const worst = [...words].sort((a, b) => a.score - b.score)[0];
  return worst && worst.color !== "green" ? worst.idx : null;
}
