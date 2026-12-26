import type { ComponentStatus } from "@accentforge/contracts";
import { type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Brand, BrandMark } from "./components/BrandMark";
import { MoonIcon, SunIcon, WarningIcon } from "./components/icons";
import { StatusProvider } from "./components/status";
import { Button, ButtonLink, IconButton, Notice, Spinner } from "./components/ui";
import { ENGINE } from "./config";
import { ModelsSetup } from "./features/models/ModelsSetup";
import { TAB_STOP } from "./lib/a11y";
import { makeApi } from "./lib/api";
import { ApiContext, useApi } from "./lib/apiContext";
import { type EngineConnection, connectionOf, engineStatus, restartEngine } from "./lib/engine";
import { setHasApiKey, useHasApiKey } from "./lib/keyStatus";
import { hrefFor, useHashPath } from "./lib/route";
import { componentLabel, componentReady, drillReady } from "./lib/text";
import { setThemeMode, useResolvedTheme } from "./lib/theme";
import { HOME_PATH, SCREENS, type ScreenId, screenForPath } from "./screens";

const APP_NAME = "AccentForge";

/** Waits for the Tauri shell to report the engine's port and token. */
function useEngine() {
  const [conn, setConn] = useState<EngineConnection | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [installing, setInstalling] = useState(false);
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
        setInstalling(status.state === "starting" && status.first_run === true);
      }
    })().catch((e: unknown) => !cancelled && setFailure(String(e)));
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const retry = async () => {
    setFailure(null);
    setConn(null);
    setInstalling(false);
    await restartEngine();
    setAttempt((n) => n + 1);
  };
  return { conn, failure, installing, retry };
}

export default function App() {
  const { conn, failure, installing, retry } = useEngine();
  const api = useMemo(() => (conn ? makeApi(conn) : null), [conn]);

  if (failure) {
    return (
      <StartUp title="Il motore locale non è partito">
        <Notice tone="error" className="w-full text-left">
          <p>AccentForge valuta la pronuncia con un motore che gira su questo Mac. Non ha risposto:</p>
          <p className="mt-2 font-mono text-xs break-words">{failure}</p>
        </Notice>
        <Button variant="primary" onClick={() => void retry()}>
          Riprova
        </Button>
      </StartUp>
    );
  }
  if (!api) {
    return installing ? (
      <StartUp title="Preparo AccentForge">
        <Spinner label="Installo il motore locale…" />
        <p className="text-sm text-ink-2">
          Succede solo la prima volta: scarico Python e i componenti del motore. Servono la rete e qualche
          minuto, poi l'app parte da sola.
        </p>
      </StartUp>
    ) : (
      <StartUp title="Avvio in corso">
        <Spinner label="Avvio del motore locale…" />
      </StartUp>
    );
  }
  return (
    <ApiContext.Provider value={api}>
      <StatusProvider>
        <Shell />
      </StatusProvider>
    </ApiContext.Provider>
  );
}

/** Full-window state shown before the shell exists (engine starting or failed). */
function StartUp({ title, children }: { title: string; children: ReactNode }) {
  useEffect(() => {
    document.title = APP_NAME;
  }, []);
  return (
    <main className="flex h-full flex-col items-center justify-center p-6">
      <div className="flex w-full max-w-md flex-col items-center gap-5 text-center">
        <BrandMark size={56} />
        <h1 className="font-display text-2xl font-bold tracking-tight">{title}</h1>
        {children}
      </div>
    </main>
  );
}

/** Screens that already say what the key is for and where to add it. */
const KEY_REMINDER_OFF: readonly string[] = ["settings", "conversation"] satisfies readonly ScreenId[];

