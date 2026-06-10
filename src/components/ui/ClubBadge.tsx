import * as React from 'react';
import { cn } from '@/src/lib/utils';
import { getTeamTheme, withAlpha } from '@/src/lib/theme';

/* ──────────────────────────────────────────────────────────────────────────
   ClubBadge — the small rounded square avatar that represents a club.

   When `color` is provided, the badge paints itself with that club's
   primary color (soft fill + border + inner dot). Otherwise it falls back
   to the active --team color. Use this for any list/grid that mixes
   multiple clubs (rivals, league table, club picker) — keeps per-row
   colors independent of the global theme.
   ────────────────────────────────────────────────────────────────────── */

type Size = 'sm' | 'md' | 'lg';

const SIZE_CLASSES: Record<Size, { box: string; dot: string }> = {
  sm: { box: 'w-5 h-5 rounded', dot: 'w-2 h-2' },
  md: { box: 'w-7 h-7 rounded-lg', dot: 'w-3 h-3' },
  lg: { box: 'w-9 h-9 rounded-xl', dot: 'w-3.5 h-3.5' },
};

export type ClubBadgeProps = {
  /** Hex primary color for the club. Falls back to active --team. */
  color?: string | null;
  size?: Size;
  className?: string;
  /**
   * Optional shirt-number / initial to render inside instead of the dot.
   * Use ShirtNumber directly for the squad-table case; this is for
   * "team-flag" looking badges (rivals, leagues, opponents).
   */
  children?: React.ReactNode;
};

export function ClubBadge({ color, size = 'md', className, children }: ClubBadgeProps) {
  const useExplicit = !!color;
  const theme = useExplicit ? getTeamTheme(color) : null;
  const { box, dot } = SIZE_CLASSES[size];

  // When a specific color is passed, use inline styles so multiple badges
  // can coexist (one per row). When no color is passed, use the team CSS vars
  // so the badge follows the active club theme automatically.
  const style: React.CSSProperties = useExplicit
    ? { background: withAlpha(color, 0.15), borderColor: theme!.primary, color: theme!.primary }
    : {};

  return (
    <div
      className={cn(
        'shrink-0 flex items-center justify-center border',
        box,
        !useExplicit && 'team-bg-soft team-border team-text',
        className
      )}
      style={style}
    >
      {children ?? (
        <div
          className={cn('rounded-full', dot)}
          style={useExplicit ? { background: theme!.primary } : { background: 'var(--team)' }}
        />
      )}
    </div>
  );
}
