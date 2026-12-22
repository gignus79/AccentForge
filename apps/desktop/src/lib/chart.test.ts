import { describe, expect, it } from "vitest";
import { areaPath, boxIsClear, dayNumber, linePath, nearestIndex, niceTicks, scaleLinear } from "./chart";

describe("dayNumber", () => {
  it("counts calendar days, whatever the time zone", () => {
    expect(dayNumber("2026-12-12") - dayNumber("2026-12-11")).toBe(1);
    expect(dayNumber("2027-01-01") - dayNumber("2026-12-31")).toBe(1);
    expect(dayNumber("2026-03-30") - dayNumber("2026-03-28")).toBe(2); // across the DST change
  });

  it("reads the day of a timestamp and rejects anything else", () => {
    expect(dayNumber("2026-12-12T23:59:00Z")).toBe(dayNumber("2026-12-12"));
    expect(Number.isNaN(dayNumber("ieri"))).toBe(true);
  });
});

describe("scaleLinear", () => {
  it("maps the domain onto the range, also when the range is inverted", () => {
    const y = scaleLinear(0, 100, 200, 0);
    expect(y(0)).toBe(200);
    expect(y(100)).toBe(0);
    expect(y(25)).toBe(150);
  });

  it("puts a single value in the middle", () => {
    expect(scaleLinear(5, 5, 0, 300)(5)).toBe(150);
  });
});

describe("niceTicks", () => {
  it("uses round steps that cover the range", () => {
    expect(niceTicks(0, 100, 4)).toEqual([0, 50, 100]);
    expect(niceTicks(0, 100, 5)).toEqual([0, 20, 40, 60, 80, 100]);
    expect(niceTicks(92, 148, 4)).toEqual([80, 100, 120, 140, 160]);
    expect(niceTicks(0, 3.2, 4)).toEqual([0, 1, 2, 3, 4]);
  });

  it("keeps decimals clean", () => {
    expect(niceTicks(0, 0.5, 5)).toEqual([0, 0.1, 0.2, 0.3, 0.4, 0.5]);
  });

  it("survives a flat or invalid range", () => {
    expect(niceTicks(4, 4, 4)).toEqual([4, 4.5, 5]);
    expect(niceTicks(Number.NaN, 4, 4)).toEqual([]);
  });
});

describe("nearestIndex", () => {
  it("finds the closest position", () => {
    expect(nearestIndex([10, 50, 90], 12)).toBe(0);
    expect(nearestIndex([10, 50, 90], 71)).toBe(2);
    expect(nearestIndex([10, 50, 90], 30)).toBe(0); // a tie goes to the earlier point
    expect(nearestIndex([], 30)).toBe(-1);
  });
});

describe("paths", () => {
  const points = [
    { x: 0, y: 10 },
    { x: 20, y: 5 },
  ];

  it("draws the line through the points", () => {
    expect(linePath(points)).toBe("M0.0 10.0 L20.0 5.0");
  });

  it("closes the area on the baseline", () => {
    expect(areaPath(points, 40)).toBe("M0.0 10.0 L20.0 5.0 L20.0 40.0 L0.0 40.0 Z");
    expect(areaPath([], 40)).toBe("");
  });
});

describe("boxIsClear", () => {
  const line = [
    { x: 0, y: 50 },
    { x: 100, y: 50 },
    { x: 200, y: 10 },
  ];

  it("is false when a point or a segment crosses the box", () => {
    expect(boxIsClear(line, { x0: 90, x1: 110, y0: 40, y1: 60 })).toBe(false); // a point
    expect(boxIsClear(line, { x0: 40, x1: 60, y0: 45, y1: 55 })).toBe(false); // between two points
    expect(boxIsClear(line, { x0: 140, x1: 160, y0: 25, y1: 35 })).toBe(false); // the slope
  });

  it("is true when the line passes elsewhere", () => {
    expect(boxIsClear(line, { x0: 0, x1: 80, y0: 0, y1: 40 })).toBe(true);
    expect(boxIsClear(line, { x0: 150, x1: 200, y0: 60, y1: 90 })).toBe(true);
    expect(boxIsClear([], { x0: 0, x1: 10, y0: 0, y1: 10 })).toBe(true);
    expect(boxIsClear([{ x: 5, y: 5 }], { x0: 0, x1: 10, y0: 0, y1: 10 })).toBe(false);
  });
});
