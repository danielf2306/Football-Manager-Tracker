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
   WhatIfSheet — V9's "What If — League Only" simulator, ported to V10.

   Rules (identical to V9, src/App.tsx):
   - Scope is LEAGUE matches only (competition ∈ LEAGUE_COMPETITIONS).
   - Points = wins × 3 + draws. There is no table re-sort — it's a pure
     points-delta simulation of your own results, not the rest of the league.
   - Tap W / D / L on any match to override its result; tapping the original
     result clears the override. Current vs simulated points + W/D/L update
     live, and a coloured +/- pts delta is shown.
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
  const leagueName = leagueMatches.length > 0 ? leagueMatches[0].competition : 'League';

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
              <SheetDescription className="bc-desc">{leagueName} · points simulation</SheetDescription>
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
            <div className="grp">
              <span className="lab">Result</span>
              <div className="kpis c2">
                <div className="kpi">
                  <div className="v">{current.pts}</div>
                  <div className="l">Current pts</div>
                </div>
                <div className="kpi">
                  <div className="v" style={pointsDiff !== 0 ? { color: pointsDiff > 0 ? 'var(--pos)' : 'var(--neg)' } : undefined}>
                    {sim.pts}
                    {pointsDiff !== 0 && (
                      <small style={{ marginLeft: 6, fontSize: 12, fontWeight: 800 }}>
                        {pointsDiff > 0 ? '+' : ''}{pointsDiff}
                      </small>
                    )}
                  </div>
                  <div className="l">Simulated pts</div>
                </div>
              </div>
              <div className="hint" style={{ textAlign: 'center', paddingTop: 8 }}>
                <b style={{ color: 'var(--pos)' }}>{current.w}W</b> {current.d}D <b style={{ color: 'var(--neg)' }}>{current.l}L</b>
                <span style={{ color: 'var(--ink-4)', margin: '0 8px' }}>→</span>
                <b style={{ color: 'var(--pos)' }}>{sim.w}W</b> {sim.d}D <b style={{ color: 'var(--neg)' }}>{sim.l}L</b>
              </div>
            </div>

            <div className="grp">
              <div className="lab">
                {leagueName} matches
                {changeCount > 0 && (
                  <button type="button" className="r" style={{ background: 'none', border: 'none', cursor: 'pointer' }} onClick={() => setChanges({})}>
                    Reset ({changeCount})
                  </button>
                )}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {leagueMatches.map((m) => {
                  const orig = resultOf(m);
                  const active = changes[m.id] ?? orig;
                  const changed = m.id in changes;
                  return (
                    <div
                      key={m.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        padding: '8px 10px',
                        borderRadius: 12,
                        border: `1px solid ${changed ? 'var(--gold)' : 'var(--line-soft)'}`,
                        background: changed ? 'color-mix(in srgb, var(--gold) 8%, transparent)' : 'var(--surface-2)',
                      }}
                    >
                      <span style={{ fontSize: 10.5, color: 'var(--ink-3)', width: 46, flex: 'none' }}>{shortDate(m.match_date)}</span>
                      <span className="truncate" style={{ fontSize: 12.5, color: 'var(--ink-2)', flex: 1, minWidth: 0 }}>{m.opponent}</span>
                      <span className="fmx-num" style={{ fontSize: 12.5, fontWeight: 800, color: 'var(--ink)' }}>{m.goals_for}–{m.goals_against}</span>
                      <div style={{ display: 'flex', gap: 4 }}>
                        {(['W', 'D', 'L'] as const).map((r) => (
                          <button
                            key={r}
                            type="button"
                            onClick={() => setResult(m, r)}
                            aria-pressed={active === r}
                            style={{
                              width: 26,
                              height: 26,
                              borderRadius: 7,
                              fontSize: 11,
                              fontWeight: 800,
                              cursor: 'pointer',
                              border: `1px solid ${active === r ? resTone(r).border : 'var(--line)'}`,
                              background: active === r ? resTone(r).bg : 'transparent',
                              color: active === r ? resTone(r).fg : 'var(--ink-4)',
                            }}
                          >
                            {r}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </>
        )}
      </div>
    </Sheet>
  );
}

function resTone(r: Res): { bg: string; fg: string; border: string } {
  if (r === 'W') return { bg: 'var(--pos-soft)', fg: 'var(--pos)', border: 'color-mix(in srgb, var(--pos) 50%, transparent)' };
  if (r === 'L') return { bg: 'var(--neg-soft)', fg: 'var(--neg)', border: 'color-mix(in srgb, var(--neg) 50%, transparent)' };
  return { bg: 'var(--surface-3)', fg: 'var(--ink-2)', border: 'var(--line)' };
}

function shortDate(iso: string | null): string {
  if (!iso) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const idx = Number(m[2]) - 1;
  return `${m[3]} ${months[idx] ?? ''}`.trim();
}
