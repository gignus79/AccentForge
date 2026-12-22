// Microphone capture (PRD §0: recording happens in the UI): getUserMedia + AudioWorklet,
// resampled to 16 kHz mono and encoded as 16-bit WAV for the engine.
import { AUDIO } from "../config";
import workletUrl from "./recorder.worklet.ts?worker&url";
import { SilenceDetector, concatChunks, encodeWav, rmsDbfs } from "./wav";

export interface Recording {
  wav: Blob;
  samples: Float32Array; // at AUDIO.targetSampleRate, for playback of single words
  sampleRate: number;
}

export interface RecorderCallbacks {
  onLevel?: (dbfs: number) => void;
  /** Hands-free mode: silence after speech, or the maximum length, was reached. */
  onAutoStop?: () => void;
}

/** Limits of one recording; the defaults are the drill's (src/config.ts AUDIO). */
export interface RecorderLimits {
  maxSeconds?: number;
  /** Hands-free mode stops after this much silence. */
  silenceMs?: number;
}

async function resample(samples: Float32Array, from: number, to: number): Promise<Float32Array> {
  if (from === to || samples.length === 0) return samples;
  const frames = Math.max(1, Math.round((samples.length * to) / from));
  const ctx = new OfflineAudioContext(1, frames, to);
  const buffer = ctx.createBuffer(1, samples.length, from);
  buffer.copyToChannel(new Float32Array(samples), 0);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.connect(ctx.destination);
  src.start();
  return (await ctx.startRendering()).getChannelData(0);
}

export class Recorder {
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private chunks: Float32Array[] = [];
  private inputRate = 0;

  async start(
    handsFree: boolean,
    cb: RecorderCallbacks = {},
    limits: RecorderLimits = {},
  ): Promise<void> {
    const maxSeconds = limits.maxSeconds ?? AUDIO.maxRecordSeconds;
    this.chunks = [];
    // Raw signal: echo cancellation and noise suppression would distort the phonemes.
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });
    this.ctx = new AudioContext();
    this.inputRate = this.ctx.sampleRate;
    await this.ctx.audioWorklet.addModule(workletUrl);
    const source = this.ctx.createMediaStreamSource(this.stream);
    const node = new AudioWorkletNode(this.ctx, "accentforge-recorder");
    const detector = new SilenceDetector(
      AUDIO.silenceDbfs,
      limits.silenceMs ?? AUDIO.autoStopSilenceMs,
      AUDIO.minSpeechMs,
    );
    let total = 0;
    let stopped = false;
    node.port.onmessage = (e: MessageEvent<{ chunk: Float32Array; sampleRate: number }>) => {
      const { chunk, sampleRate } = e.data;
      this.chunks.push(chunk);
      total += chunk.length;
      cb.onLevel?.(rmsDbfs(chunk));
      const tooLong = total / sampleRate >= maxSeconds;
      if (!stopped && (tooLong || (handsFree && detector.push(chunk, sampleRate)))) {
        stopped = true;
        cb.onAutoStop?.();
      }
    };
    source.connect(node);
    // The node must reach the destination to be pulled; it outputs silence.
    node.connect(this.ctx.destination);
  }

  get active(): boolean {
    return this.ctx !== null;
  }

  async stop(): Promise<Recording> {
    this.stream?.getTracks().forEach((t) => t.stop());
    await this.ctx?.close();
    this.ctx = null;
    this.stream = null;
    const samples = await resample(
      concatChunks(this.chunks),
      this.inputRate,
      AUDIO.targetSampleRate,
    );
    this.chunks = [];
    return {
      wav: new Blob([encodeWav(samples, AUDIO.targetSampleRate)], { type: "audio/wav" }),
      samples,
      sampleRate: AUDIO.targetSampleRate,
    };
  }

  async cancel(): Promise<void> {
    this.stream?.getTracks().forEach((t) => t.stop());
    await this.ctx?.close();
    this.ctx = null;
    this.stream = null;
    this.chunks = [];
  }
}

/** Plays mono samples (e.g. one word of the user's recording). */
export async function playSamples(samples: Float32Array, sampleRate: number): Promise<void> {
  const ctx = new AudioContext();
  const buffer = ctx.createBuffer(1, samples.length, sampleRate);
  buffer.copyToChannel(new Float32Array(samples), 0);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.connect(ctx.destination);
  await new Promise<void>((resolve) => {
    src.onended = () => resolve();
    src.start();
  });
  await ctx.close();
}
