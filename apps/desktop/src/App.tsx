import type { ComponentStatus } from "@accentforge/contracts";
import { useContext, useEffect, useMemo, useState } from "react";
import { Button, Notice, Spinner } from "./components/ui";
import { ENGINE } from "./config";
import { DrillScreen } from "./features/drill/DrillScreen";
import { SettingsScreen } from "./features/settings/SettingsScreen";
import { makeApi } from "./lib/api";
import { ApiContext } from "./lib/apiContext";
import { type EngineConnection, connectionOf, engineStatus, restartEngine } from "./lib/engine";
import { componentLabel, drillReady } from "./lib/text";

type Tab = "drill" | "settings";

/** Waits for the Tauri shell to report the engine's port and token. */
function useEngine() {
  const [conn, setConn] = useState<EngineConnection | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      while (!cancelled) {
        const status = await engineStatus(ENGINE.statusWaitMs);
        if (cancelled) return;
        if (status.state === "failed") return setFailure(status.message);
        const c = connectionOf(status);
        if (c) return setConn(c);
      }
    })().catch((e: unknown) => !cancelled && setFailure(String(e)));
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const retry = async () => {
    setFailure(null);
    setConn(null);
    await restartEngine();
    setAttempt((n) => n + 1);
  };
  return { conn, failure, retry };
}

export default function App() {
  const { conn, failure, retry } = useEngine();
  const api = useMemo(() => (conn ? makeApi(conn) : null), [conn]);

  if (failure) {
    return (
      <Centered>
        <Notice tone="error">
          <p className="font-medium">Il motore locale non è partito.</p>
          <p className="mt-1 font-mono text-xs">{failure}</p>
        </Notice>
        <Button variant="primary" onClick={() => void retry()}>
          Riprova
        </Button>
      </Centered>
    );
  }
  if (!api) {
    return (
      <Centered>
        <Spinner label="Avvio del motore locale…" />
      </Centered>
    );
  }
  return (
    <ApiContext.Provider value={api}>
      <Shell />
    </ApiContext.Provider>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="flex h-full flex-col items-center justify-center gap-4 p-8">{children}</div>;
}

function Shell() {
  const [tab, setTab] = useState<Tab>("drill");
  const components = useModelStatus();
  const ready = components !== null && drillReady(components);

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-6 border-b border-stone-200 bg-white/80 px-6 py-3 backdrop-blur">
        <h1 className="text-lg font-semibold tracking-tight">AccentForge</h1>
        <nav className="flex gap-1">
          {(
            [
              ["drill", "Drill"],
              ["settings", "Impostazioni"],
            ] as const
          ).map(([id, label]) => (
            <Button key={id} variant={tab === id ? "primary" : "ghost"} onClick={() => setTab(id)}>
              {label}
            </Button>
          ))}
        </nav>
        <div className="ml-auto">{components && !ready && <ModelBanner components={components} />}</div>
      </header>
      <main className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-4xl p-6">
          {tab === "drill" ? <DrillScreen modelsReady={ready} /> : <SettingsScreen />}
        </div>
      </main>
    </div>
  );
}

/** Polls /health while the models load (PRD §2.2). */
function useModelStatus(): ComponentStatus[] | null {
  const api = useContext(ApiContext);
  const [components, setComponents] = useState<ComponentStatus[] | null>(null);
  useEffect(() => {
    if (!api) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;
    const poll = async () => {
      try {
        const h = await api.health();
        if (cancelled) return;
        setComponents(h.components);
        if (h.components.every((c) => c.status === "ready" || c.status === "error")) return;
      } catch {
        // engine busy or restarting: try again
      }
      timer = setTimeout(() => void poll(), ENGINE.healthPollMs);
    };
    void poll();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [api]);
  return components;
}

function ModelBanner({ components }: { components: ComponentStatus[] }) {
  const pending = components.filter((c) => c.status !== "ready");
  const failed = pending.filter((c) => c.status === "error" || c.status === "not_downloaded");
  if (failed.length > 0) {
    return (
      <span className="text-sm text-rose-700">
        Modello non disponibile: {failed.map(componentLabel).join(", ")}
      </span>
    );
  }
  return <Spinner label={`Caricamento modelli: ${pending.map(componentLabel).join(", ")}…`} />;
}
