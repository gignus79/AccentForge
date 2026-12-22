import { describe, expect, it } from "vitest";
import { LevelSignal, formatClock, levelFraction } from "./level";

describe("levelFraction", () => {
  it("maps the floor to 0 and full scale to 1", () => {
    expect(levelFraction(-60, -60)).toBe(0);
    expect(levelFraction(0, -60)).toBe(1);
    expect(levelFraction(-30, -60)).toBeCloseTo(0.5);
  });

  it("clamps out-of-range and silent input", () => {
    expect(levelFraction(-90, -60)).toBe(0);
    expect(levelFraction(6, -60)).toBe(1);
    expect(levelFraction(-Infinity, -60)).toBe(0);
    expect(levelFraction(Number.NaN, -60)).toBe(0);
  });

  it("shows nothing with a meaningless floor", () => {
    expect(levelFraction(-10, 0)).toBe(0);
  });
});

describe("formatClock", () => {
  it("formats minutes and zero-padded seconds", () => {
    expect(formatClock(0)).toBe("0:00");
    expect(formatClock(7_400)).toBe("0:07");
    expect(formatClock(15_000)).toBe("0:15");
    expect(formatClock(75_000)).toBe("1:15");
    expect(formatClock(-5)).toBe("0:00");
  });
});

describe("LevelSignal", () => {
  it("starts silent and notifies subscribers until they unsubscribe", () => {
    const signal = new LevelSignal();
    expect(signal.value).toBe(-Infinity);
    const seen: number[] = [];
    const off = signal.subscribe((v) => seen.push(v));
    signal.set(-20);
    signal.set(-12);
    off();
    signal.set(-3);
    expect(seen).toEqual([-20, -12]);
    expect(signal.value).toBe(-3);
  });
});
