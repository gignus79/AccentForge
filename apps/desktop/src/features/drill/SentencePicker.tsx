import type { Accent } from "@accentforge/contracts";
import { type FormEvent, useRef, useState } from "react";
import { PlusIcon, TrashIcon } from "../../components/icons";
import { useStatus } from "../../components/status";
import { Button, Chip, Field, IconButton, Notice, Select, Tag, Textarea } from "../../components/ui";
import { useApi } from "../../lib/apiContext";
import { TAB_STOP } from "../../lib/a11y";
import { practiceFromRecovery, setPracticeSet } from "../../lib/practice";
import {
  GENERATED_GROUP,
  PRACTICE_GROUP,
  type Selection,
  type SentenceBook,
  USER_GROUP,
  groupItems,
  groupLabel,
} from "../../lib/sentences";

interface Props {
  sentences: SentenceBook;
  accent: Accent;
  /** The sentence on stage: the picker opens on its group. */
  selected: Selection | null;
  onSelect: (selection: Selection) => void;
  /** Reloads the sentences; resolves once the new list has arrived. */
  onSentencesChanged: () => Promise<void>;
}

const LEVELS = ["A2", "B1", "B2", "C1"] as const;
type Level = (typeof LEVELS)[number];

/**
 * Curated groups (one per critical sound), the user's own pasted sentences, the ones Claude
 * wrote, and the targeted session (PRD §5.2, §5.4).
 * Mount it when the drawer opens, so each visit starts from the current sentence's group.
 */
