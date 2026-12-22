import { describe, expect, it } from "vitest";
import {
  audioErrorMessage,
  changeText,
  componentReady,
  drillReady,
  errorTypeLabel,
  formatBytes,
  formatDateTime,
  formatDay,
  formatUsd,
  grammarCategoryLabel,
  paceLabel,
  plural,
  scoreDelta,
  scoreDeltaSentence,
} from "./text";

describe("presentation helpers", () => {
  it("formats the delta against the previous attempt", () => {
    expect(scoreDelta(70, null)).toBeNull();
    expect(scoreDelta(70.4, 62.6)).toBe("+7");
    expect(scoreDelta(60, 63)).toBe("−3");
    expect(scoreDelta(60.2, 59.9)).toBe("=");
  });

  it("formats dollars", () => {
    expect(formatUsd(0.01234)).toBe("$0.012");
    expect(formatUsd(3.5)).toBe("$3.50");
  });

  it("needs scorer and TTS ready, not ASR", () => {
    const c = (name: string, status: string) =>
      ({ name, status, error: null, load_seconds: null }) as never;
    expect(drillReady([c("scorer", "ready"), c("tts", "ready"), c("asr", "loading")])).toBe(true);
    expect(drillReady([c("scorer", "loading"), c("tts", "ready")])).toBe(false);
  });
});

describe("scoreDeltaSentence", () => {
  it("says the delta in words", () => {
    expect(scoreDeltaSentence("+7")).toBe("7 punti in più del tentativo precedente");
    expect(scoreDeltaSentence("−3")).toBe("3 punti in meno del tentativo precedente");
    expect(scoreDeltaSentence("+1")).toBe("1 punto in più del tentativo precedente");
    expect(scoreDeltaSentence("=")).toBe("come il tentativo precedente");
  });

  it("is null on a first attempt", () => {
    expect(scoreDeltaSentence(scoreDelta(80, null))).toBeNull();
  });
});

describe("audioErrorMessage", () => {
  it("words the message for a sentence or for a single word", () => {
    expect(audioErrorMessage("audio_too_short")).toContain("frase");
    expect(audioErrorMessage("audio_too_short", "word")).toContain("parola");
  });
});

describe("errorTypeLabel", () => {
  it("translates the scorer's error types and passes unknown ones through", () => {
    expect(errorTypeLabel("substitution")).toBe("sostituito");
    expect(errorTypeLabel("deletion")).toBe("mancante");
    expect(errorTypeLabel("something_new")).toBe("something_new");
  });
});

describe("progress and conversation wording", () => {
  it("picks singular or plural", () => {
    expect(plural(1, "tentativo", "tentativi")).toBe("1 tentativo");
    expect(plural(0, "tentativo", "tentativi")).toBe("0 tentativi");
    expect(plural(12, "volta", "volte")).toBe("12 volte");
  });

  it("names the pace", () => {
    expect(paceLabel("slow")).toBe("lento");
    expect(paceLabel("ok")).toBe("naturale");
    expect(paceLabel("fast")).toBe("veloce");
  });

  it("names every grammar category in Italian", () => {
    expect(grammarCategoryLabel("false_friend")).toBe("Falso amico");
    expect(grammarCategoryLabel("word_order")).toBe("Ordine delle parole");
  });

  it("describes how a sound moved over the period", () => {
    expect(changeText(null)).toBeNull();
    expect(changeText(0.3)).toBe("stabile nel periodo");
    expect(changeText(6.2)).toBe("in crescita di 6 punti");
    expect(changeText(1)).toBe("in crescita di 1 punto");
    expect(changeText(-4.6)).toBe("in calo di 5 punti");
  });

  it("formats download sizes", () => {
    expect(formatBytes(0)).toBe("0 MB");
    expect(formatBytes(850_400_000)).toBe("850 MB");
    expect(formatBytes(1_240_000_000)).toBe("1,2 GB");
  });

  it("formats a calendar day without shifting it across time zones", () => {
    expect(formatDay("2026-12-12")).toMatch(/^12 dic/);
    expect(formatDay("2026-01-01")).toMatch(/^1 gen/);
    expect(formatDay("non una data")).toBe("non una data");
  });

  it("formats a timestamp with its time and survives junk", () => {
    expect(formatDateTime("2026-12-12T10:30:00")).toMatch(/12 dic.*10:30/);
    expect(formatDateTime("boh")).toBe("boh");
  });

  it("knows when one component is ready", () => {
    const c = (name: string, status: string) =>
      ({ name, status, error: null, load_seconds: null }) as never;
    expect(componentReady([c("asr", "ready")], "asr")).toBe(true);
    expect(componentReady([c("asr", "loading")], "asr")).toBe(false);
    expect(componentReady(null, "asr")).toBe(false);
  });
});
