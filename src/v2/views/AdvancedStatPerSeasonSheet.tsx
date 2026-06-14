import * as React from 'react';
import {
  Sheet,
  SheetTitle,
  SheetDescription,
  SheetCloseButton,
} from '@/src/components/ui/Sheet';
import { KpiTile } from '@/src/components/ui/KpiTile';
import { useFetch } from '../hooks/useFetch';

/* ──────────────────────────────────────────────────────────────────────────
   AdvancedStatPerSeasonSheet — opens when the user taps a row in the
   Career Summary Advanced stats list. Shows the per-season values for
   that single metric across every season of the active save.

   The /api/saves/:id/seasons-advanced response is small enough that we
   fetch it once on open and let the metric prop drive the projection.
   ────────────────────────────────────────────────────────────────────── */

export type AdvancedMetricKey =
  | 'avg_possession'
  | 'avg_xg'
  | 'avg_oppda'
  | 'avg_shot_conversion'
  | 'avg_pass_accuracy'
  | 'shots_on_target_pct'
  | 'crossing_accuracy'
  | 'avg_shots'
  | 'avg_shots_on_target'
  | 'avg_corners'
  | 'avg_ccc'
  | 'avg_final_third'
  | 'avg_fouls'
  | 'avg_offsides'
  | 'avg_woodwork'
  | 'penalties_scored'
  | 'penalties_won'
  | 'own_goals';

type SeasonRow = {
  id: number;
  name: string;
  matches_played: number;
} & Record<AdvancedMetricKey, number | null>;

type Response = { seasons: SeasonRow[] };

export type AdvancedStatPerSeasonSheetProps = {
  open: boolean;
  saveId: number;
  metricKey: AdvancedMetricKey | null;
  metricLabel: string;
  /** "%", " /m", null… — pinned to the value when present. */
  unit?: string;
  onClose: () => void;
};

export function AdvancedStatPerSeasonSheet({
  open,
  saveId,
  metricKey,
  metricLabel,
  unit,
  onClose,
}: AdvancedStatPerSeasonSheetProps) {
  const url = open ? `/api/saves/${saveId}/seasons-advanced` : null;
  const { data, loading } = useFetch<Response>(url, {
    persistKey: `seasons-advanced:${saveId}`,
  });

  const rows = data?.seasons ?? [];

  return (
    <Sheet
      open={open}
      onClose={onClose}
      desktopWidth={440}
      ariaLabel="Per-season values"
      header={
        <>
          <div className="min-w-0">
            <SheetTitle>{metricLabel}</SheetTitle>
            <SheetDescription>
              Per-season values · {rows.length} {rows.length === 1 ? 'season' : 'seasons'}
            </SheetDescription>
          </div>
          <SheetCloseButton>✕</SheetCloseButton>
        </>
      }
    >
      <div className="p-4 space-y-3">
        {loading && !data ? (
          <p className="text-center text-[11px] text-[color:var(--ink-3)] py-6">Loading…</p>
        ) : rows.length === 0 ? (
          <p className="text-center text-[11px] text-[color:var(--ink-3)] py-6">
            No matches yet.
          </p>
        ) : (
          <KpiTile noPadding className="overflow-hidden">
            <ul className="divide-y divide-[#1f2030]">
              {rows.map((s) => {
                const raw = metricKey ? s[metricKey] : null;
                const value =
                  raw == null
                    ? '–'
                    : `${formatValue(metricKey, raw)}${unit ?? ''}`;
                return (
                  <li
                    key={s.id}
                    className="flex items-center justify-between px-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="text-sm text-[color:var(--ink)] font-semibold truncate">
                        {s.name}
                      </p>
                      <p className="text-[10px] text-[color:var(--ink-3)]">
                        {s.matches_played}{' '}
                        {s.matches_played === 1 ? 'match' : 'matches'}
                      </p>
                    </div>
                    <span
                      className={
                        'text-sm font-bold tabular-nums shrink-0 ml-3 ' +
                        (raw == null ? 'text-[color:var(--ink-3)]' : 'team-text')
                      }
                    >
                      {value}
                    </span>
                  </li>
                );
              })}
            </ul>
          </KpiTile>
        )}
      </div>
    </Sheet>
  );
}

function formatValue(key: AdvancedMetricKey | null, raw: number): string {
  if (!key) return String(raw);
  if (key === 'avg_xg' || key === 'avg_oppda' || key === 'avg_woodwork') {
    return raw.toFixed(2);
  }
  if (
    key === 'penalties_scored' ||
    key === 'penalties_won' ||
    key === 'own_goals'
  ) {
    return String(Math.round(raw));
  }
  return raw.toFixed(1);
}
