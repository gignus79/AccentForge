// AudioWorklet: copies the microphone's mono input to the main thread, chunk by chunk.
// Runs in the AudioWorkletGlobalScope, whose types are not in TypeScript's DOM lib.

declare const sampleRate: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, ctor: new () => AudioWorkletProcessor): void;

/** About 64 ms at 48 kHz: small enough for a responsive level meter and silence detection. */
const CHUNK_FRAMES = 3072;

class RecorderProcessor extends AudioWorkletProcessor {
  private buf = new Float32Array(CHUNK_FRAMES);
  private n = 0;

  process(inputs: Float32Array[][]): boolean {
    const channel = inputs[0]?.[0];
    if (channel) {
      for (const x of channel) {
        this.buf[this.n++] = x;
        if (this.n === CHUNK_FRAMES) {
          this.port.postMessage({ chunk: this.buf, sampleRate }, [this.buf.buffer]);
          this.buf = new Float32Array(CHUNK_FRAMES);
          this.n = 0;
        }
      }
    }
    return true;
  }
}

registerProcessor("accentforge-recorder", RecorderProcessor);
