import * as React from 'react';
import {
  Sheet,
  SheetTitle,
  SheetDescription,
  SheetCloseButton,
} from '@/src/components/ui/Sheet';
import { LEAGUE_COMPETITIONS } from '@/src/leagues';
import '../styles/sheets.css';

/* ──────────────────────────────────────────────────────────────────────────
   WhatIfSheet — V9's "What If — League Only" simulator, ported to V10 in the
   Broadcast "Scoreboard" layout (Option A): two scoreboard totals (current vs
   simulated, with a coloured delta), a record line, then a W/D/L segmented
   control per league match. Changed rows glow gold.

   Rules (identical to V9, src/App.tsx):
   - Scope is LEAGUE matches only (competition ∈ LEAGUE_COMPETITIONS).
   - Points = wins × 3 + draws. No table re-sort — a pure points-delta sim.
   ────────────────────────────────────────────────────────────────────── */

export type WhatIfMatch = {
  id: number;
  opponent: string;
  competition: string;
  goals_for: number;
  goals_against: number;
  match_date: string | null;
};

type Res = 'W' | 'D' | 'L';

export type WhatIfSheetProps = {
  open: boolean;
  matches: WhatIfMatch[];
  onClose: () => void;
};

function resultOf(m: WhatIfMatch): Res {
  return m.goals_for > m.goals_against ? 'W' : m.goals_for < m.goals_against ? 'L' : 'D';
}

export function WhatIfSheet({ open, matches, onClose }: WhatIfSheetProps) {
  const [changes, setChanges] = React.useState<Record<number, Res>>({});

  // Reset overrides whenever the sheet is (re)opened.
  React.useEffect(() => {
    if (open) setChanges({});
  }, [open]);

  const leagueMatches = React.useMemo(
    () => matches.filter((m) => LEAGUE_COMPETITIONS.has(m.competition)),
    [matches],
  );
  const leagueName = React.useMemo(() => {
    if (leagueMatches.length === 0) return 'League';
    const counts = new Map<string, number>();
    for (const m of leagueMatches) counts.set(m.competition, (counts.get(m.competition) || 0) + 1);
    let best = leagueMatches[0].competition, bestN = 0;
    for (const [comp, n] of counts) { if (n > bestN) { best = comp; bestN = n; } }
    return best;
  }, [leagueMatches]);

  const { current, sim } = React.useMemo(() => {
    let cw = 0, cd = 0, cl = 0;
    for (const m of leagueMatches) {
      const r = resultOf(m);
      if (r === 'W') cw++;
      else if (r === 'D') cd++;
      else cl++;
    }
    let sw = cw, sd = cd, sl = cl;
    for (const m of leagueMatches) {
      const change = changes[m.id];
      if (!change) continue;
      const orig = resultOf(m);
      if (orig === change) continue;
      if (orig === 'W') sw--;
      else if (orig === 'D') sd--;
      else sl--;
      if (change === 'W') sw++;
      else if (change === 'D') sd++;
      else sl++;
    }
    return {
      current: { w: cw, d: cd, l: cl, pts: cw * 3 + cd },
      sim: { w: sw, d: sd, l: sl, pts: sw * 3 + sd },
    };
  }, [leagueMatches, changes]);

  const pointsDiff = sim.pts - current.pts;
  const changeCount = Object.keys(changes).length;

  const setResult = (m: WhatIfMatch, r: Res) => {
    setChanges((prev) => {
      const next = { ...prev };
      if (r === resultOf(m)) delete next[m.id];
      else next[m.id] = r;
      return next;
    });
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      desktopWidth={520}
      ariaLabel="What if simulator"
      header={
        <>
          <div className="bc-head">
            <div className="min-w-0">
              <SheetTitle className="bc-title">What if — league only</SheetTitle>
              <SheetDescription className="bc-desc">{leagueName} · simulation</SheetDescription>
            </div>
          </div>
          <SheetCloseButton><span className="bc-x" aria-hidden>✕</span></SheetCloseButton>
        </>
      }
    >
      <div className="bcast">
        {leagueMatches.length === 0 ? (
          <div className="hint" style={{ textAlign: 'center', padding: 18 }}>
            No league matches in this season yet — What If only simulates league results.
          </div>
        ) : (
          <>
            <div className="lab">Result</div>
            <div className="wa-board">
              <div className="wa-card cur">
                <div className="top" />
                <div className="big num">{current.pts}</div>
                <div className="cap">Current pts</div>
              </div>
              <div className="wa-card sim">
                <div className="top" />
                <div className="big num">
                  {sim.pts}
                  {pointsDiff !== 0 && (
                    <span className={'d ' + (pointsDiff > 0 ? 'up' : 'down')}>
                      {pointsDiff > 0 ? '+' : ''}{pointsDiff}
                    </span>
                  )}
                </div>
                <div className="cap">Simulated</div>
              </div>
            </div>

            <div className="recordline">
              <b className="w">{current.w}W</b> {current.d}D <b className="l">{current.l}L</b>
              <span className="arr">→</span>
              <b className="w">{sim.w}W</b> {sim.d}D <b className="l">{sim.l}L</b>
            </div>

            <div className="lab">
              {leagueName} matches
              {changeCount > 0 && (
                <button type="button" className="r" onClick={() => setChanges({})}>Reset ({changeCount})</button>
              )}
            </div>
            <div>
              {leagueMatches.map((m) => {
                const orig = resultOf(m);
                const active = changes[m.id] ?? orig;
                const changed = m.id in changes;
                return (
                  <div className={'wrow' + (changed ? ' ch' : '')} key={m.id}>
                    <span className="wd">{shortDate(m.match_date)}</span>
                    <span className="wo">{m.opponent}</span>
                    <span className="wsc">{m.goals_for}–{m.goals_against}</span>
                    <div className="wdl">
                      {(['W', 'D', 'L'] as const).map((r) => (
                        <b
                          key={r}
                          className={active === r ? 'on ' + r.toLowerCase() : undefined}
                          onClick={() => setResult(m, r)}
                          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setResult(m, r); } }}
                          role="button"
                          tabIndex={0}
                          aria-pressed={active === r}
                        >
                          {r}
                        </b>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    </Sheet>
  );
}

function shortDate(iso: string | null): string {
  if (!iso) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const idx = Number(m[2]) - 1;
  return `${m[3]} ${months[idx] ?? ''}`.trim();
}