function Shell() {
  const api = useApi();
  const screen = screenForPath(useHashPath());
  const { components, refresh } = useModelStatus();
  const modelsReady = components !== null && drillReady(components);
  const main = useRef<HTMLElement>(null);
  const shown = useRef(screen.id);
  const Screen = screen.component;

  useEffect(() => {
    document.title = `${screen.label} – ${APP_NAME}`;
    if (shown.current === screen.id) return;
    shown.current = screen.id;
    // Navigation: the new screen is read from its top, and Tab continues from there.
    main.current?.scrollTo({ top: 0 });
    main.current?.focus();
  }, [screen.id, screen.label]);

  useEffect(() => {
    api
      .settings()
      .then((r) => setHasApiKey(r.has_api_key))
      .catch(() => undefined); // no answer: no reminder, the screens report their own errors
  }, [api]);

  const status = components && !modelsReady ? <ModelStatus components={components} /> : null;
  const onHome = screen.path === HOME_PATH;

  return (
    <div className="flex h-full flex-col-reverse md:flex-row">
      <a
        className="skip-link"
        href="#contenuto"
        tabIndex={TAB_STOP}
        onClick={(e) => {
          e.preventDefault(); // the hash is the router's: move focus without touching it
          main.current?.focus();
        }}
      >
        Vai al contenuto
      </a>

      {/* One navigation: a tab bar under the content on narrow windows, a side bar from md. */}
      <nav
        aria-label="Sezioni"
        className="z-10 shrink-0 border-t border-line bg-surface md:flex md:w-28 md:flex-col md:border-t-0 md:border-r lg:w-60"
      >
        <div className="hidden pt-6 pb-5 md:flex md:justify-center lg:justify-start lg:px-5">
          <HomeLink current={onHome}>
            <Brand size={32} nameClassName="md:max-lg:sr-only" />
          </HomeLink>
        </div>
        <ul className="flex md:flex-col md:gap-1 md:px-1.5 lg:px-3">
          {SCREENS.map((s) => {
            const active = s.id === screen.id;
            const Icon = s.icon;
            return (
              <li key={s.id} className={`min-w-0 flex-1 md:flex-none ${s.inTabBar ? "" : "hidden md:block"}`}>
                <a
                  href={hrefFor(s.path)}
                  tabIndex={TAB_STOP}
                  aria-current={active ? "page" : undefined}
                  className={`flex flex-col items-center gap-1 px-1 py-2 text-xs md:rounded-control md:py-2.5 lg:flex-row lg:gap-3 lg:px-3 lg:text-[0.9375rem] ${
                    active
                      ? "font-semibold text-brand-ink md:bg-brand-soft"
                      : "font-medium text-ink-2 hover:text-ink md:hover:bg-sunken"
                  }`}
                >
                  <span
                    className={`flex h-7 w-14 items-center justify-center rounded-full md:h-6 md:w-6 ${
                      active ? "bg-brand-soft md:bg-transparent" : ""
                    }`}
                  >
                    <Icon size={22} />
                  </span>
                  <span className="max-w-full truncate">{s.label}</span>
                </a>
              </li>
            );
          })}
        </ul>
        <div className="mt-auto hidden flex-col items-center gap-3 p-3 md:flex lg:flex-row lg:justify-between lg:px-4">
          <div className="min-w-0">{status}</div>
          <ThemeToggle />
        </div>
      </nav>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between gap-3 border-b border-line bg-surface py-2 pr-2 pl-4 md:hidden">
          <HomeLink current={onHome}>
            <Brand size={28} />
          </HomeLink>
          <div className="flex min-w-0 items-center gap-2">
            {status}
            <ThemeToggle />
          </div>
        </header>
        <main
          id="contenuto"
          ref={main}
          tabIndex={-1}
          className="min-h-0 flex-1 overflow-y-auto scroll-smooth outline-none"
        >
          <div className="mx-auto w-full max-w-5xl px-4 py-6 md:px-8 md:py-8">
            {components && <ModelsSetup components={components} onStarted={refresh} />}
            {!KEY_REMINDER_OFF.includes(screen.id) && <ApiKeyReminder />}
            <Screen modelsReady={modelsReady} asrReady={componentReady(components, "asr")} />
          </div>
        </main>
      </div>
    </div>
  );
}

