// Navigation over the drill sentences: curated groups, the user's own ("user") group, the
// sentences Claude wrote for target sounds ("generated") and, at most, one targeted set that
// lives only in the UI ("practice": a recovery session, or a sentence picked from the history).
import type { SentencesResponse } from "@accentforge/contracts";

export const USER_GROUP = "user";
export const GENERATED_GROUP = "generated";
export const PRACTICE_GROUP = "practice";

/** Sentences to practise now that are not a stored group (see src/lib/practice.ts). */
export interface PracticeSet {
  /** Name of the set, shown where a group label goes: "Sessione di recupero". */
  title: string;
  /** What the set is about, in a few words: the sounds it targets. */
  description: string;
  sentences: readonly { text: string; level: string | null }[];
}

/** The engine's sentences plus the optional practice set. */
export type SentenceBook = SentencesResponse & { practice?: PracticeSet | null };

export interface SentenceItem {
  key: string;
  text: string;
  /** Set for the user's sentences only: they can be deleted. */
  id: number | null;
  level: string | null;
}

export function groupItems(sentences: SentenceBook, groupId: string): SentenceItem[] {
  if (groupId === USER_GROUP) {
    return sentences.user_sentences.map((u) => ({ key: `u${u.id}`, text: u.text, id: u.id, level: null }));
  }
  if (groupId === GENERATED_GROUP) {
    return sentences.generated_sentences.map((g) => ({
      key: `g${g.id}`,
      text: g.text,
      id: g.id,
      level: g.level,
    }));
  }
  if (groupId === PRACTICE_GROUP) {
    const seen = new Set<string>();
    return (sentences.practice?.sentences ?? [])
      .filter((s) => !seen.has(s.text) && seen.add(s.text))
      .map((s) => ({ key: `p${s.text}`, text: s.text, id: null, level: s.level }));
  }
  const group = sentences.groups.find((g) => g.id === groupId);
  return (group?.sentences ?? []).map((s) => ({ key: s.text, text: s.text, id: null, level: s.level }));
}

export function firstGroupId(sentences: SentenceBook): string {
  return sentences.groups[0]?.id ?? USER_GROUP;
}

/** The group a sentence belongs to (curated groups first), or null if it is in none. */
export function groupOf(sentences: SentenceBook, text: string): string | null {
  const curated = sentences.groups.find((g) => g.sentences.some((s) => s.text === text));
  if (curated) return curated.id;
  if (sentences.user_sentences.some((u) => u.text === text)) return USER_GROUP;
  return sentences.generated_sentences.some((g) => g.text === text) ? GENERATED_GROUP : null;
}

/** Italian name of a group, for labels. */
export function groupLabel(sentences: SentenceBook, groupId: string): string {
  if (groupId === USER_GROUP) return "Le mie frasi";
  if (groupId === GENERATED_GROUP) return "Frasi scritte da Claude";
  if (groupId === PRACTICE_GROUP) return sentences.practice?.title ?? "Sessione mirata";
  return sentences.groups.find((g) => g.id === groupId)?.label_it ?? "";
}

/**
 * The sentence `step` places after `current` in its group, wrapping around. With a sentence
 * that is not in the group, the first one. Null when the group is empty.
 */
export function neighbour(
  sentences: SentenceBook,
  groupId: string,
  current: string,
  step: 1 | -1,
): string | null {
  const items = groupItems(sentences, groupId);
  if (items.length === 0) return null;
  const at = items.findIndex((it) => it.text === current);
  if (at < 0) return items[0]?.text ?? null;
  return items[(at + step + items.length) % items.length]?.text ?? null;
}

/** A sentence together with the group it is practised in. */
export interface Selection {
  text: string;
  groupId: string;
}

/**
 * The sentence on stage: the user's pick while it still exists, otherwise the first sentence of
 * the same group, otherwise the first one anywhere. Null when there is no sentence at all.
 */
export function resolveSelection(
  sentences: SentenceBook,
  picked: Selection | null,
): Selection | null {
  if (picked && groupItems(sentences, picked.groupId).some((it) => it.text === picked.text)) {
    return picked;
  }
  const order = [
    ...(picked ? [picked.groupId] : []),
    ...sentences.groups.map((g) => g.id),
    USER_GROUP,
    GENERATED_GROUP,
  ];
  for (const groupId of order) {
    const first = groupItems(sentences, groupId)[0];
    if (first) return { text: first.text, groupId };
  }
  return null;
}

/** 1-based position of the selection in its group ("3 di 10"), or null if it is not there. */
export function positionOf(
  sentences: SentenceBook,
  selection: Selection,
): { index: number; total: number } | null {
  const items = groupItems(sentences, selection.groupId);
  const at = items.findIndex((it) => it.text === selection.text);
  return at < 0 ? null : { index: at + 1, total: items.length };
}

/**
 * A random sentence of the group other than `current` (the same one only if it is alone).
 * `random` is a number in [0, 1); tests pass a fixed one.
 */
export function randomOther(
  sentences: SentenceBook,
  groupId: string,
  current: string,
  random: number = Math.random(),
): string | null {
  const items = groupItems(sentences, groupId);
  const others = items.filter((it) => it.text !== current);
  const pool = others.length > 0 ? others : items;
  return pool[Math.min(pool.length - 1, Math.floor(random * pool.length))]?.text ?? null;
}
