// Plays the partner's voice: short WAV clips, one per sentence, in the order they arrive.
// Web Audio instead of <audio>: WebKit lets a clip start without a new click only on an
// AudioContext that was unlocked by an earlier one.

export class ClipPlayer {
  private ctx: AudioContext | null = null;
  private queue: ArrayBuffer[] = [];
  private current: AudioBufferSourceNode | null = null;
  private busy = false;
  private generation = 0;
  private listeners = new Set<(speaking: boolean) => void>();

  /** Call inside a click or key handler, before the first clip is expected. */
  unlock(): void {
    this.ctx ??= new AudioContext();
    if (this.ctx.state === "suspended") void this.ctx.resume();
  }

  get speaking(): boolean {
    return this.busy;
  }

  subscribe(listener: (speaking: boolean) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  enqueue(wav: ArrayBuffer): void {
    this.queue.push(wav);
    if (!this.busy) void this.drain();
  }

  /** Silence now: drops what is playing and what is waiting. */
  stop(): void {
    this.generation += 1;
    this.queue = [];
    const node = this.current;
    this.current = null;
    if (node) {
      node.onended = null;
      try {
        node.stop();
      } catch {
        // already stopped
      }
    }
    this.setBusy(false);
  }

  dispose(): void {
    this.stop();
    void this.ctx?.close();
    this.ctx = null;
  }

  private setBusy(busy: boolean): void {
    if (this.busy === busy) return;
    this.busy = busy;
    this.listeners.forEach((l) => l(busy));
  }

  private async drain(): Promise<void> {
    const ctx = this.ctx;
    // Never unlocked (no click yet), or closed: the text is on screen, the voice is skipped.
    if (!ctx || ctx.state === "closed") {
      this.queue = [];
      return;
    }
    const generation = this.generation;
    this.setBusy(true);
    while (this.queue.length > 0 && generation === this.generation) {
      // Still locked (no click reached unlock()): a clip started now would never end.
      if (ctx.state !== "running") {
        this.queue = [];
        break;
      }
      const wav = this.queue.shift();
      if (!wav) break;
      let buffer: AudioBuffer;
      try {
        buffer = await ctx.decodeAudioData(wav.slice(0));
      } catch {
        continue; // one unreadable clip does not stop the others
      }
      if (generation !== this.generation) return;
      await new Promise<void>((resolve) => {
        const node = ctx.createBufferSource();
        node.buffer = buffer;
        node.connect(ctx.destination);
        node.onended = () => resolve();
        this.current = node;
        node.start();
      });
      if (generation !== this.generation) return;
      this.current = null;
    }
    if (generation === this.generation) this.setBusy(false);
  }
}

/** Bytes of a base64 string (the engine sends each clip base64-encoded inside a JSON event). */
export function base64ToBuffer(b64: string): ArrayBuffer {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}
