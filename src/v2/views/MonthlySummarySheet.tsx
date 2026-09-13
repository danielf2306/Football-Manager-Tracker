import * as React from 'react';
import {
  Sheet,
  SheetTitle,
  SheetDescription,
  SheetCloseButton,
} from '@/src/components/ui/Sheet';
import { competitionAccent } from '../lib/competitionColor';
import { playerDisplayName } from '../lib/playerDisplay';
import '../styles/sheets.css';

/* ──────────────────────────────────────────────────────────────────────────
   MonthlySummarySheet — V9's monthly recap, ported to V10. Pick a month and
   see that month's W/D/L + goals, headline averages, top scorers/assisters,
   Player of the Month, best/worst result, and the match list. Computed
   client-side from the season payload (same data V9 used).
   ────────────────────────────────────────────────────────────────────── */

type MPS = { name: string; goals: number; assists: number; rating: number };
export type MonthlyMatch = {
  opponent: string;
  competition: string;
  goals_for: number;
  goals_against: number;
  match_date: string | null;
  venue?: 'home' | 'away' | 'neutral';
  possession?: number;
  xg?: number;
  pass_accuracy?: number;
  player_stats?: MPS[];
};

export type MonthlySummarySheetProps = {
  open: boolean;
  matches: MonthlyMatch[];
  seasonName: string | null;
  onClose: () => void;
  onSelectPlayer?: (name: string) => void;
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function monthLabel(ym: string): string {
  const m = /^(\d{4})-(\d{2})/.exec(ym);
  if (!m) return ym;
  return `${MONTHS[Number(m[2]) - 1] ?? ''} ${m[1]}`;
}
function shortDate(iso: string | null): string {
  if (!iso) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]} ${MONTHS[Number(m[2]) - 1] ?? ''}` : iso;
}

export function MonthlySummarySheet({ open, matches, seasonName, onClose, onSelectPlayer }: MonthlySummarySheetProps) {
  // Available months, newest first.
  const months = React.useMemo(() => {
    const set = new Set<string>();
    for (const m of matches) if (m.match_date) set.add(m.match_date.substring(0, 7));
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [matches]);

  const [month, setMonth] = React.useState<string | null>(null);
  const prevOpen = React.useRef(false);
  React.useEffect(() => {
    if (open && !prevOpen.current) setMonth(months[0] ?? null);
    prevOpen.current = open;
  }, [open, months]);

  const data = React.useMemo(() => (month ? summarise(matches, month) : null), [matches, month]);

  return (
    <Sheet
      open={open}
      onClose={onClose}
      desktopWidth={520}
      ariaLabel="Monthly summary"
      header={
        <>
          <div className="bc-head">
            <div className="min-w-0">
              <SheetTitle className="bc-title">Monthly summary</SheetTitle>
              <SheetDescription className="bc-desc">{seasonName ?? 'Season'}{month ? ` · ${monthLabel(month)}` : ''}</SheetDescription>
            </div>
          </div>
          <SheetCloseButton><span className="bc-x" aria-hidden>✕</span></SheetCloseButton>
        </>
      }
    >
      <div className="bcast">
        {months.length === 0 ? (
          <div className="hint" style={{ textAlign: 'center', padding: 18 }}>No dated matches in this season yet.</div>
        ) : (
          <>
            <div className="grp">
              <span className="lab">Month</span>
              <div className="chip-row">
                {months.map((ym) => (
                  <button key={ym} type="button" className={'chip' + (ym === month ? ' on' : '')} onClick={() => setMonth(ym)}>
                    {monthLabel(ym)}
                  </button>
                ))}
              </div>
            </div>

            {!data ? null : (
              <>
                <div className="grp">
                  <span className="lab">Record</span>
                  <div className="kpis c4">
                    <div className="kpi"><div className="v">{data.matches}</div><div className="l">Played</div></div>
                    <div className="kpi"><div className="v pos">{data.wins}</div><div className="l">Wins</div></div>
                    <div className="kpi"><div className="v">{data.draws}</div><div className="l">Draws</div></div>
                    <div className="kpi"><div className="v neg">{data.losses}</div><div className="l">Losses</div></div>
                    <div className="kpi"><div className="v">{data.goalsFor}</div><div className="l">GF</div></div>
                    <div className="kpi"><div className="v neg">{data.goalsAgainst}</div><div className="l">GA</div></div>
                    <div className="kpi"><div className="v pos">{data.cleanSheets}</div><div className="l">Clean</div></div>
                    <div className="kpi"><div className="v blue">{data.avgPoss != null ? `${data.avgPoss}%` : '—'}</div><div className="l">Poss</div></div>
                  </div>
                </div>

                {(data.potm || data.topScorer || data.topAssister) && (
                  <div className="grp">
                    <span className="lab">Standouts</span>
                    <div className="awards">
                      {data.potm && <Award role="Player of the month" tint="gold" name={playerDisplayName(data.potm.name)} value={data.potm.avgRating ?? `${data.potm.goals}G`} onClick={onSelectPlayer ? () => onSelectPlayer(data.potm!.name) : undefined} />}
                      {data.topScorer && <Award role="Top scorer" tint="blue" name={playerDisplayName(data.topScorer.name)} value={data.topScorer.goals} unit="G" onClick={onSelectPlayer ? () => onSelectPlayer(data.topScorer!.name) : undefined} />}
                      {data.topAssister && <Award role="Top assister" tint="purple" name={playerDisplayName(data.topAssister.name)} value={data.topAssister.assists} unit="A" onClick={onSelectPlayer ? () => onSelectPlayer(data.topAssister!.name) : undefined} />}
                    </div>
                  </div>
                )}

                {(data.best || data.worst) && (
                  <div className="grp">
                    <span className="lab">Result of the month</span>
                    {data.best && <ResultLine label="Best" m={data.best} tone="pos" />}
                    {data.worst && data.worst !== data.best && <ResultLine label="Worst" m={data.worst} tone={data.worst.goals_for > data.worst.goals_against ? 'pos' : data.worst.goals_for === data.worst.goals_against ? 'draw' : 'neg'} />}
                  </div>
                )}

                <div className="grp">
                  <span className="lab">{monthLabel(month!)} matches</span>
                  <div>
                    {data.list.map((m, i) => {
                      const r = m.goals_for > m.goals_against ? 'W' : m.goals_for < m.goals_against ? 'L' : 'D';
                      const rc = r === 'W' ? 'var(--pos)' : r === 'L' ? 'var(--neg)' : 'var(--ink-2)';
                      return (
                        <div className="wrow" key={`${m.match_date}-${m.opponent}-${i}`} style={{ marginBottom: 6 }}>
                          <span className="wd">{shortDate(m.match_date)}</span>
                          <span className="wo" style={{ color: competitionAccent(m.competition) }}>{m.opponent}</span>
                          <span className="wsc" style={{ color: rc }}>{m.goals_for}–{m.goals_against}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </>
            )}
          </>
        )}
      </div>
    </Sheet>
  );
}

function ResultLine({ label, m, tone }: { label: string; m: MonthlyMatch; tone: 'pos' | 'neg' | 'draw' }) {
  return (
    <div className="drow">
      <div>
        <div className="dl">{label}</div>
        <div className="dv num">{m.opponent}</div>
        <div className="dp">{shortDate(m.match_date)}</div>
      </div>
      <span className={'score-pill ' + (tone === 'pos' ? 'w' : tone === 'draw' ? 'd' : 'l')}>
        {m.goals_for}–{m.goals_against}
      </span>
    </div>
  );
}

function Award({
  role, tint, name, value, unit, onClick,
}: {
  role: string; tint: 'gold' | 'blue' | 'purple'; name: string; value: React.ReactNode; unit?: string; onClick?: () => void;
}) {
  const Tag: any = onClick ? 'button' : 'div';
  return (
    <Tag type={onClick ? 'button' : undefined} className="award" onClick={onClick}>
      <div className={`role ${tint}`}>{role}</div>
      <div className="nm">{name}</div>
      <div className={`val ${tint}`}>{value}{unit && <small>{unit}</small>}</div>
    </Tag>
  );
}

/* ─── client-side monthly aggregation (mirrors V9's getMonthlySummary) ── */
function summarise(matches: MonthlyMatch[], ym: string) {
  const ms = matches.filter((m) => m.match_date && m.match_date.substring(0, 7) === ym);
  if (ms.length === 0) return null;
  const len = ms.length;
  const sum = (f: (m: MonthlyMatch) => number) => ms.reduce((a, m) => a + (f(m) || 0), 0);

  // Player tallies for top scorer/assister + Player of the Month.
  const pm: Record<string, { goals: number; assists: number; rt: number; rc: number }> = {};
  for (const m of ms) {
    for (const ps of m.player_stats ?? []) {
      const e = (pm[ps.name] ??= { goals: 0, assists: 0, rt: 0, rc: 0 });
      e.goals += ps.goals || 0;
      e.assists += ps.assists || 0;
      if (ps.rating > 0) { e.rt += ps.rating; e.rc += 1; }
    }
  }
  const entries = Object.entries(pm);
  const topScorer = entries.filter(([, v]) => v.goals > 0).sort((a, b) => b[1].goals - a[1].goals)[0];
  const topAssister = entries.filter(([, v]) => v.assists > 0).sort((a, b) => b[1].assists - a[1].assists)[0];
  // POTM score: goals*3 + assists*2 + avgRating/10 (V9 formula).
  let potmName: string | null = null;
  let potmScore = -Infinity;
  for (const [name, v] of entries) {
    const avg = v.rc > 0 ? v.rt / v.rc : 0;
    const score = v.goals * 3 + v.assists * 2 + (avg > 0 ? avg / 10 : 0);
    if (score > potmScore) { potmScore = score; potmName = name; }
  }
  const potm = potmName && potmScore > 0
    ? { name: potmName, goals: pm[potmName].goals, assists: pm[potmName].assists, avgRating: pm[potmName].rc > 0 ? (pm[potmName].rt / pm[potmName].rc).toFixed(2) : null }
    : null;

  // Best/worst by goal difference (then goals scored).
  const byGd = [...ms].sort((a, b) => (b.goals_for - b.goals_against) - (a.goals_for - a.goals_against) || b.goals_for - a.goals_for);

  return {
    matches: len,
    wins: ms.filter((m) => m.goals_for > m.goals_against).length,
    draws: ms.filter((m) => m.goals_for === m.goals_against).length,
    losses: ms.filter((m) => m.goals_for < m.goals_against).length,
    goalsFor: sum((m) => m.goals_for),
    goalsAgainst: sum((m) => m.goals_against),
    cleanSheets: ms.filter((m) => m.goals_against === 0).length,
    avgPoss: (() => { const pm = ms.filter((m) => m.possession != null && m.possession > 0); return pm.length > 0 ? (pm.reduce((a, m) => a + m.possession!, 0) / pm.length).toFixed(1) : null; })(),
    topScorer: topScorer ? { name: topScorer[0], goals: topScorer[1].goals } : null,
    topAssister: topAssister ? { name: topAssister[0], assists: topAssister[1].assists } : null,
    potm,
    best: byGd[0] ?? null,
    worst: byGd[byGd.length - 1] ?? null,
    list: [...ms].sort((a, b) => (a.match_date ?? '').localeCompare(b.match_date ?? '')),
  };
}
