// Connection to the local engine: port and token come from the Tauri shell (PRD §2.2).
import { invoke, isTauri } from "@tauri-apps/api/core";

export type EngineStatus =
  // first_run: the packaged app is installing the engine's environment (minutes, needs the network).
  | { state: "starting"; first_run?: boolean }
  | { state: "ready"; port: number; token: string }
  | { state: "failed"; message: string };

export interface EngineConnection {
  baseUrl: string;
  token: string;
}

/** Outside Tauri (plain browser on `pnpm dev`) the engine is given as ?port=…&token=…. */
function statusFromUrl(search: string): EngineStatus {
  const q = new URLSearchParams(search);
  const port = Number(q.get("port"));
  const token = q.get("token");
  if (Number.isInteger(port) && port > 0 && token) return { state: "ready", port, token };
  return {
    state: "failed",
    message: "Fuori da Tauri: avvia `make engine` e apri questa pagina con ?port=…&token=…",
  };
}

export async function engineStatus(waitMs: number): Promise<EngineStatus> {
  if (!isTauri()) return statusFromUrl(window.location.search);
  return invoke<EngineStatus>("engine_status", { waitMs });
}

export async function restartEngine(): Promise<void> {
  if (isTauri()) await invoke("restart_engine");
}

export function connectionOf(status: EngineStatus): EngineConnection | null {
  return status.state === "ready"
    ? { baseUrl: `http://127.0.0.1:${status.port}`, token: status.token }
    : null;
}