/** The logo, wherever it is shown, leads to the home. */
function HomeLink({ current, children }: { current: boolean; children: ReactNode }) {
  return (
    <a
      href={hrefFor(HOME_PATH)}
      tabIndex={TAB_STOP}
      aria-label={`${APP_NAME}, vai alla Home`}
      title="Vai alla Home"
      aria-current={current ? "page" : undefined}
      className="rounded-control"
    >
      {children}
    </a>
  );
}

/**
 * Shown while no API key is saved: without it the scores still work, but nothing on the screen
 * would otherwise tell why Claude's parts stay silent. It can be put away until the next launch.
 */
function ApiKeyReminder() {
  const hasKey = useHasApiKey();
  const [hidden, setHidden] = useState(false);
  if (hasKey !== false || hidden) return null;
  return (
    <div
      role="status"
      aria-label="Chiave API mancante"
      className="mb-6 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-control bg-near-soft px-4 py-3 text-[0.9375rem] leading-snug text-near-ink"
    >
      <WarningIcon size={18} className="shrink-0" />
      <p className="min-w-0 flex-1 basis-64">
        <strong className="font-semibold">Manca la chiave API di Claude.</strong> Punteggi e colori
        funzionano lo stesso; i consigli scritti, le frasi nuove e la conversazione si attivano quando
        la aggiungi.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <ButtonLink size="sm" href={hrefFor("impostazioni")}>
          Aggiungi la chiave
        </ButtonLink>
        <Button size="sm" variant="ghost" onClick={() => setHidden(true)}>
          Nascondi
        </Button>
      </div>
    </div>
  );
}

/** Quick switch between light and dark; "follow the system" is in the settings. */
function ThemeToggle() {
  const next = useResolvedTheme() === "dark" ? "light" : "dark";
  return (
    <IconButton
      label={next === "dark" ? "Passa al tema scuro" : "Passa al tema chiaro"}
      icon={next === "dark" ? <MoonIcon /> : <SunIcon />}
      onClick={() => setThemeMode(next)}
    />
  );
}

/**
 * Polls /health while the models load (PRD §2.2). Polling stops once every model is ready or
 * failed; `refresh` starts it again (after a download or a new attempt to load).
 */
function useModelStatus(): { components: ComponentStatus[] | null; refresh: () => void } {
  const api = useContext(ApiContext);
  const [components, setComponents] = useState<ComponentStatus[] | null>(null);
  const [round, setRound] = useState(0);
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
  }, [api, round]);
  const refresh = useCallback(() => setRound((n) => n + 1), []);
  return { components, refresh };
}

/** Small, out of the way: which models are still loading, or which one is missing. */
function ModelStatus({ components }: { components: ComponentStatus[] }) {
  const pending = components.filter((c) => c.status !== "ready");
  const failed = pending.filter((c) => c.status === "error" || c.status === "not_downloaded");
  const names = (failed.length > 0 ? failed : pending).map(componentLabel).join(", ");
  const layout = "flex items-center gap-2 text-xs md:flex-col md:text-center lg:flex-row lg:text-left";

  if (failed.length > 0) {
    return (
      <p role="status" title={names} className={`${layout} font-medium text-off-ink`}>
        <WarningIcon size={16} className="shrink-0" />
        <span>
          Modello non disponibile<span className="md:max-lg:sr-only">: {names}</span>
        </span>
      </p>
    );
  }
  return (
    <p role="status" title={names} className={`${layout} text-ink-2`}>
      <span
        aria-hidden="true"
        className="size-3.5 shrink-0 animate-spin rounded-full border-2 border-line border-t-brand"
      />
      <span>
        Carico i modelli<span className="sr-only">: {names}</span>…
      </span>
    </p>
  );
}
