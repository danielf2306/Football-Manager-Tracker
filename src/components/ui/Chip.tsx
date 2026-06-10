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
        'rounded-lg border text-[11px] px-[10px] py-[5px] transition-colors',
        active
          ? 'team-bg-soft team-border team-text font-semibold'
          : 'bg-[#0a0a15] border-[#1f2030] text-gray-400 hover:border-gray-600',
        className
      )}
      {...props}
    />
  )
);
Chip.displayName = 'Chip';
