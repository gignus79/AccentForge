// Which microphone records: the system's default input unless the user picks one in the settings
// (an external audio interface, a USB microphone). The choice is stored in localStorage, with the
// device's name: an id only means something to this WebView, and the name finds the device again
// when the WebView renews its ids. The engine's `microphone_device_id` setting is left alone.
import { useSyncExternalStore } from "react";
import { UI } from "../config";

export interface MicChoice {
  deviceId: string;
  /** Name shown to the user, and the way to find the device again if its id changes. */
  label: string;
}

/** A microphone the user can pick. */
export interface Microphone {
  deviceId: string;
  label: string;
}

export function parseMicChoice(raw: string | null): MicChoice | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== "object" || value === null) return null;
    const { deviceId, label } = value as Record<string, unknown>;
    return typeof deviceId === "string" && deviceId !== "" && typeof label === "string"
      ? { deviceId, label }
      : null;
  } catch {
    return null;
  }
}

const listeners = new Set<() => void>();
let choice: MicChoice | null = null;

/** Call once before the first render. */
export function initMicChoice(): void {
  try {
    choice = parseMicChoice(window.localStorage.getItem(UI.micStorageKey));
  } catch {
    choice = null; // storage unavailable: the system's default input
  }
}

export function getMicChoice(): MicChoice | null {
  return choice;
}

/** `null` goes back to the system's default input. */
export function setMicChoice(next: MicChoice | null): void {
  choice = next;
  try {
    if (next) window.localStorage.setItem(UI.micStorageKey, JSON.stringify(next));
    else window.localStorage.removeItem(UI.micStorageKey);
  } catch {
    // storage unavailable: the choice lasts for this session only
  }
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useMicChoice(): MicChoice | null {
  return useSyncExternalStore(subscribe, getMicChoice);
}

/** Entries some browsers add for "whatever the system uses": the app has its own. */
const ALIASES = new Set(["default", "communications"]);

/**
 * The microphones connected now. Browsers name them only after the user allowed the microphone
 * once: before that the list is empty, and `requestMicrophoneAccess` asks.
 */
export async function listMicrophones(): Promise<Microphone[]> {
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices
    .filter((d) => d.kind === "audioinput" && d.deviceId !== "" && d.label !== "" && !ALIASES.has(d.deviceId))
    .map((d) => ({ deviceId: d.deviceId, label: d.label }));
}

function close(stream: MediaStream): void {
  stream.getTracks().forEach((t) => t.stop());
}

/** Opens the microphone for a moment so that macOS asks for the permission and names the inputs. */
export async function requestMicrophoneAccess(): Promise<void> {
  close(await navigator.mediaDevices.getUserMedia({ audio: true }));
}

/** Raw signal: echo cancellation, noise suppression and automatic gain would distort the phonemes. */
const RAW = {
  channelCount: 1,
  echoCancellation: false,
  noiseSuppression: false,
  autoGainControl: false,
} as const;

function deviceGone(error: unknown): boolean {
  const name = (error as { name?: unknown } | null)?.name;
  return name === "OverconstrainedError" || name === "NotFoundError";
}

export interface OpenMicrophone {
  stream: MediaStream;
  /** Name of the input in use; empty when the browser does not tell. */
  label: string;
  /** Name of the chosen input when it is not connected and the default one was opened instead. */
  missing: string | null;
}

/**
 * Opens the chosen microphone, or the system's default input when none is chosen or the chosen
 * one is not connected. Throws when the microphone cannot be used at all (no permission).
 */
export async function openMicrophone(): Promise<OpenMicrophone> {
  const media = navigator.mediaDevices;
  const chosen = getMicChoice();
  const exact = (deviceId: string) => media.getUserMedia({ audio: { ...RAW, deviceId: { exact: deviceId } } });
  const labelOf = (stream: MediaStream) => stream.getAudioTracks()[0]?.label ?? "";

  if (chosen) {
    try {
      const stream = await exact(chosen.deviceId);
      return { stream, label: labelOf(stream) || chosen.label, missing: null };
    } catch (error) {
      if (!deviceGone(error)) throw error;
    }
  }
  const fallback = await media.getUserMedia({ audio: RAW });
  if (!chosen) return { stream: fallback, label: labelOf(fallback), missing: null };

  // The stored id may be stale (browsers can renew them): look the device up by its name.
  const renamed = (await listMicrophones().catch(() => [])).find((m) => m.label === chosen.label);
  if (renamed && renamed.deviceId !== chosen.deviceId) {
    try {
      const stream = await exact(renamed.deviceId);
      close(fallback);
      setMicChoice(renamed);
      return { stream, label: renamed.label, missing: null };
    } catch {
      // keep the default input
    }
  }
  return { stream: fallback, label: labelOf(fallback), missing: chosen.label };
}
