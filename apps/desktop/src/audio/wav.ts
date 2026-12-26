// Pure audio helpers: WAV encoding, levels, chunk handling. No browser APIs here (unit-tested).

/** Encodes mono float samples in [-1, 1] as a 16-bit PCM WAV file. */
export function encodeWav(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const bytesPerSample = 2;
  const dataBytes = samples.length * bytesPerSample;
  const buf = new ArrayBuffer(44 + dataBytes);
  const v = new DataView(buf);
  const ascii = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(offset + i, s.charCodeAt(i));
  };
  ascii(0, "RIFF");
  v.setUint32(4, 36 + dataBytes, true);
  ascii(8, "WAVE");
  ascii(12, "fmt ");
  v.setUint32(16, 16, true); // fmt chunk size
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * bytesPerSample, true); // byte rate
  v.setUint16(32, bytesPerSample, true); // block align
  v.setUint16(34, 8 * bytesPerSample, true); // bits per sample
  ascii(36, "data");
  v.setUint32(40, dataBytes, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i] ?? 0));
    v.setInt16(44 + i * bytesPerSample, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return buf;
}

export function concatChunks(chunks: readonly Float32Array[]): Float32Array {
  const out = new Float32Array(chunks.reduce((n, c) => n + c.length, 0));
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

/** RMS level of a chunk in dBFS (-Infinity for digital silence). */
export function rmsDbfs(chunk: Float32Array): number {
  if (chunk.length === 0) return -Infinity;
  let sum = 0;
  for (const x of chunk) sum += x * x;
  return 10 * Math.log10(sum / chunk.length);
}

/** Level of the loudest sample in dBFS (-Infinity for digital silence). */
export function peakDbfs(samples: Float32Array): number {
  let peak = 0;
  for (const x of samples) peak = Math.max(peak, Math.abs(x));
  return peak > 0 ? 20 * Math.log10(peak) : -Infinity;
}

/**
 * Amplifies a quiet recording until its loudest sample reaches `targetPeak`, by at most
 * `maxGainDb`. A recording that is already that loud, or silent, is returned as it is: a low
 * input volume on the Mac must not decide whether the engine can hear the user.
 */
export function normalizePeak(samples: Float32Array, targetPeak: number, maxGainDb: number): Float32Array {
  let peak = 0;
  for (const x of samples) peak = Math.max(peak, Math.abs(x));
  if (peak === 0 || peak >= targetPeak) return samples;
  const gain = Math.min(targetPeak / peak, 10 ** (maxGainDb / 20));
  return samples.map((x) => x * gain);
}

export interface VoiceActivityOptions {
  /** A chunk this many dB above the background is speech… */
  marginDb: number;
  /** …and so are the chunks next to it that stay this many dB above the background… */
  holdDb: number;
  /** …but never one that is quieter than this. */
  minSpeechDbfs: number;
  /** The background is the level of this share (0–1) of the quietest chunks. */
  floorPercentile: number;
  /** Below this a chunk carries no signal at all (digital silence). */
  deadDbfs: number;
  /** A chunk at least this loud was heard, whatever the background. */
  audibleDbfs: number;
  /** A stretch of sound shorter than this is a click or a knock, not a voice. */
  burstMs: number;
}

export interface VoiceActivityStats {
  /** Level of the background (room noise), in dBFS. */
  floorDbfs: number;
  /** Speech heard so far, measured against the background; short bursts are left out. */
  speechMs: number;
  /** Silence since the last speech. */
  trailingSilenceMs: number;
  /** Sound loud enough to be heard on its own, whatever the background. */
  audibleMs: number;
}

/**
 * Tells speech from background in a recording, chunk by chunk (PRD §5.2: a hands-free recording
 * stops after a silence that follows speech).
 *
 * Nothing here assumes an input level. The background is estimated from the recording itself
 * (its quietest chunks) and speech is what rises above it, so a microphone with a low input
 * volume and a noisy room are both handled. Each call looks at the whole recording again: a
 * background estimate that improves with time also corrects what was decided earlier.
 */
export class VoiceActivity {
  private readonly levels: number[] = [];
  private readonly durations: number[] = [];
  private live = false;
  private elapsed = 0;

  constructor(private readonly options: VoiceActivityOptions) {}

  push(chunk: Float32Array, sampleRate: number): void {
    const ms = (chunk.length / sampleRate) * 1000;
    const level = rmsDbfs(chunk);
    this.elapsed += ms;
    if (level > this.options.deadDbfs) this.live = true;
    // Before the first signal the microphone is not delivering yet: neither speech nor background.
    if (!this.live) return;
    this.levels.push(Math.max(level, this.options.deadDbfs));
    this.durations.push(ms);
  }

  /** False while every chunk so far was digital silence: a muted or disconnected input. */
  get hasSignal(): boolean {
    return this.live;
  }

  /** Length of everything pushed so far. */
  get totalMs(): number {
    return this.elapsed;
  }

  stats(): VoiceActivityStats {
    const { marginDb, holdDb, minSpeechDbfs, floorPercentile, deadDbfs, audibleDbfs } = this.options;
    const sorted = [...this.levels].sort((a, b) => a - b);
    const floorDbfs = sorted[Math.floor(floorPercentile * (sorted.length - 1))] ?? deadDbfs;
    const threshold = Math.max(floorDbfs + marginDb, minSpeechDbfs);
    // A weak voice hovers around any single threshold: it starts where it is clearly above the
    // background, and is followed through its softer parts.
    const follow = Math.max(floorDbfs + holdDb, minSpeechDbfs);
    const speech = this.lasting(follow, threshold);
    const audible = this.lasting(audibleDbfs, audibleDbfs);
    return { floorDbfs, speechMs: speech.totalMs, trailingSilenceMs: speech.sinceMs, audibleMs: audible.totalMs };
  }

  /**
   * Adds up the stretches of chunks at `follow` dBFS or more that reach `start` at least once,
   * and the time since the last of them. A stretch shorter than `burstMs` is left out and counts
   * as silence: a voice lasts, the click of the trackpad or of a key does not.
   */
  private lasting(follow: number, start: number): { totalMs: number; sinceMs: number } {
    let totalMs = 0;
    let sinceMs = 0;
    let run = 0;
    let started = false;
    const close = () => {
      if (started && run >= this.options.burstMs) {
        totalMs += run;
        sinceMs = 0;
      } else {
        sinceMs += run;
      }
      run = 0;
      started = false;
    };
    this.levels.forEach((level, i) => {
      const ms = this.durations[i] ?? 0;
      if (level >= follow) {
        run += ms;
        started ||= level >= start;
      } else {
        close();
        sinceMs += ms;
      }
    });
    close();
    return { totalMs, sinceMs };
  }
}

/** A slice [startMs, endMs) of a mono buffer, clamped to its bounds. */
export function sliceMs(
  samples: Float32Array,
  sampleRate: number,
  startMs: number,
  endMs: number,
): Float32Array {
  const a = Math.max(0, Math.floor((startMs / 1000) * sampleRate));
  const b = Math.min(samples.length, Math.ceil((endMs / 1000) * sampleRate));
  return samples.subarray(a, Math.max(a, b));
}
