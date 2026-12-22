// State of a conversation as the screen shows it: the turns stored by the engine plus what
// arrives on the WebSocket while a turn is running. Pure functions, no browser APIs.
import type {
  ConversationDetail,
  ConversationEvent,
  ConversationTurnAnalysis,
  FluencyMetrics,
  FocusItem,
  WordScore,
} from "@accentforge/contracts";

export interface UserTurn {
  kind: "user";
  /** Stable key for rendering. */
  key: string;
  turnId: number;
  text: string;
  /** Spoken turns have an attempt (pronunciation, recording); typed ones do not. */
  attemptId: number | null;
  score: number | null;
  color: WordScore["color"] | null;
  /** Scored words: present for turns of this session, loaded on demand for older ones. */
  words: WordScore[] | null;
  focus: FocusItem[];
  fluency: FluencyMetrics | null;
  analysis: ConversationTurnAnalysis | null;
  /** Why there are no corrections for this turn, when Claude could not give them. */
  analysisNote: string | null;
  /** Pronunciation or corrections are still on their way. */
  pending: boolean;
}

export interface PartnerTurn {
  kind: "partner";
  key: string;
  /** Null while the reply is still being written. */
  turnId: number | null;
  text: string;
  streaming: boolean;
}

export type Turn = UserTurn | PartnerTurn;

export function turnsFromDetail(detail: ConversationDetail): Turn[] {
  return detail.turns.map((t): Turn =>
    t.role === "assistant"
      ? { kind: "partner", key: `t${t.turn_id}`, turnId: t.turn_id, text: t.text, streaming: false }
      : {
          kind: "user",
          key: `t${t.turn_id}`,
          turnId: t.turn_id,
          text: t.text,
          attemptId: t.attempt_id,
          score: t.overall_score,
          color: t.color,
          words: null,
          focus: [],
          fluency: t.fluency,
          analysis: t.analysis,
          analysisNote: null,
          pending: false,
        },
  );
}

export type TurnAction =
  | { type: "reset"; detail: ConversationDetail }
  | { type: "event"; event: ConversationEvent };

function patchUser(turns: Turn[], turnId: number, patch: Partial<UserTurn>): Turn[] {
  return turns.map((t) => (t.kind === "user" && t.turnId === turnId ? { ...t, ...patch } : t));
}

/** Applies one engine event to the list of turns. Events that are not about turns change nothing. */
export function reduceTurns(turns: Turn[], action: TurnAction): Turn[] {
  if (action.type === "reset") return turnsFromDetail(action.detail);
  const e = action.event;
  switch (e.type) {
    case "transcript":
      if (turns.some((t) => t.kind === "user" && t.turnId === e.turn_id)) return turns;
      return [
        ...turns,
        {
          kind: "user",
          key: `t${e.turn_id}`,
          turnId: e.turn_id,
          text: e.text,
          attemptId: null,
          score: null,
          color: null,
          words: null,
          focus: [],
          fluency: e.fluency,
          analysis: null,
          analysisNote: null,
          pending: true,
        },
      ];
    case "pronunciation":
      return patchUser(turns, e.turn_id, {
        attemptId: e.attempt_id,
        score: e.result.overall_score,
        color: e.result.color,
        words: e.result.words,
        focus: e.focus,
      });
    case "analysis_ready":
      return patchUser(turns, e.turn_id, { analysis: e.analysis, pending: false });
    case "analysis_unavailable":
      return patchUser(turns, e.turn_id, { analysisNote: e.message, pending: false });
    case "reply_text_delta": {
      const last = turns[turns.length - 1];
      if (last?.kind === "partner" && last.streaming) {
        return [...turns.slice(0, -1), { ...last, text: last.text + e.text }];
      }
      return [
        ...turns,
        { kind: "partner", key: `reply${turns.length}`, turnId: null, text: e.text, streaming: true },
      ];
    }
    case "reply_done": {
      const at = turns.findIndex((t) => t.kind === "partner" && t.streaming);
      const done: PartnerTurn = {
        kind: "partner",
        key: at >= 0 ? (turns[at]?.key ?? `t${e.turn_id}`) : `t${e.turn_id}`,
        turnId: e.turn_id,
        text: e.text,
        streaming: false,
      };
      return at >= 0 ? turns.map((t, i) => (i === at ? done : t)) : [...turns, done];
    }
    case "error":
      // A reply that failed half-way leaves no bubble behind.
      return e.scope === "reply" ? turns.filter((t) => !(t.kind === "partner" && t.streaming)) : turns;
    case "turn_done":
      return turns
        .filter((t) => !(t.kind === "partner" && t.streaming))
        .map((t) => (t.kind === "user" && t.pending ? { ...t, pending: false } : t));
    default:
      return turns;
  }
}

/** A piece of a turn's text: a word with its score when the scorer judged it. */
export interface TextPiece {
  text: string;
  word: WordScore | null;
}

const LETTERS = /[\p{L}\p{N}]/u;

/**
 * Lays the scored words over the transcript, keeping its punctuation. The scorer splits on
 * spaces like this does; when the two disagree (numbers, symbols) the transcript is not marked
 * and the scored words are listed on their own instead.
 */
export function alignWords(text: string, words: readonly WordScore[] | null): TextPiece[] {
  const tokens = text.split(/\s+/).filter((t) => t !== "");
  if (!words) return [{ text, word: null }];
  const spoken = tokens.filter((t) => LETTERS.test(t));
  if (spoken.length !== words.length) {
    return words.map((w) => ({ text: w.word, word: w }));
  }
  let next = 0;
  return tokens.map((t) => ({ text: t, word: LETTERS.test(t) ? (words[next++] ?? null) : null }));
}

/** How many corrections (grammar, wording) a turn received. */
export function correctionCount(turn: UserTurn): number {
  return turn.analysis?.issues.length ?? 0;
}

/** Splits a long text into pieces the voice endpoint accepts, cutting at sentence ends. */
export function speakableChunks(text: string, maxChars: number): string[] {
  const sentences = text.match(/[^.!?]+[.!?]*\s*/g) ?? [text];
  const chunks: string[] = [];
  let current = "";
  for (const sentence of sentences) {
    if (current && (current + sentence).trim().length > maxChars) {
      chunks.push(current.trim());
      current = "";
    }
    current += sentence;
    while (current.trim().length > maxChars) {
      const cut = current.lastIndexOf(" ", maxChars);
      const at = cut > 0 ? cut : maxChars;
      chunks.push(current.slice(0, at).trim());
      current = current.slice(at);
    }
  }
  if (current.trim()) chunks.push(current.trim());
  return chunks;
}
