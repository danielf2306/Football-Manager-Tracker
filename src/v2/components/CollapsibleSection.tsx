import * as React from 'react';
import { LabelTiny } from '@/src/components/ui/LabelTiny';
import { cn } from '@/src/lib/utils';

/* ──────────────────────────────────────────────────────────────────────────
   CollapsibleSection — clickable title row + collapsible body.

   The title is rendered with the same LabelTiny styling our screens use,
   plus a chevron that rotates when open. Driven by an external `open` prop
   so a single useCollapseGroup hook can own the state for the whole view.
   ────────────────────────────────────────────────────────────────────── */

export type CollapsibleSectionProps = {
  title: React.ReactNode;
  open: boolean;
  onToggle: () => void;
  /** Optional element rendered on the right side of the title row. */
  meta?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
};

export function CollapsibleSection({
  title,
  open,
  onToggle,
  meta,
  children,
  className,
}: CollapsibleSectionProps) {
  return (
    <section className={className}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex items-center gap-2 mb-2 w-full text-left group select-none"
      >
        <LabelTiny className="group-hover:text-[color:var(--ink-2)] transition-colors">{title}</LabelTiny>
        {meta && <span className="text-[10px] text-[color:var(--ink-3)] ml-1">{meta}</span>}
        <span
          aria-hidden="true"
          className={cn(
            'ml-auto text-[color:var(--ink-3)] text-[10px] transition-transform duration-150',
            open && 'rotate-180'
          )}
        >
          ▾
        </span>
      </button>
      {open && children}
    </section>
  );
}

/* ──────────────────────────────────────────────────────────────────────────
   CollapseControls — the "Expand all" / "Collapse all" pair, rendered once
   at the top of any screen that uses collapsible sections.
   ────────────────────────────────────────────────────────────────────── */

export function CollapseControls({
  onExpandAll,
  onCollapseAll,
  className,
}: {
  onExpandAll: () => void;
  onCollapseAll: () => void;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'flex items-center justify-end gap-1.5 text-[10px] uppercase tracking-widest font-semibold',
        className
      )}
    >
      <button
        type="button"
        onClick={onExpandAll}
        className="px-2 py-1 rounded-md bg-[var(--surface-2)] border border-[color:var(--line)] text-[color:var(--ink-2)] hover:text-[color:var(--ink)] hover:border-[color:var(--line)]"
      >
        Expand all
      </button>
      <button
        type="button"
        onClick={onCollapseAll}
        className="px-2 py-1 rounded-md bg-[var(--surface-2)] border border-[color:var(--line)] text-[color:var(--ink-2)] hover:text-[color:var(--ink)] hover:border-[color:var(--line)]"
      >
        Collapse all
      </button>
    </div>
  );
}
