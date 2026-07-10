import * as React from 'react';
import { useFetch } from '../hooks/useFetch';

/* ──────────────────────────────────────────────────────────────────────────
   MatchCountAnomalyBadge — V9-style amber "⚠" alert when one or more
   seasons have more matches recorded for a competition than the
   competition's known format allows (e.g. 39 league games instead of 38).

   Data comes from the existing /api/admin/match-count-anomalies endpoint;
   the popover lists each season + competition + how many extra matches
   are present so the user can investigate and delete the bad row.
   ────────────────────────────────────────────────────────────────────── */

type Anomaly = {
  season_id: number;
  season_name: string;
  team_name: string;
  competition: string;
  match_count: number;
  max_allowed: number | null;
  excess: number | null;
  unknown_competition?: boolean;
};

export function MatchCountAnomalyBadge() {
  const { data } = useFetch<{ anomalies: Anomaly[] }>(
    '/api/admin/match-count-anomalies',
  );
  const [open, setOpen] = React.useState(false);
  // Only flag true overflows — unknown competitions clutter the badge.
  const anomalies = (data?.anomalies ?? []).filter((a) => (a.excess ?? 0) > 0);

  if (anomalies.length === 0) return null;

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={`${anomalies.length} match-count anomalies`}
        title={`${anomalies.length} season(s) with over-limit match counts`}
        className="shrink-0 relative w-8 h-8 md:w-9 md:h-9 rounded-lg bg-amber-500/10 border border-amber-500/40 text-amber-300 hover:text-[color:var(--ink)] hover:bg-amber-500/20 flex items-center justify-center"
      >
        <span aria-hidden="true">⚠</span>
        <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[var(--gold)] text-[color:var(--ink)] text-[9px] font-bold flex items-center justify-center tabular-nums">
          {anomalies.length > 99 ? '99+' : anomalies.length}
        </span>
      </button>

      {open && (
        <>
          <div
            className="fixed inset-0 z-40"
            onClick={() => setOpen(false)}
            aria-hidden="true"
          />
          <div
            role="dialog"
            aria-label="Match-count anomalies"
            className="absolute right-0 mt-2 z-50 w-80 max-w-[92vw] max-h-[70vh] overflow-hidden rounded-2xl bg-[var(--surface)] border border-amber-500/30 shadow-2xl shadow-black/60"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-[color:var(--line)] flex items-center justify-between">
              <p className="text-sm font-bold text-amber-300">
                Match-count anomalies · {anomalies.length}
              </p>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close"
                className="text-[color:var(--ink-3)] hover:text-[color:var(--ink)] text-base leading-none"
              >
                ✕
              </button>
            </div>
            <ul className="overflow-y-auto max-h-[60vh] divide-y divide-[color:var(--line)]">
              {anomalies.map((a, i) => (
                <li
                  key={`${a.season_id}-${a.competition}-${i}`}
                  className="px-4 py-2.5"
                >
                  <p className="text-sm text-[color:var(--ink)] truncate">
                    {a.season_name}{a.team_name ? ` · ${a.team_name}` : ''}
                  </p>
                  <p className="text-[10px] text-[color:var(--ink-2)] mt-0.5 truncate">
                    {a.competition} —{' '}
                    <span className="tabular-nums">
                      {a.match_count}/{a.max_allowed ?? '?'}
                    </span>{' '}
                    {a.excess != null && (
                      <span className="text-amber-300 font-semibold">
                        (+{a.excess})
                      </span>
                    )}
                  </p>
                </li>
              ))}
            </ul>
            <div className="px-4 py-2 border-t border-[color:var(--line)] text-[10px] text-[color:var(--ink-3)]">
              Delete the extra match from the Matches tab to clear the alert.
            </div>
          </div>
        </>
      )}
    </div>
  );
}
