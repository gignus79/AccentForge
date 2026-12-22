// Light / dark theme: follows the system unless the user picks one (stored in localStorage).
// The resolved theme is written to <html data-theme="…">, which switches the tokens in index.css.
import { useSyncExternalStore } from "react";
import { UI } from "../config";

export type ThemeMode = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

const MODES: readonly ThemeMode[] = ["system", "light", "dark"];
const DARK_QUERY = "(prefers-color-scheme: dark)";

export function parseThemeMode(raw: string | null): ThemeMode {
  return MODES.find((m) => m === raw) ?? "system";
}

export function resolveTheme(mode: ThemeMode, systemPrefersDark: boolean): ResolvedTheme {
  if (mode === "system") return systemPrefersDark ? "dark" : "light";
  return mode;
}

function storedMode(): ThemeMode {
  try {
    return parseThemeMode(window.localStorage.getItem(UI.themeStorageKey));
  } catch {
    return "system"; // storage unavailable: keep following the system
  }
}

const listeners = new Set<() => void>();
let mode: ThemeMode = "system";

function apply(): void {
  const resolved = resolveTheme(mode, window.matchMedia(DARK_QUERY).matches);
  document.documentElement.dataset.theme = resolved;
}

/** Call once before the first render. */
export function initTheme(): void {
  mode = storedMode();
  apply();
  window.matchMedia(DARK_QUERY).addEventListener("change", () => {
    apply();
    listeners.forEach((l) => l());
  });
}

export function setThemeMode(next: ThemeMode): void {
  mode = next;
  try {
    if (next === "system") window.localStorage.removeItem(UI.themeStorageKey);
    else window.localStorage.setItem(UI.themeStorageKey, next);
  } catch {
    // storage unavailable: the choice lasts for this session only
  }
  apply();
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useThemeMode(): ThemeMode {
  return useSyncExternalStore(subscribe, () => mode);
}

export function useResolvedTheme(): ResolvedTheme {
  return useSyncExternalStore(subscribe, () =>
    resolveTheme(mode, window.matchMedia(DARK_QUERY).matches),
  );
}
