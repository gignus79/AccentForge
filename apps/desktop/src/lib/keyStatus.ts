// Whether an Anthropic API key is saved. The shell asks the engine once; the settings screen
// updates it when the user saves or removes the key, so the reminder on the other screens and
// the home's status follow without asking again.
import { useSyncExternalStore } from "react";

let hasKey: boolean | null = null; // null: not known yet
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setHasApiKey(next: boolean): void {
  if (hasKey === next) return;
  hasKey = next;
  listeners.forEach((l) => l());
}

export function getHasApiKey(): boolean | null {
  return hasKey;
}

/** `null` until the engine has answered. */
export function useHasApiKey(): boolean | null {
  return useSyncExternalStore(subscribe, getHasApiKey);
}
