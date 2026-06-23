import * as React from 'react';
import {
  Sheet,
  SheetTitle,
  SheetDescription,
  SheetCloseButton,
} from '@/src/components/ui/Sheet';
import { useFetch } from '../hooks/useFetch';
import '../styles/sheets.css';

/* ──────────────────────────────────────────────────────────────────────────
   AdvancedStatPerSeasonSheet — per-season values for a single advanced metric
   across the active save, in the Broadcast drill layout. Same props + the same
   /api/saves/:id/seasons-advanced fetch.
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
  const { data, loading } = useFetch<Response>(url, { persistKey: `seasons-advanced:${saveId}` });

  const rows = data?.seasons ?? [];

  return (
    <Sheet
      open={open}
      onClose={onClose}
      desktopWidth={440}
      ariaLabel="Per-season values"
      header={
        <>
          <div className="bc-head">
            <div className="min-w-0">
              <SheetTitle className="bc-title">{metricLabel}</SheetTitle>
              <SheetDescription className="bc-desc">
                Per season · {rows.length} {rows.length === 1 ? 'season' : 'seasons'}
              </SheetDescription>
            </div>
          </div>
          <SheetCloseButton><span className="bc-x" aria-hidden>✕</span></SheetCloseButton>
        </>
      }
    >
      <div className="bcast">
        {loading && !data ? (
          <div className="hint" style={{ textAlign: 'center', padding: 18 }}>Loading…</div>
        ) : rows.length === 0 ? (
          <div className="hint" style={{ textAlign: 'center', padding: 18 }}>No matches yet.</div>
        ) : (
          <div className="panel">
            {rows.map((s) => {
              const raw = metricKey ? s[metricKey] : null;
              const value = raw == null ? '–' : `${formatValue(metricKey, raw)}${unit ?? ''}`;
              return (
                <div className="drow" key={s.id}>
                  <div>
                    <div className="dn">{s.name}</div>
                    <div className="ds">{s.matches_played} {s.matches_played === 1 ? 'match' : 'matches'}</div>
                  </div>
                  <span className={'dv' + (raw == null ? '' : ' team')} style={raw == null ? { color: 'var(--ink-3)' } : undefined}>{value}</span>
                </div>
              );
            })}
          </div>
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
  if (key === 'penalties_scored' || key === 'penalties_won' || key === 'own_goals') {
    return String(Math.round(raw));
  }
  return raw.toFixed(1);
}
