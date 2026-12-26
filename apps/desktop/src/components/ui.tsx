// Core UI kit. Colors, radii and fonts come from the tokens in src/index.css.
import {
  type AnchorHTMLAttributes,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
  createContext,
  useContext,
  useId,
} from "react";
import { CheckIcon, ChevronDownIcon, InfoIcon, WarningIcon } from "./icons";
import { TAB_STOP } from "../lib/a11y";

/* ---------------------------------------------------------------- Button */

export type ButtonVariant = "primary" | "secondary" | "soft" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "lg";

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary: "bg-brand-gradient text-on-brand hover:bg-brand-gradient-hover",
  secondary: "border border-line-strong bg-surface text-ink hover:bg-sunken",
  soft: "bg-brand-soft text-brand-ink hover:bg-sunken",
  ghost: "text-ink-2 hover:bg-sunken hover:text-ink",
  danger: "bg-danger text-on-brand hover:bg-danger-hover",
};

const BUTTON_SIZES: Record<ButtonSize, string> = {
  sm: "min-h-9 px-3 text-sm",
  md: "min-h-11 px-4 text-[0.9375rem]",
  lg: "min-h-12 px-5 text-base",
};

const ICON_BUTTON_SIZES: Record<ButtonSize, string> = {
  sm: "size-9",
  md: "size-11",
  lg: "size-12",
};

const BUTTON_BASE =
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-control font-medium transition-colors select-none disabled:cursor-not-allowed disabled:opacity-50";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Shown before the label. */
  icon?: ReactNode;
  ref?: Ref<HTMLButtonElement>;
}

export function Button({
  variant = "secondary",
  size = "md",
  icon,
  className = "",
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      type="button"
      tabIndex={TAB_STOP}
      className={`${BUTTON_BASE} ${BUTTON_SIZES[size]} ${BUTTON_VARIANTS[variant]} ${className}`}
      {...props}
    >
      {icon}
      {children}
    </button>
  );
}

/** A link that looks like a button (navigation, not an action). */
export function ButtonLink({
  variant = "secondary",
  size = "md",
  icon,
  className = "",
  children,
  ...props
}: AnchorHTMLAttributes<HTMLAnchorElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: ReactNode;
}) {
  return (
    <a
      tabIndex={TAB_STOP}
      className={`${BUTTON_BASE} ${BUTTON_SIZES[size]} ${BUTTON_VARIANTS[variant]} ${className}`}
      {...props}
    >
      {icon}
      {children}
    </a>
  );
}

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> {
  /** Accessible name (also the tooltip): an icon-only button always needs one. */
  label: string;
  icon: ReactNode;
  variant?: ButtonVariant;
  size?: ButtonSize;
  ref?: Ref<HTMLButtonElement>;
}

export function IconButton({
  label,
  icon,
  variant = "ghost",
  size = "md",
  className = "",
  ...props
}: IconButtonProps) {
  return (
    <button
      type="button"
      tabIndex={TAB_STOP}
      aria-label={label}
      title={label}
      className={`${BUTTON_BASE} ${ICON_BUTTON_SIZES[size]} ${BUTTON_VARIANTS[variant]} ${className}`}
      {...props}
    >
      {icon}
    </button>
  );
}

/* ---------------------------------------------------------------- Feedback */

export function Spinner({ label, className = "" }: { label?: string; className?: string }) {
  return (
    <span role="status" className={`inline-flex items-center gap-2 text-sm text-ink-2 ${className}`}>
      <span
        aria-hidden="true"
        className="size-4 animate-spin rounded-full border-2 border-line border-t-brand"
      />
      {label ?? <span className="sr-only">Caricamento</span>}
    </span>
  );
}

export type NoticeTone = "info" | "success" | "warn" | "error";

const NOTICE_TONES: Record<NoticeTone, string> = {
  info: "bg-brand-soft text-brand-ink",
  success: "bg-good-soft text-good-ink",
  warn: "bg-near-soft text-near-ink",
  error: "bg-off-soft text-off-ink",
};

