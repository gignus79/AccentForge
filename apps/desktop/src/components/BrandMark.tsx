import { useId } from "react";

/** AccentForge mark: a voice waveform with an acute accent over its peak, on the brand gradient. */
export function BrandMark({ size = 32, className = "" }: { size?: number; className?: string }) {
  const gradient = useId();
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      aria-hidden="true"
      focusable="false"
      className={`shrink-0 ${className}`}
    >
      <defs>
        <linearGradient id={gradient} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" style={{ stopColor: "var(--af-brand-from)" }} />
          <stop offset="1" style={{ stopColor: "var(--af-brand-to)" }} />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill={`url(#${gradient})`} />
      <g fill="none" stroke="var(--af-on-brand)" strokeWidth="2.6" strokeLinecap="round">
        <path d="M7.5 18v3" />
        <path d="M11.75 15v9" />
        <path d="M16 12.5v14" />
        <path d="M20.25 15.5v8" />
        <path d="M24.5 18v3" />
        <path d="M15.6 8.4l3.4-3.2" />
      </g>
    </svg>
  );
}

/**
 * Mark + name, as shown in the navigation. `nameClassName` can hide the name where only the mark
 * fits (e.g. "md:max-lg:sr-only").
 */
export function Brand({ size = 32, nameClassName = "" }: { size?: number; nameClassName?: string }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <BrandMark size={size} />
      <span className={`font-display text-lg font-bold tracking-tight ${nameClassName}`}>AccentForge</span>
    </span>
  );
}
