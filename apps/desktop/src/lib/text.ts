// User-facing strings (Italian) and small presentation helpers.
import type {
  AudioError,
  ComponentStatus,
  FluencyMetrics,
  GrammarIssue,
} from "@accentforge/contracts";

/** What was recorded: the wording of some messages depends on it. */
export type AttemptKind = "sentence" | "word";

const AUDIO_ERROR_MESSAGES: Record<AudioError["code"], Record<AttemptKind, string>> = {
  audio_unreadable: {
    sentence: "Non riesco a leggere la registrazione. Riprova.",
    word: "Non riesco a leggere la registrazione. Riprova.",
  },
  audio_too_short: {
    sentence: "Registrazione troppo corta: leggi tutta la frase.",
    word: "Registrazione troppo corta: pronuncia la parola con calma.",
  },
  audio_too_long: {
    sentence: "Registrazione troppo lunga: massimo 15 secondi.",
    word: "Registrazione troppo lunga: basta la parola.",
  },
  audio_too_quiet: {
    sentence: "Non ti ho sentito: avvicinati al microfono e riprova.",
    word: "Non ti ho sentito: avvicinati al microfono e riprova.",
  },
};

export function audioErrorMessage(code: AudioError["code"], kind: AttemptKind = "sentence"): string {
  return AUDIO_ERROR_MESSAGES[code][kind];
}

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

/** The same delta in words, for screen readers and captions. */
export function scoreDeltaSentence(delta: string | null): string | null {
  if (delta === null) return null;
  if (delta === "=") return "come il tentativo precedente";
  const points = delta.slice(1);
  const unit = points === "1" ? "punto" : "punti";
  return delta.startsWith("+")
    ? `${points} ${unit} in più del tentativo precedente`
    : `${points} ${unit} in meno del tentativo precedente`;
}

export function formatUsd(x: number): string {
  return `$${x.toFixed(x < 1 ? 3 : 2)}`;
}

/** Whether every component the drill needs is ready (ASR is not needed in Phase 1). */
export function drillReady(components: readonly ComponentStatus[]): boolean {
  const needed = new Set(["scorer", "tts"]);
  return components.filter((c) => needed.has(c.name)).every((c) => c.status === "ready");
}

const PACE_LABEL: Record<FluencyMetrics["pace"], string> = {
  slow: "lento",
  ok: "naturale",
  fast: "veloce",
};

export function paceLabel(pace: FluencyMetrics["pace"]): string {
  return PACE_LABEL[pace];
}

/** Whether a component of the engine (scorer, tts, asr) is loaded. */
export function componentReady(
  components: readonly ComponentStatus[] | null,
  name: ComponentStatus["name"],
): boolean {
  return components?.some((c) => c.name === name && c.status === "ready") ?? false;
}

const DAY = new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "short" });
const DAY_TIME = new Intl.DateTimeFormat("it-IT", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

/** "12 dic" for an ISO day ("2026-12-12") or timestamp. */
export function formatDay(iso: string): string {
  // A bare day is a calendar date, not midnight UTC: build it in local time.
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  const date = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : DAY.format(date);
}

/** "12 dic, 18:04" for an ISO timestamp, in local time. */
export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : DAY_TIME.format(date);
}

/** "1 tentativo" / "3 tentativi". */
export function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

const GRAMMAR_CATEGORY: Record<GrammarIssue["category"], string> = {
  tense: "Tempo verbale",
  preposition: "Preposizione",
  article: "Articolo",
  word_order: "Ordine delle parole",
  false_friend: "Falso amico",
  calque: "Calco dall'italiano",
  vocabulary: "Lessico",
  other: "Altro",
};

export function grammarCategoryLabel(category: GrammarIssue["category"]): string {
  return GRAMMAR_CATEGORY[category];
}

const MB = 1_000_000;
const GB = 1_000 * MB;

/** "850 MB" / "1,2 GB": sizes of the model downloads. */
export function formatBytes(bytes: number): string {
  if (bytes >= GB) return `${(bytes / GB).toFixed(1).replace(".", ",")} GB`;
  return `${Math.max(0, Math.round(bytes / MB))} MB`;
}

/** How a sound's score moved over the period: "in crescita di 6 punti"; null when unknown. */
export function changeText(change: number | null): string | null {
  if (change === null) return null;
  const points = Math.round(change);
  if (points === 0) return "stabile nel periodo";
  const amount = `${Math.abs(points)} ${Math.abs(points) === 1 ? "punto" : "punti"}`;
  return points > 0 ? `in crescita di ${amount}` : `in calo di ${amount}`;
}
