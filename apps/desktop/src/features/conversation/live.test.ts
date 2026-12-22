import type { ConversationDetail, ConversationEvent, WordScore } from "@accentforge/contracts";
import { describe, expect, it } from "vitest";
import {
  type Turn,
  type UserTurn,
  alignWords,
  correctionCount,
  reduceTurns,
  speakableChunks,
  turnsFromDetail,
} from "./live";

const word = (idx: number, text: string, score = 80): WordScore => ({
  idx,
  word: text,
  score,
  color: score >= 70 ? "green" : score >= 45 ? "yellow" : "red",
  start_ms: null,
  end_ms: null,
  phonemes: [],
});

const DETAIL: ConversationDetail = {
  session_id: 3,
  title: "Al ristorante",
  scenario_id: "restaurant",
  custom_prompt: null,
  accent: "en-US",
  started_at: "2026-12-12T10:00:00Z",
  ended_at: null,
  cost_usd: 0,
  summary: null,
  turns: [
    {
      turn_id: 1,
      idx: 0,
      role: "assistant",
      text: "Hi! Table for two?",
      attempt_id: null,
      overall_score: null,
      color: null,
      fluency: null,
      analysis: null,
    },
    {
      turn_id: 2,
      idx: 1,
      role: "user",
      text: "Yes, please.",
      attempt_id: 41,
      overall_score: 72,
      color: "green",
      fluency: null,
      analysis: { issues: [], natural_version: "Yes, please.", pronunciation_focus: [] },
    },
  ],
};

const apply = (turns: Turn[], ...events: ConversationEvent[]): Turn[] =>
  events.reduce((acc, event) => reduceTurns(acc, { type: "event", event }), turns);

const user = (turns: Turn[], turnId: number): UserTurn => {
  const found = turns.find((t): t is UserTurn => t.kind === "user" && t.turnId === turnId);
  if (!found) throw new Error(`no user turn ${turnId}`);
  return found;
};

describe("turnsFromDetail", () => {
  it("maps stored turns: partner lines and the user's, with their score", () => {
    const turns = turnsFromDetail(DETAIL);
    expect(turns.map((t) => t.kind)).toEqual(["partner", "user"]);
    expect(turns[0]).toMatchObject({ text: "Hi! Table for two?", streaming: false, turnId: 1 });
    expect(user(turns, 2)).toMatchObject({ attemptId: 41, score: 72, color: "green", pending: false, words: null });
  });
});