/** Inline message. Errors and warnings interrupt a screen reader, the others wait their turn. */
export function Notice({
  tone = "info",
  children,
  className = "",
}: {
  tone?: NoticeTone;
  children: ReactNode;
  className?: string;
}) {
  const Icon = tone === "success" ? CheckIcon : tone === "info" ? InfoIcon : WarningIcon;
  return (
    <div
      role={tone === "error" || tone === "warn" ? "alert" : "status"}
      className={`flex gap-3 rounded-control px-4 py-3 text-[0.9375rem] leading-snug ${NOTICE_TONES[tone]} ${className}`}
    >
      <Icon className="mt-0.5 shrink-0" size={18} />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

const SKELETON_RADII = {
  control: "rounded-control",
  card: "rounded-card",
  stage: "rounded-stage",
} as const;

/** Placeholder block while content loads. Size it with `className` (height, width). */
export function Skeleton({
  radius = "control",
  className = "",
}: {
  radius?: keyof typeof SKELETON_RADII;
  className?: string;
}) {
  return (
    <div aria-hidden="true" className={`animate-pulse bg-sunken ${SKELETON_RADII[radius]} ${className}`} />
  );
}

export function EmptyState({
  icon,
  title,
  children,
  action,
}: {
  icon?: ReactNode;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-card border border-dashed border-line-strong px-6 py-10 text-center">
      {icon && (
        <span className="flex size-14 items-center justify-center rounded-full bg-brand-soft text-brand-ink">
          {icon}
        </span>
      )}
      <h2 className="font-display text-xl font-semibold">{title}</h2>
      {children && <div className="max-w-prose text-[0.9375rem] text-ink-2">{children}</div>}
      {action}
    </div>
  );
}

/* ---------------------------------------------------------------- Layout */

export function Card({
  title,
  actions,
  children,
  className = "",
}: {
  title?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const headingId = useId();
  return (
    <section
      aria-labelledby={title ? headingId : undefined}
      className={`rounded-card border border-line bg-surface p-5 md:p-6 ${className}`}
    >
      {(title || actions) && (
        <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
          {title && (
            <h2 id={headingId} className="font-display text-lg font-semibold">
              {title}
            </h2>
          )}
          {actions}
        </header>
      )}
      {children}
    </section>
  );
}

/** Screen heading: every screen renders exactly one. */
export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        <h1 className="font-display text-2xl font-bold tracking-tight md:text-3xl">{title}</h1>
        {description && <p className="mt-1 max-w-prose text-[0.9375rem] text-ink-2">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

/** Content the user opens on demand (native <details>: keyboard and screen readers know it). */
export function Disclosure({
  summary,
  children,
  defaultOpen = false,
  className = "",
}: {
  summary: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
  className?: string;
}) {
  return (
    <details open={defaultOpen} className={`group rounded-control border border-line ${className}`}>
      <summary
        tabIndex={TAB_STOP}
        className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-control px-3.5 py-2 text-[0.9375rem] font-medium [&::-webkit-details-marker]:hidden"
      >
        <span className="min-w-0">{summary}</span>
        <ChevronDownIcon
          size={18}
          className="shrink-0 text-ink-2 transition-transform group-open:rotate-180"
        />
      </summary>
      <div className="border-t border-line px-3.5 py-3.5">{children}</div>
    </details>
  );
}

/** A figure with its caption: the tiles of a summary row. */
export function Stat({
  label,
  value,
  hint,
  className = "",
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  className?: string;
}) {
  return (
    <div className={`rounded-card border border-line bg-surface px-4 py-3.5 ${className}`}>
      <dt className="text-sm text-ink-2">{label}</dt>
      <dd className="mt-1 font-display text-2xl leading-tight font-bold tabular-nums">{value}</dd>
      {hint && <dd className="mt-0.5 text-xs text-ink-3">{hint}</dd>}
    </div>
  );
}

/* ---------------------------------------------------------------- Choices */

export interface SegmentedProps<T extends string | number> {
  /** Accessible name of the group. */
  label: string;
  value: T;
  options: readonly (readonly [value: T, text: string])[];
  onChange: (value: T) => void;
  size?: "sm" | "md";
  className?: string;
}

/** A small set of exclusive options, with radio-group semantics and arrow-key navigation. */
export function Segmented<T extends string | number>({
  label,
  value,
  options,
  onChange,
  size = "sm",
  className = "",
}: SegmentedProps<T>) {
  const move = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const step =
      e.key === "ArrowRight" || e.key === "ArrowDown"
        ? 1
        : e.key === "ArrowLeft" || e.key === "ArrowUp"
          ? -1
          : 0;
    if (step === 0) return;
    e.preventDefault();
    const next = (index + step + options.length) % options.length;
    const option = options[next];
    if (!option) return;
    onChange(option[0]);
    const radios = e.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="radio"]');
    radios?.[next]?.focus();
  };

  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={`inline-flex rounded-control bg-sunken p-1 ${className}`}
    >
      {options.map(([v, text], i) => {
        const checked = v === value;
        return (
          <button
            key={String(v)}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={checked ? 0 : -1}
            onClick={() => onChange(v)}
            onKeyDown={(e) => move(e, i)}
            className={`rounded-[0.5rem] px-2.5 font-medium transition-colors sm:px-3 ${size === "sm" ? "min-h-8 text-sm" : "min-h-10 text-[0.9375rem]"} ${
              checked ? "bg-surface text-ink shadow-sm" : "text-ink-2 hover:text-ink"
            }`}
          >
            {text}
          </button>
        );
      })}
    </div>
  );
}

/** A toggle in a row of filters. */
export function Chip({
  active,
  children,
  className = "",
  ...props
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "aria-pressed"> & { active: boolean }) {
  return (
    <button
      type="button"
      tabIndex={TAB_STOP}
      aria-pressed={active}
      className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition-colors ${
        active
          ? "border-transparent bg-brand-gradient bg-origin-border text-on-brand"
          : "border-line-strong bg-surface text-ink-2 hover:bg-sunken hover:text-ink"
      } ${className}`}
      {...props}
    >
      {active && <CheckIcon size={14} />}
      {children}
    </button>
  );
}

export type TagTone = "neutral" | "brand" | "good";

const TAG_TONES: Record<TagTone, string> = {
  neutral: "bg-sunken text-ink-2",
  brand: "bg-brand-soft text-brand-ink",
  good: "bg-good-soft text-good-ink",
};

/** A static label (not interactive). */
export function Tag({
  children,
  tone = "neutral",
  className = "",
}: {
  children: ReactNode;
  tone?: TagTone;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${TAG_TONES[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded-md border border-line-strong bg-sunken px-1.5 py-0.5 font-sans text-xs font-medium text-ink">
      {children}
    </kbd>
  );
}

/* ---------------------------------------------------------------- Forms */

const FieldContext = createContext<{ id: string; hintId: string | undefined } | null>(null);

/** Label + control (+ hint). The Input / Select / Textarea inside pick up the ids themselves. */
export function Field({
  label,
  hint,
  children,
  className = "",
}: {
  label: string;
  hint?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const id = useId();
  const hintId = useId();
  return (
    <div className={`space-y-1.5 ${className}`}>
      <label htmlFor={id} className="block text-sm font-medium text-ink">
        {label}
      </label>
      <FieldContext.Provider value={{ id, hintId: hint ? hintId : undefined }}>
        {children}
      </FieldContext.Provider>
      {hint && (
        <p id={hintId} className="text-sm text-ink-3">
          {hint}
        </p>
      )}
    </div>
  );
}

const CONTROL =
  "w-full rounded-control border border-line-strong bg-surface px-3 text-[0.9375rem] text-ink placeholder:text-ink-3 disabled:opacity-50";

function useFieldProps(id: string | undefined, describedBy: string | undefined) {
  const field = useContext(FieldContext);
  return { id: id ?? field?.id, "aria-describedby": describedBy ?? field?.hintId };
}

export function Input({ className = "", id, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  const field = useFieldProps(id, props["aria-describedby"]);
  return <input className={`${CONTROL} min-h-11 ${className}`} {...props} {...field} />;
}

export function Select({ className = "", id, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  const field = useFieldProps(id, props["aria-describedby"]);
  // appearance-none plus our own chevron: WebKit ignores height and border on a native menu.
  return (
    <span className={`relative block ${className}`}>
      <select className={`${CONTROL} min-h-11 appearance-none pr-10`} {...props} {...field} />
      <ChevronDownIcon
        size={18}
        className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-ink-2"
      />
    </span>
  );
}

export function Textarea({
  className = "",
  id,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const field = useFieldProps(id, props["aria-describedby"]);
  return <textarea className={`${CONTROL} py-2.5 leading-snug ${className}`} {...props} {...field} />;
}
