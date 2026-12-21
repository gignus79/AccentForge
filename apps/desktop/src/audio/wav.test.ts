import { describe, expect, it } from "vitest";
import { SilenceDetector, concatChunks, encodeWav, rmsDbfs, sliceMs } from "./wav";

describe("encodeWav", () => {
  it("writes a 16-bit mono PCM header and clamped samples", () => {
    const buf = encodeWav(new Float32Array([0, 1, -1, 2, -0.5]), 16000);
    const v = new DataView(buf);
    const tag = (o: number) => String.fromCharCode(...new Uint8Array(buf, o, 4));
    expect([tag(0), tag(8), tag(12), tag(36)]).toEqual(["RIFF", "WAVE", "fmt ", "data"]);
    expect(v.getUint16(20, true)).toBe(1); // PCM
    expect(v.getUint16(22, true)).toBe(1); // mono
    expect(v.getUint32(24, true)).toBe(16000);
    expect(v.getUint16(34, true)).toBe(16);
    expect(v.getUint32(40, true)).toBe(10);
    expect(buf.byteLength).toBe(54);
    const s = (i: number) => v.getInt16(44 + 2 * i, true);
    expect([s(0), s(1), s(2), s(3), s(4)]).toEqual([0, 32767, -32768, 32767, -16384]);
  });
});

describe("levels and chunks", () => {
  it("concatenates in order", () => {
    const out = concatChunks([new Float32Array([1, 2]), new Float32Array([3])]);
    expect(Array.from(out)).toEqual([1, 2, 3]);
  });

  it("measures RMS in dBFS", () => {
    expect(rmsDbfs(new Float32Array([1, -1]))).toBeCloseTo(0);
    expect(rmsDbfs(new Float32Array([0.1, -0.1]))).toBeCloseTo(-20);
    expect(rmsDbfs(new Float32Array([0, 0]))).toBe(-Infinity);
  });

  it("slices by milliseconds, clamped", () => {
    const x = new Float32Array(1000).map((_, i) => i);
    expect(sliceMs(x, 1000, 100, 200).length).toBe(100);
    expect(sliceMs(x, 1000, 900, 5000).length).toBe(100);
    expect(sliceMs(x, 1000, 500, 400).length).toBe(0);
  });
});

describe("SilenceDetector", () => {
  const sr = 1000;
  const loud = new Float32Array(100).fill(0.5); // 100 ms, about -6 dBFS
  const quiet = new Float32Array(100).fill(0.001); // 100 ms, -60 dBFS

  it("never stops before any speech", () => {
    const d = new SilenceDetector(-45, 300, 200);
    for (let i = 0; i < 20; i++) expect(d.push(quiet, sr)).toBe(false);
  });

  it("stops after enough silence following speech, and speech resets it", () => {
    const d = new SilenceDetector(-45, 300, 200);
    d.push(loud, sr);
    d.push(loud, sr);
    expect(d.push(quiet, sr)).toBe(false);
    expect(d.push(quiet, sr)).toBe(false);
    d.push(loud, sr); // still talking
    expect(d.push(quiet, sr)).toBe(false);
    expect(d.push(quiet, sr)).toBe(false);
    expect(d.push(quiet, sr)).toBe(true);
  });
});
