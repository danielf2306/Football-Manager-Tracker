import * as React from 'react';
import { LabelTiny } from '@/src/components/ui/LabelTiny';
import { cn } from '@/src/lib/utils';
import type { HomeMode } from '../hooks/useHomeMode';

/* ──────────────────────────────────────────────────────────────────────────
   HomeHero — sits at the top of the Home tab, above both the Season
   Dashboard body and the All-Stats Career Summary body. Provides the
   club identity strip and the toggle that swaps the two bodies.

   The hero stays compact (single row + toggle) so the body still feels
   like the focal point of the screen.
   ────────────────────────────────────────────────────────────────────── */

export type HomeHeroProps = {
  clubName: string;
  initials: string;
  /** Sub-line driven by mode. Provided by the caller so we don't refetch. */
  seasonSub: string | null;
  allStatsSub: string | null;
  mode: HomeMode;
  onModeChange: (next: HomeMode) => void;
};

export function HomeHero({
  clubName,
  initials,
  seasonSub,
  allStatsSub,
  mode,
  onModeChange,
}: HomeHeroProps) {
  const isAllStats = mode === 'all-stats';
  return (
    <section
      className="relative overflow-hidden rounded-2xl border team-border p-3 md:p-4 mb-4"
      style={{
        background:
          'radial-gradient(circle at 20% 0%, var(--team-soft) 0%, transparent 55%), linear-gradient(135deg, var(--team-soft) 0%, transparent 60%)',
      }}
    >
      <div className="flex items-center gap-3">
        <div
          className="shrink-0 w-10 h-10 md:w-12 md:h-12 rounded-xl team-bg-soft team-border border flex items-center justify-center team-text text-sm md:text-base font-bold tracking-wide"
        >
          {initials}
        </div>
        <div className="flex-1 min-w-0">
          <LabelTiny tone="team">
            {isAllStats ? 'All-time records' : 'Active season'}
          </LabelTiny>
          <h2 className="text-sm md:text-base font-bold text-white truncate leading-tight">
            {clubName}
          </h2>
          <p className="text-[11px] text-gray-500 truncate mt-0.5">
            {isAllStats ? allStatsSub ?? '—' : seasonSub ?? '—'}
          </p>
        </div>
      </div>

      <div
        role="tablist"
        aria-label="Home view"
        className="mt-3 grid grid-cols-2 gap-1 p-1 rounded-xl bg-black/30 team-border border"
      >
        <ToggleButton
          active={mode === 'season'}
          onClick={() => onModeChange('season')}
          label="Season"
          icon="📅"
        />
        <ToggleButton
          active={mode === 'all-stats'}
          onClick={() => onModeChange('all-stats')}
          label="All stats"
          icon="🌐"
        />
      </div>
    </section>
  );
}

function ToggleButton({
  active,
  onClick,
  label,
  icon,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  icon: string;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        'flex items-center justify-center gap-2 py-2 rounded-lg text-xs font-bold transition-colors',
        active
          ? 'team-bg-soft team-text team-border border'
          : 'text-gray-400 hover:text-white',
      )}
    >
      <span aria-hidden="true" className="text-sm">
        {icon}
      </span>
      {label}
    </button>
  );
}
