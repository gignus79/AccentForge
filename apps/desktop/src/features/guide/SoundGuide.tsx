import type { Accent } from "@accentforge/contracts";
import { useState } from "react";
import { Button, Disclosure, Field, Input, Notice, Skeleton } from "../../components/ui";
import { useGuide } from "../../lib/guide";
import type { ModelAudio } from "../drill/useModelAudio";
import { PlayWord } from "./PlayWord";
import { SoundCard } from "./SoundCard";

interface Props {
  accent: Accent;
  audio: ModelAudio;
  modelsReady: boolean;
  /** Opens the curated sentences of a sound; omitted where there is no drill to go to. */
  onPractise?: (groupId: string) => void;
  /** Card opened when the guide appears (e.g. the sound the user came from). */
  openTipId?: string | null;
}

function normalize(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

/**
 * The whole articulation guide: every English sound that is hard for Italian speakers, with how
 * to make it and words to hear. It comes from the engine and needs neither Claude nor the network.
 */
export function SoundGuide({ accent, audio, modelsReady, onPractise, openTipId = null }: Props) {
  const guide = useGuide();
  const [query, setQuery] = useState("");

  if (!guide) {
    return (
      <div role="status" className="space-y-3">
        <span className="sr-only">Carico la guida…</span>
        <Skeleton className="h-11 w-full" />
        <Skeleton className="h-11 w-full" />
        <Skeleton className="h-11 w-full" />
      </div>
    );
  }

  const q = normalize(query.trim());
  const tips = guide.tips.filter(
    (t) =>
      q === "" ||
      normalize(t.title_it).includes(q) ||
      normalize(t.keyword).includes(q) ||
      t.expected.some((p) => p.includes(query.trim())) ||
      (t.practice_words ?? []).some((w) => normalize(w).includes(q)),
  );

  return (
    <div className="space-y-4">
      <Field label="Cerca un suono" hint="Per nome, per simbolo o per parola: TH, ship, /æ/…">
        <Input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          autoComplete="off"
          spellCheck={false}
        />
      </Field>
      <p role="status" className="text-sm text-ink-2">
        {tips.length === 1 ? "1 suono" : `${tips.length} suoni`}
      </p>
      {tips.length === 0 ? (
        <Notice>Nessun suono corrisponde alla ricerca.</Notice>
      ) : (
        <ul className="space-y-2">
          {tips.map((tip) => (
            <li key={tip.id}>
              <Disclosure summary={tip.title_it} defaultOpen={tip.id === openTipId}>
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm text-ink-2">Parola chiave:</span>
                    <PlayWord word={tip.keyword} audio={audio} disabled={!modelsReady} />
                  </div>
                  <SoundCard tip={tip} accent={accent} audio={audio} modelsReady={modelsReady} />
                  {onPractise && tip.group_id && (
                    <Button variant="soft" onClick={() => tip.group_id && onPractise(tip.group_id)}>
                      Allena questo suono con le frasi
                    </Button>
                  )}
                </div>
              </Disclosure>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
