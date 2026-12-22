import { type ReactNode, useEffect, useId, useRef } from "react";
import { CrossIcon } from "./icons";
import { IconButton } from "./ui";

export interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  /** Fixed area under the scrolling content (e.g. the main action). */
  footer?: ReactNode;
}

/**
 * Side sheet on wide windows, bottom sheet on narrow ones (see dialog.sheet in index.css).
 * A native modal <dialog>: focus stays inside while it is open, Esc and a click on the backdrop
 * close it, and focus returns to the control that opened it.
 */
export function Drawer({ open, onClose, title, children, footer }: DrawerProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  }, [open]);

  return (
    <dialog
      ref={dialog}
      className="sheet"
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose(); // the backdrop belongs to the dialog element
      }}
    >
      <div className="flex h-full flex-col">
        <header className="flex items-center justify-between gap-3 border-b border-line py-3 pr-3 pl-5">
          <h2 id={titleId} className="font-display text-lg font-semibold">
            {title}
          </h2>
          <IconButton label="Chiudi" icon={<CrossIcon />} onClick={onClose} />
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <footer className="border-t border-line px-5 py-3">{footer}</footer>}
      </div>
    </dialog>
  );
}
