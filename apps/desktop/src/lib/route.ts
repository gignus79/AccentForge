// Tiny hash router ("#/impostazioni"): the query string stays free for ?port=…&token=… in the
// browser, and the Tauri WebView needs no server-side routing.
import { useSyncExternalStore } from "react";

export function pathOfHash(hash: string): string {
  return hash.replace(/^#\/?/, "").replace(/\/+$/, "");
}

function subscribe(listener: () => void): () => void {
  window.addEventListener("hashchange", listener);
  return () => window.removeEventListener("hashchange", listener);
}

/** The current path, without the leading "#/". */
export function useHashPath(): string {
  return useSyncExternalStore(subscribe, () => pathOfHash(window.location.hash));
}

export function hrefFor(path: string): string {
  return `#/${path}`;
}

export function navigate(path: string): void {
  window.location.hash = `/${path}`;
}
