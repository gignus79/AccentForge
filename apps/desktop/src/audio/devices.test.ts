import { describe, expect, it } from "vitest";
import { parseMicChoice } from "./devices";

describe("parseMicChoice", () => {
  it("reads a stored microphone", () => {
    expect(parseMicChoice('{"deviceId":"abc","label":"Scarlett 2i2 USB"}')).toEqual({
      deviceId: "abc",
      label: "Scarlett 2i2 USB",
    });
  });

  it("falls back to the system's input for anything else", () => {
    for (const raw of [null, "", "abc", "[]", "null", '{"deviceId":"","label":"x"}', '{"deviceId":1,"label":"x"}', '{"deviceId":"abc"}']) {
      expect(parseMicChoice(raw)).toBeNull();
    }
  });
});
