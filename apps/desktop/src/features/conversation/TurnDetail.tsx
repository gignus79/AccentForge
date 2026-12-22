import type { Accent, FocusItem, WordScore } from "@accentforge/contracts";
import { useEffect, useState } from "react";
import { ScoreRing } from "../../components/ScoreRing";
import { StopIcon, VoiceIcon } from "../../components/icons";
import { Button, Notice, Spinner } from "../../components/ui";
import { useApi } from "../../lib/apiContext";
import { grammarCategoryLabel } from "../../lib/text";
import { FluencyFigures } from "../drill/FluencyPanel";
import { PhonemeChips } from "../drill/PhonemeChips";
import { WordCoach } from "../drill/WordCoach";
import { WordTokens, worstWord } from "../drill/WordTokens";
import { useAttemptAudio } from "../drill/useAttemptAudio";
import type { ModelAudio } from "../drill/useModelAudio";
import type { UserTurn } from "./live";

interface Props {
  turn: UserTurn;
  accent: Accent;
  audio: ModelAudio;
  modelsReady: boolean;
}

/**
 * Everything about one of the user's turns: pronunciation word by word (from the local scorer),
 * corrections and a more natural wording (from Claude), rhythm. Render with key={turn.key}.
 */
export function TurnDetail({ turn, accent, audio, modelsReady }: Props) {
  const api = useApi();
  // Turns of an older session carry the score only: the words are loaded when the turn opens.
  const [loaded, setLoaded] = useState<{ words: WordScore[]; focus: FocusItem[] } | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [picked, setPicked] = useState<number | null | undefined>(undefined);
  const mine = useAttemptAudio();

  const needsLoad = turn.words === null && turn.attemptId !== null;
  useEffect(() => {
    if (!needsLoad || turn.attemptId === null) return;
    let cancelled = false;
    api
      .attemptDetail(turn.attemptId)
      .then((d) => !cancelled && setLoaded({ words: d.words, focus: d.focus }))
      .catch(() => !cancelled && setLoadFailed(true));
    return () => {
      cancelled = true;
    };
  }, [api, needsLoad, turn.attemptId]);

  const words = turn.words ?? loaded?.words ?? null;
  const focus = turn.words ? turn.focus : (loaded?.focus ?? []);
  const selected = picked !== undefined ? picked : words ? (focus[0]?.word_idx ?? worstWord(words)) : null;
  const word = words?.find((w) => w.idx === selected) ?? null;

  const playMine = () => {
    if (turn.attemptId === null) return;
    audio.stop();
    void mine.play(turn.attemptId);
  };

  const analysis = turn.analysis;
  const natural = analysis?.natural_version.trim() ?? "";

  return (
    <div className="space-y-7">
      <section className="space-y-3">
        <h3 className="font-display text-lg font-semibold">Cosa hai detto</h3>
        <p lang="en" className="rounded-control bg-sunken px-3.5 py-3 text-[1.0625rem] leading-relaxed">
          {turn.text}
        </p>
        {turn.attemptId !== null && (
          <Button
            size="sm"
            icon={mine.playing === null ? <VoiceIcon size={16} /> : <StopIcon size={16} />}
            onClick={mine.playing === null ? playMine : mine.stop}
          >
            {mine.playing === null ? "Riascoltati" : "Ferma"}
          </Button>
        )}
        {mine.failed && (
          <Notice tone="warn">La registrazione di questo turno non è più disponibile.</Notice>
        )}
      </section>

      <section className="space-y-3">
        <h3 className="font-display text-lg font-semibold">Pronuncia</h3>
        {turn.attemptId === null ? (
          <p className="text-[0.9375rem] text-ink-2">
            {turn.pending
              ? "Sto valutando la pronuncia…"
              : "Hai scritto questo turno: la pronuncia si valuta solo quando parli."}
          </p>
        ) : (
          <>
            {turn.score !== null && turn.color !== null && (
              <div className="flex items-center gap-4">
                <ScoreRing score={turn.score} color={turn.color} size={84} showState={false} label="Pronuncia del turno" />
                <p className="text-[0.9375rem] text-ink-2">
                  Valutata dal motore locale, parola per parola. Scegli una parola per vedere i suoni.
                </p>
              </div>
            )}
            {words ? (
              <>
                <WordTokens
                  words={words}
                  selected={selected}
                  onSelect={setPicked}
                  label="Parole del turno"
                  size="md"
                />
                {word && (
                  <div className="space-y-4 rounded-card border border-line p-4">
                    <PhonemeChips phonemes={word.phonemes} />
                    <WordCoach word={word} accent={accent} focus={focus} audio={audio} modelsReady={modelsReady} />
                  </div>
                )}
              </>
            ) : loadFailed ? (
              <Notice tone="warn">Non riesco a caricare il dettaglio delle parole.</Notice>
            ) : (
              <Spinner label="Carico le parole…" />
            )}
          </>
        )}
        {analysis && analysis.pronunciation_focus.length > 0 && (
          <div className="space-y-2">
            <h4 className="font-semibold">Il consiglio di Claude</h4>
            <ul className="space-y-2">
              {analysis.pronunciation_focus.map((issue) => (
                <li key={`${issue.word}-${issue.expected_ipa}`} className="rounded-control bg-sunken p-3.5">
                  <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span lang="en" className="font-display text-base font-semibold">
                      {issue.word}
                    </span>
                    <span className="font-ipa text-sm text-ink-2">
                      atteso /{issue.expected_ipa}/,{" "}
                      {issue.detected_ipa ? `rilevato /${issue.detected_ipa}/` : "non pronunciato"}
                    </span>
                  </p>
                  <p className="mt-1 text-[0.9375rem] leading-relaxed">{issue.tip_it}</p>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h3 className="font-display text-lg font-semibold">Grammatica e naturalezza</h3>
        {analysis ? (
          <>
            {analysis.issues.length === 0 ? (
              <Notice tone="success">Nessuna correzione: la frase funziona così com'è.</Notice>
            ) : (
              <ul className="space-y-2.5">
                {analysis.issues.map((issue, i) => (
                  <li key={i} className="rounded-control border border-line p-3.5">
                    <p className="text-xs font-semibold tracking-wide text-ink-2 uppercase">
                      {grammarCategoryLabel(issue.category)}
                    </p>
                    <p lang="en" className="mt-1.5 text-[1.0625rem] leading-snug">
                      <del className="text-off-ink decoration-2">{issue.span}</del>
                      <span aria-hidden="true" className="mx-2 text-ink-3">
                        →
                      </span>
                      <span lang="it" className="sr-only">
                        , meglio:{" "}
                      </span>
                      <ins className="font-semibold text-good-ink no-underline">{issue.correction}</ins>
                    </p>
                    <p className="mt-1.5 text-[0.9375rem] leading-relaxed text-ink-2">{issue.explanation_it}</p>
                  </li>
                ))}
              </ul>
            )}
            {natural !== "" && natural !== turn.text.trim() && (
              <div>
                <h4 className="font-semibold">Detto in modo più naturale</h4>
                <p lang="en" className="mt-1.5 rounded-control bg-good-soft px-3.5 py-3 text-[1.0625rem] leading-relaxed text-good-ink">
                  {natural}
                </p>
              </div>
            )}
          </>
        ) : turn.analysisNote ? (
          <Notice>{turn.analysisNote}</Notice>
        ) : turn.pending ? (
          <Spinner label="Claude sta preparando le correzioni…" />
        ) : (
          <p className="text-[0.9375rem] text-ink-2">Nessuna correzione disponibile per questo turno.</p>
        )}
      </section>

      {turn.fluency && (
        <section className="space-y-3">
          <h3 className="font-display text-lg font-semibold">Ritmo</h3>
          <FluencyFigures metrics={turn.fluency} />
        </section>
      )}
    </div>
  );
}
