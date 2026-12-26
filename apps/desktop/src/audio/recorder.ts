// Microphone capture (PRD §0: recording happens in the UI): getUserMedia + AudioWorklet,
// resampled to 16 kHz mono and encoded as 16-bit WAV for the engine.
import { AUDIO } from "../config";
import { openMicrophone } from "./devices";
import workletUrl from "./recorder.worklet.ts?worker&url";
import { VoiceActivity, concatChunks, encodeWav, normalizePeak, peakDbfs, rmsDbfs } from "./wav";

/**
 * What the microphone picked up: speech, only the room, or no signal at all. A recording shorter
 * than the engine accepts is not judged here: it is passed on, and the engine says it is too short.
 */
export type Heard = "speech" | "nothing" | "no_signal" | "too_short";

export interface Recording {
  wav: Blob;
  samples: Float32Array; // at AUDIO.targetSampleRate, for playback of single words
  sampleRate: number;
  heard: Heard;
  /** Name of the microphone that recorded; empty when the browser does not tell. */
  device: string;
  /** Loudest sample as it came from the microphone, before any amplification. */
  inputPeakDbfs: number;
}

export interface RecorderCallbacks {
  /** Level of each chunk for the meters: how far it rises above the room's background. */
  onLevel?: (dbfs: number) => void;
  /**
   * The recording should end: the maximum length was reached, the microphone delivers nothing,
   * or (hands-free mode) a silence followed speech.
   */
  onAutoStop?: () => void;
}

/** Limits of one recording; the defaults are the drill's (src/config.ts AUDIO). */
export interface RecorderLimits {
  maxSeconds?: number;
  /** Hands-free mode stops after this much silence. */
  silenceMs?: number;
}

/** Which input a recording started on. */
export interface RecorderInput {
  device: string;
  /** The input chosen in the settings, when it is not connected and the default one is in use. */
  missing: string | null;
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
  private activity = new VoiceActivity(AUDIO.voice);
  private device = "";

  async start(
    handsFree: boolean,
    cb: RecorderCallbacks = {},
    limits: RecorderLimits = {},
  ): Promise<RecorderInput> {
    const maxSeconds = limits.maxSeconds ?? AUDIO.maxRecordSeconds;
    const silenceMs = limits.silenceMs ?? AUDIO.autoStopSilenceMs;
    this.chunks = [];
    const activity = new VoiceActivity(AUDIO.voice);
    this.activity = activity;
    const input = await openMicrophone();
    this.stream = input.stream;
    this.device = input.label;
    this.ctx = new AudioContext();
    this.inputRate = this.ctx.sampleRate;
    await this.ctx.audioWorklet.addModule(workletUrl);
    const source = this.ctx.createMediaStreamSource(this.stream);
    const node = new AudioWorkletNode(this.ctx, "accentforge-recorder");
    let total = 0;
    let stopped = false;
    node.port.onmessage = (e: MessageEvent<{ chunk: Float32Array; sampleRate: number }>) => {
      const { chunk, sampleRate } = e.data;
      this.chunks.push(chunk);
      total += chunk.length;
      activity.push(chunk, sampleRate);
      const { floorDbfs, speechMs, trailingSilenceMs } = activity.stats();
      // The meters follow the voice, not the input volume: zero is the room's background.
      cb.onLevel?.(AUDIO.meterFloorDbfs + Math.max(0, rmsDbfs(chunk) - floorDbfs));
      if (stopped) return;
      const tooLong = total / sampleRate >= maxSeconds;
      const dead = !activity.hasSignal && activity.totalMs >= AUDIO.noSignalMs;
      const done = handsFree && speechMs >= AUDIO.minSpeechMs && trailingSilenceMs >= silenceMs;
      if (tooLong || dead || done) {
        stopped = true;
        cb.onAutoStop?.();
      }
    };
    source.connect(node);
    // The node must reach the destination to be pulled; it outputs silence.
    node.connect(this.ctx.destination);
    return { device: input.label, missing: input.missing };
  }

  get active(): boolean {
    return this.ctx !== null;
  }

  async stop(): Promise<Recording> {
    this.stream?.getTracks().forEach((t) => t.stop());
    await this.ctx?.close();
    this.ctx = null;
    this.stream = null;
    const captured = await resample(concatChunks(this.chunks), this.inputRate, AUDIO.targetSampleRate);
    this.chunks = [];
    const { speechMs, audibleMs } = this.activity.stats();
    const heard: Heard =
      this.activity.totalMs < AUDIO.minJudgedMs
        ? "too_short"
        : !this.activity.hasSignal
          ? "no_signal"
          : Math.max(speechMs, audibleMs) >= AUDIO.minHeardMs
            ? "speech"
            : "nothing";
    // Only a voice is amplified: a recording of the room alone must stay as quiet as it is.
    const samples =
      heard === "speech" ? normalizePeak(captured, AUDIO.normalizePeak, AUDIO.maxGainDb) : captured;
    return {
      wav: new Blob([encodeWav(samples, AUDIO.targetSampleRate)], { type: "audio/wav" }),
      samples,
      sampleRate: AUDIO.targetSampleRate,
      heard,
      device: this.device,
      inputPeakDbfs: peakDbfs(captured),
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
