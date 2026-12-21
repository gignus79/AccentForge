import { describe, expect, it } from "vitest";
import { drillReady, formatUsd, scoreDelta } from "./text";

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
