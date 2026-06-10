import * as React from 'react';
import { cn } from '@/src/lib/utils';

/* ──────────────────────────────────────────────────────────────────────────
   KpiTile — the workhorse "card surface" of the redesigned UI.

   - Default: dark #12121c surface with subtle border, 14px rounded.
   - `tone="team"` switches to the active team color (uses --team CSS vars).
   - Use as a generic container; for content layout, just nest divs or use
     the existing Card / CardHeader from ./card if you want labelled sections.
   ────────────────────────────────────────────────────────────────────── */

export type KpiTileProps = React.HTMLAttributes<HTMLDivElement> & {
  /** Visual emphasis. "team" tints the background with the active club color. */
  tone?: 'default' | 'team';
  /** Drop the default padding (e.g. when nesting custom content edges). */
  noPadding?: boolean;
};

export const KpiTile = React.forwardRef<HTMLDivElement, KpiTileProps>(
  ({ className, tone = 'default', noPadding = false, ...props }, ref) => {
    const toneClasses =
      tone === 'team'
        ? 'team-bg-soft border-[color:var(--team-border)]'
        : 'bg-[#12121c] border-[#1f2030]';

    return (
      <div
        ref={ref}
        className={cn(
          'rounded-[14px] border',
          toneClasses,
          !noPadding && 'p-[14px]',
          className
        )}
        {...props}
      />
    );
  }
);
KpiTile.displayName = 'KpiTile';
