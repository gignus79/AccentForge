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

/**
 * Decides when to stop a hands-free recording: after `silenceMs` of silence that follows at
 * least `minSpeechMs` of speech (PRD §5.2).
 */
export class SilenceDetector {
  private speechMs = 0;
  private silenceMs = 0;

  constructor(
    private readonly thresholdDbfs: number,
    private readonly silenceMs_: number,
    private readonly minSpeechMs: number,
  ) {}

  /** Feeds one chunk; returns true when the recording should stop. */
  push(chunk: Float32Array, sampleRate: number): boolean {
    const ms = (chunk.length / sampleRate) * 1000;
    if (rmsDbfs(chunk) >= this.thresholdDbfs) {
      this.speechMs += ms;
      this.silenceMs = 0;
    } else {
      this.silenceMs += ms;
    }
    return this.speechMs >= this.minSpeechMs && this.silenceMs >= this.silenceMs_;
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
