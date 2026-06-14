import * as React from 'react';
import { cn } from '@/src/lib/utils';

/* ──────────────────────────────────────────────────────────────────────────
   Tooltip — the small popover with icon + headline + 1-2 sentence body
   that explains stats (xG, OPPDA, Conversion, Streaks, Partnerships).

   This is a presentational layout only; the positioning logic (above/below
   the trigger, viewport collision) should be wired by the caller using a
   Floating UI or Radix popover. Until then, render it inline next to the
   trigger and let the parent absolutely position it.

   For deep-dive explainers (formula + example + "how to read"), use Sheet
   instead — same content, larger surface.
   ────────────────────────────────────────────────────────────────────── */

export type TooltipProps = {
  /** Optional Lucide icon at the top-left (e.g. <Target className="…" />). */
  icon?: React.ReactNode;
  title: React.ReactNode;
  children: React.ReactNode;
  /** Optional muted "how to read" footnote under the body. */
  footnote?: React.ReactNode;
  className?: string;
};

export function Tooltip({ icon, title, children, footnote, className }: TooltipProps) {
  return (
    <div
      className={cn(
        'rounded-lg border border-[color:var(--line)] bg-[var(--surface)] p-3 shadow-2xl',
        'max-w-xs',
        className
      )}
      role="tooltip"
    >
      <div className="flex items-center gap-2 mb-1">
        {icon && <span className="team-text text-xs shrink-0">{icon}</span>}
        <p className="text-xs font-bold text-[color:var(--ink)]">{title}</p>
      </div>
      <p className="text-[11px] text-[color:var(--ink-2)] leading-relaxed">{children}</p>
      {footnote && (
        <p className="text-[10px] text-[color:var(--ink-3)] mt-2 pt-2 border-t border-[color:var(--line-soft)]">
          {footnote}
        </p>
      )}
    </div>
  );
}
