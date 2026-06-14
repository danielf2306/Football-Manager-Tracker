import * as React from 'react';
import { cn } from '@/src/lib/utils';

/* ──────────────────────────────────────────────────────────────────────────
   LabelTiny — the 9px uppercase tracking-widest gray label seen above
   nearly every KPI tile / section in the redesign. Single component so
   every label stays visually consistent.
   ────────────────────────────────────────────────────────────────────── */

export type LabelTinyProps = React.HTMLAttributes<HTMLParagraphElement> & {
  /** Tint the label with the active team color (used for emphasized labels). */
  tone?: 'muted' | 'team';
};

export function LabelTiny({ className, tone = 'muted', ...props }: LabelTinyProps) {
  return (
    <p
      className={cn(
        'text-[9px] font-semibold uppercase tracking-[0.12em]',
        tone === 'team' ? 'text-[color:var(--accent)]' : 'text-[color:var(--ink-3)]',
        className
      )}
      {...props}
    />
  );
}
