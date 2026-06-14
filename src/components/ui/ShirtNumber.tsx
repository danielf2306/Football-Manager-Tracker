import * as React from 'react';
import { cn } from '@/src/lib/utils';
import { readableForeground } from '@/src/lib/theme';

/* ──────────────────────────────────────────────────────────────────────────
   ShirtNumber — the square jersey-number avatar that replaces initials
   throughout the redesign (e.g. "9" for Vardy instead of "JV").

   By default it paints in the active team color via CSS variables. Pass
   `tone="muted"` for non-current-club contexts (Hall of Fame all-time
   leaderboards) where the team color would be misleading.
   ────────────────────────────────────────────────────────────────────── */

type Size = 'sm' | 'md' | 'lg';

const SIZE_CLASSES: Record<Size, string> = {
  sm: 'w-[22px] h-[22px] text-[10px] rounded-[5px]',
  md: 'w-[26px] h-[26px] text-[11px] rounded-md',
  lg: 'w-9 h-9 text-sm rounded-lg',
};

export type ShirtNumberProps = {
  /** The squad number to render. Strings are accepted for "-" placeholders. */
  number: number | string | null | undefined;
  size?: Size;
  /** "team" uses --team color; "muted" uses a neutral gray for all-time views. */
  tone?: 'team' | 'muted';
  /**
   * Explicit primary color for the player's club. When provided, overrides
   * the active --team color — useful for Hall of Fame rows where a single
   * player may have played for multiple clubs.
   */
  color?: string | null;
  className?: string;
};

export function ShirtNumber({
  number,
  size = 'md',
  tone = 'team',
  color,
  className,
}: ShirtNumberProps) {
  const display = number === null || number === undefined || number === '' ? '·' : number;

  if (color) {
    return (
      <div
        className={cn(
          'shrink-0 flex items-center justify-center font-bold',
          SIZE_CLASSES[size],
          className
        )}
        style={{ background: color, color: readableForeground(color) }}
      >
        {display}
      </div>
    );
  }

  return (
    <div
      className={cn(
        'shrink-0 flex items-center justify-center font-bold',
        SIZE_CLASSES[size],
        tone === 'team' ? 'team-bg text-white' : 'bg-[var(--surface-3)] text-[color:var(--ink-2)]',
        className
      )}
    >
      {display}
    </div>
  );
}
