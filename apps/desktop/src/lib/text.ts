// User-facing strings (Italian) and small presentation helpers.
import type { AudioError, ComponentStatus, WordScore } from "@accentforge/contracts";

export type Color = WordScore["color"];

export const COLOR_CLASSES: Record<Color, string> = {
  green: "bg-emerald-100 text-emerald-900 ring-emerald-300",
  yellow: "bg-amber-100 text-amber-900 ring-amber-300",
  red: "bg-rose-100 text-rose-900 ring-rose-300",
};

export const COLOR_LABEL: Record<Color, string> = {
  green: "bene",
  yellow: "quasi",
  red: "da rivedere",
};

export const AUDIO_ERROR_MESSAGES: Record<AudioError["code"], string> = {
  audio_unreadable: "Non riesco a leggere la registrazione. Riprova.",
  audio_too_short: "Registrazione troppo corta: leggi tutta la frase.",
  audio_too_long: "Registrazione troppo lunga: massimo 15 secondi.",
  audio_too_quiet: "Non ti ho sentito: avvicinati al microfono e riprova.",
};

const COMPONENT_NAMES: Record<string, string> = {
  scorer: "valutazione pronuncia",
  tts: "voce modello",
  asr: "trascrizione",
};

export function componentLabel(c: ComponentStatus): string {
  return COMPONENT_NAMES[c.name] ?? c.name;
}

const ERROR_TYPE_LABEL: Record<string, string> = {
  none: "ok",
  substitution: "sostituito",
  deletion: "mancante",
  insertion: "in più",
};

export function errorTypeLabel(t: string): string {
  return ERROR_TYPE_LABEL[t] ?? t;
}

/** "+7" / "−3" / "=" against the previous attempt at the same sentence. */
export function scoreDelta(current: number, previous: number | null | undefined): string | null {
  if (previous === null || previous === undefined) return null;
  const d = Math.round(current) - Math.round(previous);
  if (d === 0) return "=";
  return d > 0 ? `+${d}` : `−${Math.abs(d)}`;
}

export function formatUsd(x: number): string {
  return `$${x.toFixed(x < 1 ? 3 : 2)}`;
}

/** Whether every component the drill needs is ready (ASR is not needed in Phase 1). */
export function drillReady(components: readonly ComponentStatus[]): boolean {
  const needed = new Set(["scorer", "tts"]);
  return components.filter((c) => needed.has(c.name)).every((c) => c.status === "ready");
}