export function SentencePicker({ sentences, accent, selected, onSelect, onSentencesChanged }: Props) {
  const api = useApi();
  const { announce } = useStatus();
  const [groupId, setGroupId] = useState<string>(
    selected?.groupId ?? sentences.groups[0]?.id ?? USER_GROUP,
  );
  const [draft, setDraft] = useState("");
  const [level, setLevel] = useState<Level>("B1");
  const [busy, setBusy] = useState<"add" | "generate" | "recovery" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const list = useRef<HTMLUListElement>(null);

  const group = sentences.groups.find((g) => g.id === groupId);
  const items = groupItems(sentences, groupId);
  const generatedCount = sentences.generated_sentences.length;

  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (!draft.trim() || busy) return;
    setBusy("add");
    setError(null);
    try {
      const created = await api.addSentences(draft);
      setDraft("");
      await onSentencesChanged();
      const first = created[0];
      if (first) onSelect({ text: first.text, groupId: USER_GROUP });
      else setGroupId(USER_GROUP);
    } catch {
      setError("Non riesco a usare questo testo: servono parole in inglese, e non troppo lungo.");
    } finally {
      setBusy(null);
    }
  };

  const remove = async (id: number) => {
    setError(null);
    try {
      await api.deleteSentence(id);
      await onSentencesChanged();
      list.current?.focus(); // the row that had focus is gone
    } catch {
      setError("Non sono riuscito a eliminare la frase. Riprova.");
    }
  };

  /** New sentences for the sounds of the open group, written by Claude and checked by the engine. */
  const generate = async () => {
    if (!group || busy) return;
    setBusy("generate");
    setError(null);
    setNote(null);
    try {
      const res = await api.generate({ target_phonemes: group.target_phonemes, level, accent });
      if (res.status !== "ok") {
        setNote(res.unavailable?.message ?? "Claude non è disponibile in questo momento.");
        return;
      }
      await onSentencesChanged();
      const first = res.sentences[0];
      if (first) {
        announce(`${res.sentences.length} frasi nuove.`, { tone: "success", visible: true });
        onSelect({ text: first.text, groupId: GENERATED_GROUP });
      } else {
        setNote("Claude non ha prodotto frasi adatte a questo suono. Riprova.");
      }
    } catch {
      setError("Non sono riuscito a chiedere frasi nuove. Riprova.");
    } finally {
      setBusy(null);
    }
  };

  /** A short session on the user's weakest sounds, built by the engine from their history. */
  const recovery = async () => {
    if (busy) return;
    setBusy("recovery");
    setError(null);
    setNote(null);
    try {
      const session = await api.recovery();
      const set = practiceFromRecovery(session);
      const first = set?.sentences[0];
      if (!set || !first) {
        setNote("Non ho trovato frasi per una sessione di recupero.");
        return;
      }
      setPracticeSet(set);
      onSelect({ text: first.text, groupId: PRACTICE_GROUP });
    } catch {
      setError("Non sono riuscito a preparare la sessione di recupero. Riprova.");
    } finally {
      setBusy(null);
    }
  };

  const description =
    group?.label_it ??
    (groupId === USER_GROUP
      ? "Le frasi che hai incollato tu."
      : groupId === GENERATED_GROUP
        ? "Frasi scritte da Claude per i suoni che hai scelto, controllate dal motore locale."
        : (sentences.practice?.description ?? ""));

  return (
    <div className="space-y-5">
      <div className="rounded-control bg-brand-soft p-3.5">
        <p className="text-[0.9375rem]">
          <span className="font-semibold text-brand-ink">Sessione di recupero. </span>
          Poche frasi scelte sui suoni che ti riescono peggio.
        </p>
        <Button
          variant="primary"
          size="sm"
          className="mt-2.5"
          disabled={busy !== null}
          onClick={() => void recovery()}
        >
          {busy === "recovery" ? "Preparo la sessione…" : "Allena i miei punti deboli"}
        </Button>
      </div>

      <div className="space-y-2">
        <div role="group" aria-label="Gruppo di frasi" className="flex flex-wrap gap-2">
          {sentences.practice && (
            <Chip active={groupId === PRACTICE_GROUP} onClick={() => setGroupId(PRACTICE_GROUP)}>
              {sentences.practice.title}
            </Chip>
          )}
          {sentences.groups.map((g) => (
            <Chip key={g.id} active={g.id === groupId} onClick={() => setGroupId(g.id)} title={g.label_it}>
              <span className="font-ipa">{g.target_phonemes.map((p) => `/${p}/`).join(" ")}</span>
              <span className="sr-only">, {g.label_it}</span>
            </Chip>
          ))}
          <Chip active={groupId === USER_GROUP} onClick={() => setGroupId(USER_GROUP)}>
            Le mie frasi ({sentences.user_sentences.length})
          </Chip>
          {generatedCount > 0 && (
            <Chip active={groupId === GENERATED_GROUP} onClick={() => setGroupId(GENERATED_GROUP)}>
              Scritte da Claude ({generatedCount})
            </Chip>
          )}
        </div>
        <p className="text-sm text-ink-2">{description}</p>
      </div>

      <ul
        ref={list}
        tabIndex={-1}
        aria-label={`Frasi: ${groupLabel(sentences, groupId)}`}
        className="space-y-1 outline-none"
      >
        {items.map((it) => {
          const current = selected?.text === it.text && selected.groupId === groupId;
          return (
            <li key={it.key} className="flex items-center gap-1">
              <button
                type="button"
                tabIndex={TAB_STOP}
                aria-current={current ? "true" : undefined}
                onClick={() => onSelect({ text: it.text, groupId })}
                className={`flex min-h-11 min-w-0 flex-1 items-center justify-between gap-3 rounded-control px-3 py-2 text-left text-[0.9375rem] transition-colors ${
                  current ? "bg-brand-soft font-medium text-brand-ink" : "hover:bg-sunken"
                }`}
              >
                <span lang="en">{it.text}</span>
                {it.level && <Tag className="shrink-0">{it.level}</Tag>}
              </button>
              {it.id !== null && (
                <IconButton
                  label={`Elimina la frase: ${it.text}`}
                  icon={<TrashIcon size={18} />}
                  onClick={() => it.id !== null && void remove(it.id)}
                />
              )}
            </li>
          );
        })}
        {items.length === 0 && (
          <li className="rounded-control border border-dashed border-line-strong px-4 py-6 text-center text-sm text-ink-2">
            {groupId === USER_GROUP
              ? "Non hai ancora frasi tue: incolla un testo qui sotto."
              : "Nessuna frase in questo gruppo."}
          </li>
        )}
      </ul>

      {group && (
        <div className="space-y-3 border-t border-line pt-5">
          <p className="text-[0.9375rem]">
            <span className="font-semibold">Vuoi frasi nuove su questo suono? </span>
            <span className="text-ink-2">
              Le scrive Claude; il motore locale controlla che contengano davvero il suono.
            </span>
          </p>
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Livello" className="w-28">
              <Select value={level} onChange={(e) => setLevel(e.target.value as Level)}>
                {LEVELS.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </Select>
            </Field>
            <Button disabled={busy !== null} onClick={() => void generate()}>
              {busy === "generate" ? "Claude sta scrivendo…" : "Chiedi frasi nuove a Claude"}
            </Button>
          </div>
        </div>
      )}

      {note && <Notice>{note}</Notice>}

      <form onSubmit={(e) => void add(e)} className="space-y-3 border-t border-line pt-5">
        <Field
          label="Aggiungi un testo tuo"
          hint="In inglese, anche un paragrafo intero: lo divido io in frasi brevi da leggere una dopo l'altra."
        >
          <Textarea
            lang="en"
            rows={3}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="I'd like to book a table for two, please."
          />
        </Field>
        <Button
          type="submit"
          variant="primary"
          icon={<PlusIcon size={18} />}
          disabled={!draft.trim() || busy !== null}
        >
          Aggiungi
        </Button>
        {error && <Notice tone="error">{error}</Notice>}
      </form>
    </div>
  );
}
