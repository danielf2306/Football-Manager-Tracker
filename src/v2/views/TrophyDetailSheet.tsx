import * as React from 'react';
import {
  Sheet,
  SheetTitle,
  SheetDescription,
  SheetCloseButton,
} from '@/src/components/ui/Sheet';
import { KpiTile } from '@/src/components/ui/KpiTile';

/* ──────────────────────────────────────────────────────────────────────────
   TrophyDetailSheet — opens when the user taps a row on the Career
   Summary's Trophy cabinet. Shows the season-by-season list of titles
   for that competition. Historical (seed-data) years render as plain
   chips; FM seasons resolve to the matching record on `seasons` so the
   user can drill straight into that season's Dashboard.
   ────────────────────────────────────────────────────────────────────── */

export type TrophyDetailSheetProps = {
  open: boolean;
  /** Competition name (e.g. "Ligat Ha'Al"). */
  title: string;
  /** Seed-data years entered manually in V9 (free-form strings). */
  historicalYears: string[];
  /** FM season names the server detected as wins for this competition. */
  fmYears: string[];
  /** Used to map FM season names to season ids so the rows are tappable. */
  fmSeasonByName: Record<string, number>;
  onClose: () => void;
  onSelectSeason?: (seasonId: number) => void;
};

export function TrophyDetailSheet({
  open,
  title,
  historicalYears,
  fmYears,
  fmSeasonByName,
  onClose,
  onSelectSeason,
}: TrophyDetailSheetProps) {
  const total = historicalYears.length + fmYears.length;
  return (
    <Sheet
      open={open}
      onClose={onClose}
      desktopWidth={440}
      ariaLabel={`${title} trophy years`}
      header={
        <>
          <div className="min-w-0">
            <SheetTitle>{title}</SheetTitle>
            <SheetDescription>
              {total} {total === 1 ? 'title' : 'titles'}
              {fmYears.length > 0 && ` · ${fmYears.length} from FM`}
            </SheetDescription>
          </div>
          <SheetCloseButton>✕</SheetCloseButton>
        </>
      }
    >
      <div className="p-4 space-y-3">
        {total === 0 ? (
          <p className="text-center text-[11px] text-[color:var(--ink-3)] py-6">
            No titles recorded yet.
          </p>
        ) : (
          <>
            {fmYears.length > 0 && (
              <section>
                <p className="text-[10px] uppercase tracking-widest text-[color:var(--ink-3)] mb-1.5 font-semibold">
                  FM seasons
                </p>
                <KpiTile noPadding className="overflow-hidden">
                  <ul className="divide-y divide-[#1f2030]">
                    {fmYears.map((name) => {
                      const sid = fmSeasonByName[name];
                      const handleTap =
                        sid != null && onSelectSeason
                          ? () => onSelectSeason(sid)
                          : undefined;
                      const inner = (
                        <>
                          <span
                            className="shrink-0 w-7 h-7 rounded-md flex items-center justify-center text-xs"
                            style={{
                              background: 'rgba(251,191,36,0.10)',
                              border: '1px solid rgba(251,191,36,0.30)',
                              color: '#fbbf24',
                            }}
                          >
                            🏆
                          </span>
                          <p className="flex-1 text-sm text-[color:var(--ink)] font-semibold truncate">
                            {name}
                          </p>
                          {handleTap && (
                            <span className="text-[color:var(--ink-3)] text-xs">→</span>
                          )}
                        </>
                      );
                      return handleTap ? (
                        <li key={name}>
                          <button
                            type="button"
                            onClick={handleTap}
                            className="w-full flex items-center gap-3 px-3 py-2.5 text-left hover:bg-white/[0.02] transition-colors"
                          >
                            {inner}
                          </button>
                        </li>
                      ) : (
                        <li
                          key={name}
                          className="flex items-center gap-3 px-3 py-2.5"
                        >
                          {inner}
                        </li>
                      );
                    })}
                  </ul>
                </KpiTile>
              </section>
            )}

            {historicalYears.length > 0 && (
              <section>
                <p className="text-[10px] uppercase tracking-widest text-[color:var(--ink-3)] mb-1.5 font-semibold">
                  Historical
                </p>
                <KpiTile noPadding className="overflow-hidden">
                  <ul className="divide-y divide-[#1f2030]">
                    {historicalYears.map((year) => (
                      <li
                        key={year}
                        className="flex items-center gap-3 px-3 py-2.5"
                      >
                        <span
                          className="shrink-0 w-7 h-7 rounded-md flex items-center justify-center text-xs"
                          style={{
                            background: 'rgba(203,213,225,0.08)',
                            border: '1px solid rgba(203,213,225,0.25)',
                            color: '#cbd5e1',
                          }}
                        >
                          🏆
                        </span>
                        <p className="flex-1 text-sm text-[color:var(--ink)] font-semibold truncate">
                          {year}
                        </p>
                        <span className="text-[10px] text-[color:var(--ink-3)] uppercase tracking-widest">
                          Seed
                        </span>
                      </li>
                    ))}
                  </ul>
                </KpiTile>
              </section>
            )}
          </>
        )}
      </div>
    </Sheet>
  );
}
