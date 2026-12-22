// The targeted practice set (a recovery session, or one sentence picked from the history) is
// created on one screen and practised on the drill screen. Screens unmount on navigation, so it
// lives here, in memory: it is gone when the app restarts, like the practice session itself.
import type { RecoverySession } from "@accentforge/contracts";
import { useSyncExternalStore } from "react";
import type { PracticeSet } from "./sentences";

let current: PracticeSet | null = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setPracticeSet(next: PracticeSet | null): void {
  current = next;
  listeners.forEach((l) => l());
}

export function getPracticeSet(): PracticeSet | null {
  return current;
}

export function usePracticeSet(): PracticeSet | null {
  return useSyncExternalStore(subscribe, getPracticeSet);
}

/** The sentences of a recovery session as a practice set; null when the engine found none. */
export function practiceFromRecovery(session: RecoverySession): PracticeSet | null {
  if (session.sentences.length === 0) return null;
  return {
    title: "Sessione di recupero",
    description: session.targets.map((t) => t.title_it).join(" · "),
    sentences: session.sentences.map((s) => ({ text: s.text, level: s.level })),
  };
}

/** One sentence to try again (e.g. from the history). */
export function practiceFromText(text: string): PracticeSet {
  return { title: "Dalla cronologia", description: "Una frase che hai già provato.", sentences: [{ text, level: null }] };
}
