import type { SentencesResponse } from "@accentforge/contracts";
import { useState } from "react";
import { Button } from "../../components/ui";
import { useApi } from "../../lib/apiContext";

const USER_GROUP = "user";

interface Item {
  key: string;
  text: string;
  id: number | null; // user sentences can be deleted
  level: string | null;
}

interface Props {
  sentences: SentencesResponse;
  selected: string;
  onSelect: (text: string) => void;
  onSentencesChanged: () => void;
}

/** Curated groups (one per critical sound) plus the user's own pasted sentences (PRD §5.2). */
export function SentencePicker({ sentences, selected, onSelect, onSentencesChanged }: Props) {
  const api = useApi();
  const [groupId, setGroupId] = useState<string>(sentences.groups[0]?.id ?? USER_GROUP);
  const [draft, setDraft] = useState("");
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const group = sentences.groups.find((g) => g.id === groupId);
  const items: Item[] =
    groupId === USER_GROUP
      ? sentences.user_sentences.map((u) => ({ key: `u${u.id}`, text: u.text, id: u.id, level: null }))
      : (group?.sentences ?? []).map((s) => ({ key: s.text, text: s.text, id: null, level: s.level }));

  const random = () => {
    const pick = pickRandom(items);
    if (pick) onSelect(pick.text);
  };

  const add = async () => {
    setAdding(true);
    setError(null);
    try {
      const created = await api.addSentences(draft);
      setDraft("");
      setGroupId(USER_GROUP);
      onSentencesChanged();
      if (created[0]) onSelect(created[0].text);
    } catch {
      setError("Testo non valido: servono parole in inglese (massimo 2000 caratteri).");
    } finally {
      setAdding(false);
    }
  };

  const remove = async (id: number) => {
    await api.deleteSentence(id);
    onSentencesChanged();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {sentences.groups.map((g) => (
          <Chip key={g.id} active={g.id === groupId} onClick={() => setGroupId(g.id)} title={g.label_it}>
            {g.target_phonemes.map((p) => `/${p}/`).join(" ")}
          </Chip>
        ))}
        <Chip active={groupId === USER_GROUP} onClick={() => setGroupId(USER_GROUP)}>
          Le mie frasi ({sentences.user_sentences.length})
        </Chip>
      </div>
      {group && <p className="text-sm text-stone-600">{group.label_it}</p>}

      <ul className="max-h-56 space-y-1 overflow-y-auto pr-1">
        {items.map((it) => (
          <li key={it.key} className="group flex items-center gap-2">
            <button
              type="button"
              onClick={() => onSelect(it.text)}
              className={`flex-1 rounded-lg px-3 py-1.5 text-left text-[15px] transition ${
                it.text === selected ? "bg-stone-900 text-white" : "hover:bg-stone-100"
              }`}
            >
              {it.text}
              {it.level && <span className="ml-2 text-xs opacity-50">{it.level}</span>}
            </button>
            {it.id !== null && (
              <Button variant="ghost" className="opacity-0 group-hover:opacity-100" onClick={() => it.id !== null && void remove(it.id)}>
                Elimina
              </Button>
            )}
          </li>
        ))}
        {items.length === 0 && (
          <li className="px-3 py-2 text-sm text-stone-500">Nessuna frase: incollane una qui sotto.</li>
        )}
      </ul>

      <div className="flex gap-2">
        <Button onClick={random} disabled={items.length === 0}>
          Frase casuale
        </Button>
      </div>

      <div className="space-y-2 border-t border-stone-100 pt-4">
        <label className="text-sm font-medium text-stone-700" htmlFor="paste">
          Incolla un testo inglese (viene diviso in frasi da massimo 15 parole)
        </label>
        <textarea
          id="paste"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          rows={2}
          className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-[15px] focus:border-stone-500 focus:outline-none"
          placeholder="I'd like to book a table for two, please."
        />
        <div className="flex items-center gap-3">
          <Button variant="primary" onClick={() => void add()} disabled={!draft.trim() || adding}>
            Aggiungi
          </Button>
          {error && <span className="text-sm text-rose-700">{error}</span>}
        </div>
      </div>
    </div>
  );
}

function pickRandom<T>(items: readonly T[]): T | undefined {
  return items[Math.floor(Math.random() * items.length)];
}

function Chip({
  active,
  children,
  ...props
}: { active: boolean; children: React.ReactNode; onClick: () => void; title?: string }) {
  return (
    <button
      type="button"
      className={`rounded-full px-3 py-1 text-sm ring-1 transition ${
        active ? "bg-stone-900 text-white ring-stone-900" : "bg-white text-stone-700 ring-stone-300 hover:bg-stone-100"
      }`}
      {...props}
    >
      {children}
    </button>
  );
}