describe("reduceTurns", () => {
  const start = turnsFromDetail(DETAIL);

  it("adds the user's turn when the transcript arrives, once", () => {
    const transcript: ConversationEvent = {
      type: "transcript",
      turn_id: 5,
      turn_idx: 2,
      text: "I would like the fish.",
      spoken: true,
      fluency: null,
    };
    const turns = apply(start, transcript, transcript);
    expect(turns).toHaveLength(3);
    expect(user(turns, 5)).toMatchObject({ text: "I would like the fish.", pending: true, score: null });
  });

  it("fills in pronunciation, then corrections, and stops waiting", () => {
    const turns = apply(
      start,
      { type: "transcript", turn_id: 5, turn_idx: 2, text: "I like fish.", spoken: true, fluency: null },
      {
        type: "pronunciation",
        turn_id: 5,
        attempt_id: 77,
        focus: [],
        result: {
          overall_score: 58,
          color: "yellow",
          words: [word(0, "I"), word(1, "like", 50), word(2, "fish", 40)],
        } as never,
      },
    );
    expect(user(turns, 5)).toMatchObject({ attemptId: 77, score: 58, color: "yellow", pending: true });
    expect(user(turns, 5).words).toHaveLength(3);

    const analysed = apply(turns, {
      type: "analysis_ready",
      turn_id: 5,
      analysis: {
        issues: [{ span: "I like", category: "other", correction: "I'd like", explanation_it: "Più cortese." }],
        natural_version: "I'd like the fish.",
        pronunciation_focus: [],
      },
    });
    expect(user(analysed, 5).pending).toBe(false);
    expect(correctionCount(user(analysed, 5))).toBe(1);
  });

  it("keeps the reason when Claude cannot correct a turn", () => {
    const turns = apply(
      start,
      { type: "transcript", turn_id: 5, turn_idx: 2, text: "Hello.", spoken: false, fluency: null },
      { type: "analysis_unavailable", turn_id: 5, reason: "offline", message: "Sei offline." },
    );
    expect(user(turns, 5)).toMatchObject({ analysisNote: "Sei offline.", pending: false, analysis: null });
    expect(correctionCount(user(turns, 5))).toBe(0);
  });

  it("streams the partner's reply into one bubble and settles it", () => {
    const streaming = apply(
      start,
      { type: "reply_text_delta", text: "Great " },
      { type: "reply_text_delta", text: "choice!" },
    );
    expect(streaming).toHaveLength(3);
    expect(streaming[2]).toMatchObject({ kind: "partner", text: "Great choice!", streaming: true, turnId: null });

    const done = apply(streaming, { type: "reply_done", turn_id: 6, turn_idx: 3, text: "Great choice!" });
    expect(done).toHaveLength(3);
    expect(done[2]).toMatchObject({ text: "Great choice!", streaming: false, turnId: 6 });
    expect(done[2]?.key).toBe(streaming[2]?.key); // the bubble is not remounted
  });

  it("adds the reply even if no delta was seen", () => {
    const done = apply(start, { type: "reply_done", turn_id: 6, turn_idx: 3, text: "Sure." });
    expect(done[2]).toMatchObject({ kind: "partner", text: "Sure.", streaming: false });
  });

  it("drops a half-written reply when it fails, and keeps the rest", () => {
    const failed = apply(
      start,
      { type: "reply_text_delta", text: "Gre" },
      { type: "error", scope: "reply", code: "api_error", message: "Claude non risponde." },
    );
    expect(failed).toEqual(start);
    const other = apply(start, { type: "error", scope: "turn", code: "audio_too_short", message: "Troppo corto." });
    expect(other).toBe(start);
  });

  it("closes the turn: nothing pending, nothing streaming", () => {
    const turns = apply(
      start,
      { type: "transcript", turn_id: 5, turn_idx: 2, text: "Hello.", spoken: false, fluency: null },
      { type: "reply_text_delta", text: "Hi" },
      { type: "turn_done", turn_id: 5 },
    );
    expect(turns).toHaveLength(3);
    expect(user(turns, 5).pending).toBe(false);
  });

  it("ignores events that are not about turns", () => {
    expect(apply(start, { type: "pong" }, { type: "cost", session_usd: 0.01, spend_warning: false })).toBe(start);
  });

  it("starts over from the stored conversation on reset", () => {
    const dirty = apply(start, { type: "reply_text_delta", text: "Gre" });
    expect(reduceTurns(dirty, { type: "reset", detail: DETAIL })).toEqual(start);
  });
});

describe("alignWords", () => {
  it("lays the scores over the transcript and keeps its punctuation", () => {
    const pieces = alignWords("Yes, I think so – really!", [
      word(0, "yes"),
      word(1, "i"),
      word(2, "think", 30),
      word(3, "so"),
      word(4, "really"),
    ]);
    expect(pieces.map((p) => p.text)).toEqual(["Yes,", "I", "think", "so", "–", "really!"]);
    expect(pieces[2]?.word?.score).toBe(30);
    expect(pieces[4]?.word).toBeNull(); // the dash is not a word
  });

  it("lists the scored words when the counts differ", () => {
    const pieces = alignWords("It costs $5", [word(0, "it"), word(1, "costs"), word(2, "five"), word(3, "dollars")]);
    expect(pieces.map((p) => p.text)).toEqual(["it", "costs", "five", "dollars"]);
  });

  it("returns the plain text when there are no scores", () => {
    expect(alignWords("Typed turn.", null)).toEqual([{ text: "Typed turn.", word: null }]);
  });
});

describe("speakableChunks", () => {
  it("keeps a short text whole", () => {
    expect(speakableChunks("Hi! Table for two?", 300)).toEqual(["Hi! Table for two?"]);
  });

  it("cuts at sentence ends and never exceeds the limit", () => {
    const text = "One two three. Four five six! Seven eight nine? Ten.";
    const chunks = speakableChunks(text, 30);
    expect(chunks).toEqual(["One two three. Four five six!", "Seven eight nine? Ten."]);
    expect(chunks.every((c) => c.length <= 30)).toBe(true);
  });

  it("cuts a sentence that is too long at a space", () => {
    const chunks = speakableChunks("alpha beta gamma delta epsilon zeta eta theta", 12);
    expect(chunks.every((c) => c.length <= 12)).toBe(true);
    expect(chunks.join(" ")).toBe("alpha beta gamma delta epsilon zeta eta theta");
  });

  it("has nothing to say for an empty text", () => {
    expect(speakableChunks("   ", 300)).toEqual([]);
  });
});
