import { describe, expect, it } from "vitest";
import { SCORE } from "../config";
import { SCORE_TONES, colorOfScore, phonemeColor } from "./score";

describe("colorOfScore", () => {
  it("uses the thresholds mirrored from the engine", () => {
    expect(colorOfScore(SCORE.green)).toBe("green");
    expect(colorOfScore(SCORE.green - 0.1)).toBe("yellow");
    expect(colorOfScore(SCORE.yellow)).toBe("yellow");
    expect(colorOfScore(SCORE.yellow - 0.1)).toBe("red");
    expect(colorOfScore(0)).toBe("red");
  });
});

describe("phonemeColor", () => {
  it("never shows a flagged phoneme as fine", () => {
    expect(phonemeColor({ score: 90, error_type: "substitution" })).toBe("yellow");
    expect(phonemeColor({ score: 90, error_type: "none" })).toBe("green");
  });

  it("keeps the score color for low scores", () => {
    expect(phonemeColor({ score: 20, error_type: "deletion" })).toBe("red");
    expect(phonemeColor({ score: 50, error_type: "none" })).toBe("yellow");
  });
});

describe("SCORE_TONES", () => {
  it("gives every state its own label and its own non-color mark", () => {
    const labels = Object.values(SCORE_TONES).map((t) => t.label);
    expect(new Set(labels).size).toBe(labels.length);
    expect(SCORE_TONES.green.mark).toBe("");
    expect(SCORE_TONES.yellow.mark).not.toBe(SCORE_TONES.red.mark);
  });
});
