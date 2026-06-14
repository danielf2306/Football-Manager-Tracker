import * as React from 'react';
import { cn } from '@/src/lib/utils';

/* ──────────────────────────────────────────────────────────────────────────
   Chip — the small pill button used everywhere:
   - competition filters (PL / La Liga / CL)
   - language / theme / density selectors in Settings
   - format selectors (JSON / CSV / PNG) in Export

   `active` swaps to the team-colored variant. Renders as a button by
   default; pass `as="span"` for read-only chips (e.g. status tags).
   ────────────────────────────────────────────────────────────────────── */

export type ChipProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  active?: boolean;
};

export const Chip = React.forwardRef<HTMLButtonElement, ChipProps>(
  ({ active = false, className, type, ...props }, ref) => (
    <button
      ref={ref}
      type={type ?? 'button'}
      className={cn(
        'rounded-full border text-[12px] font-semibold px-3 py-[5px] transition-colors',
        active
          ? 'bg-[var(--accent)] border-transparent text-[color:var(--on-accent)]'
          : 'bg-[var(--surface-2)] border-[color:var(--line)] text-[color:var(--ink-2)]',
        className
      )}
      {...props}
    />
  )
);
Chip.displayName = 'Chip';
