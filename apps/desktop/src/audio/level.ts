// Live input level, pushed from the recorder to the meters without re-rendering React:
// a meter subscribes and writes a CSS variable on its own element.

export class LevelSignal {
  private listeners = new Set<(dbfs: number) => void>();
  private current = -Infinity;

  get value(): number {
    return this.current;
  }

  set(dbfs: number): void {
    this.current = dbfs;
    this.listeners.forEach((l) => l(dbfs));
  }

  subscribe(listener: (dbfs: number) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

/** Position (0–1) of a dBFS level on a meter that starts at `floorDbfs` and ends at 0 dBFS. */
export function levelFraction(dbfs: number, floorDbfs: number): number {
  if (!Number.isFinite(dbfs) || floorDbfs >= 0) return 0;
  return Math.max(0, Math.min(1, (dbfs - floorDbfs) / -floorDbfs));
}

/** "0:07" for a duration in milliseconds. */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}
