// App-wide status messages: every message is announced to screen readers through one polite
// live region; a message can also be shown for a few seconds as a toast.
import { type ReactNode, createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { UI } from "../config";
import { CheckIcon, InfoIcon, WarningIcon } from "./icons";

export type StatusTone = "info" | "success" | "error";

export interface StatusApi {
  /** Announce a message. `visible` also shows it as a toast (default: screen readers only). */
  announce: (message: string, options?: { tone?: StatusTone; visible?: boolean }) => void;
}

const StatusContext = createContext<StatusApi>({ announce: () => undefined });

export function useStatus(): StatusApi {
  return useContext(StatusContext);
}

interface Toast {
  id: number;
  message: string;
  tone: StatusTone;
}

const TOAST_TONES: Record<StatusTone, string> = {
  info: "bg-ink text-canvas",
  success: "bg-ink text-canvas",
  error: "bg-danger text-on-brand",
};

export function StatusProvider({ children }: { children: ReactNode }) {
  const [spoken, setSpoken] = useState({ id: 0, message: "" });
  const [toast, setToast] = useState<Toast | null>(null);

  const announce = useCallback<StatusApi["announce"]>((message, options) => {
    // A new object (and key) each time: the same text announced twice is read twice.
    setSpoken((prev) => ({ id: prev.id + 1, message }));
    if (options?.visible) {
      setToast((prev) => ({ id: (prev?.id ?? 0) + 1, message, tone: options.tone ?? "info" }));
    }
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), UI.toastMs);
    return () => clearTimeout(timer);
  }, [toast]);

  const api = useMemo(() => ({ announce }), [announce]);
  const ToastIcon = toast?.tone === "success" ? CheckIcon : toast?.tone === "error" ? WarningIcon : InfoIcon;

  return (
    <StatusContext.Provider value={api}>
      {children}
      <div role="status" aria-live="polite" className="sr-only" data-testid="live-region">
        <span key={spoken.id}>{spoken.message}</span>
      </div>
      {toast && (
        // The text was already announced above: the toast itself stays out of the a11y tree.
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-x-0 bottom-20 z-40 flex justify-center px-4 md:bottom-8"
        >
          <div
            key={toast.id}
            className={`flex animate-rise items-center gap-2 rounded-full px-4 py-2.5 text-sm font-medium shadow-pop ${TOAST_TONES[toast.tone]}`}
          >
            <ToastIcon size={16} />
            {toast.message}
          </div>
        </div>
      )}
    </StatusContext.Provider>
  );
}
