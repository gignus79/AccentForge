import { describe, expect, it } from "vitest";
import { VoiceActivity, concatChunks, encodeWav, normalizePeak, peakDbfs, rmsDbfs, sliceMs } from "./wav";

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

describe("gain", () => {
  it("measures the loudest sample", () => {
    expect(peakDbfs(new Float32Array([0.01, -0.1, 0.05]))).toBeCloseTo(-20);
    expect(peakDbfs(new Float32Array([0, 0]))).toBe(-Infinity);
  });

  it("amplifies a quiet recording up to the target", () => {
    const out = normalizePeak(new Float32Array([0.001, -0.002, 0.0005]), 0.5, 80);
    expect(Array.from(out).map((x) => Number(x.toFixed(4)))).toEqual([0.25, -0.5, 0.125]);
  });

  it("stops at the largest gain allowed", () => {
    const out = normalizePeak(new Float32Array([0.001]), 0.5, 20); // +20 dB = ×10
    expect(out[0]).toBeCloseTo(0.01);
  });

  it("leaves loud and silent recordings alone", () => {
    const loud = new Float32Array([0.9, -0.2]);
    const silent = new Float32Array([0, 0]);
    expect(normalizePeak(loud, 0.5, 80)).toBe(loud);
    expect(normalizePeak(silent, 0.5, 80)).toBe(silent);
  });
});

describe("VoiceActivity", () => {
  const sr = 1000;
  const options = {
    marginDb: 12,
    holdDb: 6,
    minSpeechDbfs: -70,
    floorPercentile: 0.1,
    deadDbfs: -90,
    audibleDbfs: -40,
    burstMs: 150,
  };
  /** 100 ms at a constant level. */
  const at = (dbfs: number) => new Float32Array(100).fill(10 ** (dbfs / 20));
  const zeros = new Float32Array(100);
  const feed = (levels: readonly (number | null)[]) => {
    const activity = new VoiceActivity(options);
    for (const level of levels) activity.push(level === null ? zeros : at(level), sr);
    return activity;
  };
  const times = <T,>(n: number, x: T): T[] => Array.from({ length: n }, () => x);

  it("hears no speech in a steady background, loud or quiet", () => {
    for (const room of [-80, -55, -30]) {
      expect(feed(times(30, room)).stats().speechMs).toBe(0);
    }
  });

  it("hears speech at a normal input level and the silence after it", () => {
    const s = feed([...times(3, -60), ...times(8, -20), ...times(5, -60)]).stats();
    expect(s.floorDbfs).toBeCloseTo(-60);
    expect(s.speechMs).toBe(800);
    expect(s.trailingSilenceMs).toBe(500);
  });

  it("hears the same speech when the input volume is very low", () => {
    // Everything 30 dB down: what a fixed -45 dBFS threshold calls silence.
    const s = feed([...times(3, -85), ...times(8, -50), ...times(5, -85)]).stats();
    expect(s.speechMs).toBe(800);
    expect(s.trailingSilenceMs).toBe(500);
    expect(s.audibleMs).toBe(0);
  });

  it("does not take a loud room for speech", () => {
    // Room at -38 dBFS: louder than a fixed threshold, so the old detector never stopped.
    const s = feed([...times(3, -38), ...times(8, -12), ...times(6, -38)]).stats();
    expect(s.speechMs).toBe(800);
    expect(s.trailingSilenceMs).toBe(600);
  });

  it("is not thrown by one odd chunk quieter than the room", () => {
    const s = feed([-88, ...times(12, -55), ...times(6, -20), ...times(4, -55)]).stats();
    expect(s.floorDbfs).toBeCloseTo(-55);
    expect(s.speechMs).toBe(600);
    expect(s.trailingSilenceMs).toBe(400);
  });

  it("ignores the silence before the microphone starts delivering", () => {
    const activity = feed([null, null, ...times(4, -60), ...times(5, -25), ...times(3, -60)]);
    expect(activity.totalMs).toBe(1400);
    expect(activity.stats()).toMatchObject({ speechMs: 500, trailingSilenceMs: 300 });
  });

  it("counts digital silence after a clean signal as silence", () => {
    const s = feed([...times(10, -10), ...times(4, null)]).stats();
    expect(s.speechMs).toBe(1000);
    expect(s.trailingSilenceMs).toBe(400);
    expect(s.audibleMs).toBe(1000);
  });

  it("reports an input that sends nothing", () => {
    const dead = feed(times(25, null));
    expect(dead.hasSignal).toBe(false);
    expect(dead.totalMs).toBe(2500);
    expect(dead.stats()).toMatchObject({ speechMs: 0, audibleMs: 0 });
    expect(feed([null, -60]).hasSignal).toBe(true);
  });

  it("tells the clicks of the trackpad or of a key from a voice: they do not last", () => {
    // A click when the recording starts and one when it is stopped, in a quiet room.
    const clicks = feed([-20, ...times(12, -60), -20, -60]).stats();
    expect(clicks).toMatchObject({ speechMs: 0, audibleMs: 0, trailingSilenceMs: 1500 });
    // A short word between the same two clicks: only the word counts, and the silence runs from it.
    const word = feed([-20, ...times(5, -60), ...times(3, -25), ...times(5, -60), -20]).stats();
    expect(word).toMatchObject({ speechMs: 300, audibleMs: 300, trailingSilenceMs: 600 });
  });

  it("follows a weak voice through its softer parts", () => {
    // Background -75: speech starts at -63 and is followed down to -69.
    const s = feed([...times(4, -75), -62, -66, -68, -61, -75, -75, -67, -60, -66, ...times(3, -75)]).stats();
    expect(s.speechMs).toBe(700);
    expect(s.trailingSilenceMs).toBe(300);
  });

  it("does not take a slightly louder background for a voice", () => {
    // 8 dB above the background, never clearly above it: the room, not somebody speaking.
    expect(feed([...times(4, -75), ...times(5, -67), ...times(4, -75)]).stats().speechMs).toBe(0);
  });

  it("never calls sound below the minimum speech", () => {
    // 15 dB above a nearly silent background, but still far too quiet to be a voice.
    expect(feed([...times(5, -89), ...times(5, -74), ...times(5, -89)]).stats().speechMs).toBe(0);
  });
});
