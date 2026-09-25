import * as React from 'react';
import type { HomeMode } from '../hooks/useHomeMode';
import { ClubCrest } from '../components/ClubCrest';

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
  /** Opens the Season Review page — shown in Season mode. The parent
   *  only passes it once the season has been ended. */
  onOpenSeasonReview?: () => void;
};

export function HomeHero({
  clubName,
  initials,
  seasonSub,
  allStatsSub,
  mode,
  onModeChange,
  onOpenSeasonReview,
}: HomeHeroProps) {
  const isAllStats = mode === 'all-stats';
  return (
    <section className="mb-4" style={{ fontFamily: 'var(--font-sans)' }}>
      <div className="flex items-center gap-3">
        <ClubCrest
          name={clubName}
          size={42}
          radius={12}
          fontSize={13}
          className="fmx-exp"
          style={{
            boxShadow: '0 6px 16px -6px var(--accent)',
          }}
        />
        <div className="flex-1 min-w-0">
          <h2 className="text-[16px] font-bold truncate leading-tight" style={{ color: 'var(--ink)' }}>
            {clubName}
          </h2>
          <p className="text-[11.5px] font-medium truncate mt-0.5" style={{ color: 'var(--ink-3)' }}>
            {isAllStats ? allStatsSub ?? '—' : seasonSub ?? '—'}
          </p>
        </div>
        {!isAllStats && onOpenSeasonReview && (
          <button
            type="button"
            onClick={onOpenSeasonReview}
            className="shrink-0 rounded-[10px] text-[12px] font-bold"
            style={{
              height: 34,
              padding: '0 12px',
              background: 'var(--surface-2)',
              border: '1px solid var(--line)',
              color: 'var(--ink)',
            }}
          >
            📊 Season review
          </button>
        )}
      </div>

      <div
        role="tablist"
        aria-label="Home view"
        className="mt-3 flex gap-0.5 p-[3px] rounded-[11px]"
        style={{ background: 'var(--surface-2)', border: '1px solid var(--line-soft)' }}
      >
        <ToggleButton active={mode === 'season'} onClick={() => onModeChange('season')} label="Season" />
        <ToggleButton active={mode === 'all-stats'} onClick={() => onModeChange('all-stats')} label="All stats" />
      </div>
    </section>
  );
}

function ToggleButton({
  active,
  onClick,
  label,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className="flex-1 py-[7px] rounded-lg text-[12.5px] font-semibold transition-colors"
      style={
        active
          ? { background: 'var(--surface-3)', color: 'var(--ink)', boxShadow: '0 1px 2px rgba(0,0,0,.25)' }
          : { background: 'transparent', color: 'var(--ink-3)' }
      }
    >
      {label}
    </button>
  );
}
