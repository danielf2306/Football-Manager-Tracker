import * as React from 'react';
import { Sheet } from '@/src/components/ui/Sheet';
import { useFetch } from '../hooks/useFetch';
import type { FullMatch } from './MatchDetailSheet';
import '../styles/sheets.css';

/* ──────────────────────────────────────────────────────────────────────────
   TeamProfileSheet — head-to-head vs one opponent, in the Broadcast blue
   record-hero layout: aggregate W/D/L + GF–GA KPIs, recent form, stadium /
   manager splits, and every meeting. Same props + the same H2H fetch.
   ────────────────────────────────────────────────────────────────────── */

type H2HMatch = {
  id: number;
  opponent: string;
  competition: string;
  goals_for: number;
  goals_against: number;
  match_date: string | null;
  venue: 'home' | 'away' | 'neutral';
  season_id: number;
  season_name?: string | null;
  opponent_manager?: string | null;
  stadium?: string | null;
};

type H2HResponse = {
  matches?: H2HMatch[];
  record?: {
    wins: number;
    draws: number;
    losses: number;
    goalsFor: number;
    goalsAgainst: number;
    totalMatches: number;
  };
};

export type TeamProfileSheetProps = {
  teamName: string | null;
  matches: FullMatch[];
  clubName: string | null;
  saveId?: number;
  onClose: () => void;
  onSelectMatch?: (matchId: number) => void;
};

export function TeamProfileSheet({
  teamName,
  matches,
  clubName,
  saveId,
  onClose,
  onSelectMatch,
}: TeamProfileSheetProps) {
  const open = teamName !== null;
  const vs = React.useMemo(
    () => (teamName ? matches.filter((m) => m.opponent === teamName) : []),
    [matches, teamName],
  );
  const isSelf = !!(clubName && teamName && clubName === teamName);

  const url =
    open && teamName && clubName && !isSelf
      ? `/api/teams/${encodeURIComponent(clubName)}/opponents/${encodeURIComponent(teamName)}${saveId ? `?saveId=${saveId}` : ''}`
      : null;
  const { data: h2h } = useFetch<H2HResponse>(url, { persistKey: url ?? undefined });

  return (
    <Sheet open={open} onClose={onClose} desktopWidth={460} ariaLabel="Team profile">
      {teamName && (
        <Body teamName={teamName} matches={vs} isSelf={isSelf} h2h={h2h ?? null} onClose={onClose} onSelectMatch={onSelectMatch} />
      )}
    </Sheet>
  );
}

function Body({
  teamName,
  matches,
  isSelf,
  h2h,
  onClose,
  onSelectMatch,
}: {
  teamName: string;
  matches: FullMatch[];
  isSelf: boolean;
  h2h: H2HResponse | null;
  onClose: () => void;
  onSelectMatch?: (matchId: number) => void;
}) {
  const summary = React.useMemo(() => summarize(matches), [matches]);
  const allTime = h2h?.record ?? null;
  const allTimeMatches = h2h?.matches ?? [];

  const projectedMatches = allTimeMatches.length > 0 ? allTimeMatches : matches;
  const useAllTime = !!(allTime && allTime.totalMatches > matches.length);
  const primary = useAllTime
    ? { w: allTime!.wins, d: allTime!.draws, l: allTime!.losses, gf: allTime!.goalsFor, ga: allTime!.goalsAgainst, total: allTime!.totalMatches }
    : { w: summary.wins, d: summary.draws, l: summary.losses, gf: summary.goals_for, ga: summary.goals_against, total: matches.length };

  const stadiumSplits = aggregate(projectedMatches, (m) => m.stadium ?? null);
  const managerSplits = aggregate(projectedMatches, (m) => m.opponent_manager ?? null);

  const lastFive = [...projectedMatches]
    .sort((a, b) => (b.match_date ?? '').localeCompare(a.match_date ?? ''))
    .slice(0, 5)
    .map((m) => (m.goals_for > m.goals_against ? 'w' : m.goals_for === m.goals_against ? 'd' : 'l'))
    .reverse();

  const empty = matches.length === 0 && allTimeMatches.length === 0;

  return (
    <div className="bcast">
      <div className="rhero blue">
        <button type="button" className="bc-x" style={{ position: 'absolute', top: 12, right: 12 }} onClick={onClose} aria-label="Close">✕</button>
        <div className="emblem" aria-hidden>⚔️</div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="rt">vs {teamName}</div>
          <div className="rs">{isSelf ? 'This is your club' : `${primary.total} ${primary.total === 1 ? 'meeting' : 'meetings'}`}</div>
        </div>
      </div>

      {empty ? (
        <div className="hint" style={{ textAlign: 'center', padding: 18 }}>
          {isSelf ? 'No matches against yourself — pick another club from the table.' : `No matches against ${teamName} recorded yet.`}
        </div>
      ) : (
        <>
          <div className="kpis four">
            <div className="kpi"><div className="v pos">{primary.w}</div><div className="l">W</div></div>
            <div className="kpi"><div className="v">{primary.d}</div><div className="l">D</div></div>
            <div className="kpi"><div className="v neg">{primary.l}</div><div className="l">L</div></div>
            <div className="kpi"><div className="v">{primary.gf}–{primary.ga}</div><div className="l">GF–GA</div></div>
          </div>

          {useAllTime && matches.length > 0 && (
            <div className="grp">
              <span className="gl">This season <span className="opt">· {matches.length}</span></span>
              <div className="kpis four">
                <div className="kpi"><div className="v pos">{summary.wins}</div><div className="l">W</div></div>
                <div className="kpi"><div className="v">{summary.draws}</div><div className="l">D</div></div>
                <div className="kpi"><div className="v neg">{summary.losses}</div><div className="l">L</div></div>
                <div className="kpi"><div className="v">{summary.goals_for}–{summary.goals_against}</div><div className="l">GF–GA</div></div>
              </div>
            </div>
          )}

          {lastFive.length > 0 && (
            <div className="grp">
              <span className="gl">Form <span className="opt">· last {lastFive.length}</span></span>
              <div className="row" style={{ gap: 6 }}>
                {lastFive.map((r, i) => (
                  <span key={i} className={`score-pill ${r}`}>{r.toUpperCase()}</span>
                ))}
              </div>
            </div>
          )}

          {stadiumSplits.length > 0 && (
            <div className="panel">
              <div className="ph"><span className="pt">Stadium splits</span></div>
              {stadiumSplits.map((s) => <SplitRow key={s.label} row={s} />)}
            </div>
          )}

          {managerSplits.length > 0 && (
            <div className="panel">
              <div className="ph"><span className="pt">Manager splits</span></div>
              {managerSplits.map((s) => <SplitRow key={s.label} row={s} />)}
            </div>
          )}

          <div className="panel">
            <div className="ph"><span className="pt">Every meeting<span className="ct">{projectedMatches.length}</span></span></div>
            {[...projectedMatches]
              .sort((a, b) => {
                const ad = a.match_date ?? '';
                const bd = b.match_date ?? '';
                if (ad === bd) return (b.id ?? 0) - (a.id ?? 0);
                return bd.localeCompare(ad);
              })
              .slice(0, 50)
              .map((m) => {
                const result = m.goals_for > m.goals_against ? 'w' : m.goals_for === m.goals_against ? 'd' : 'l';
                const tap = onSelectMatch && m.id != null ? () => onSelectMatch(m.id!) : undefined;
                const Tag: any = tap ? 'button' : 'div';
                return (
                  <Tag key={m.id ?? `${m.match_date}-${m.competition}-${m.goals_for}`} type={tap ? 'button' : undefined} className="rrow" onClick={tap}>
                    <div className="rmain">
                      <div className="a">{m.venue === 'home' ? 'Home' : m.venue === 'neutral' ? 'Neutral' : 'Away'} · {m.competition}</div>
                      <div className="b">{[(m as any).season_name, m.match_date ? formatDate(m.match_date) : null].filter(Boolean).join(' · ')}</div>
                    </div>
                    <span className={`score-pill ${result}`}>{m.goals_for}–{m.goals_against}</span>
                  </Tag>
                );
              })}
            {projectedMatches.length > 50 && (
              <div className="hint" style={{ padding: '10px 13px', borderTop: '1px solid var(--line-soft)', textAlign: 'center' }}>
                + {projectedMatches.length - 50} earlier
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function SplitRow({ row }: { row: { label: string; played: number; wins: number; draws: number; losses: number; gf: number; ga: number; winRate: number }; key?: React.Key }) {
  return (
    <div className="rrow">
      <div className="rmain">
        <div className="a">{row.label}</div>
        <div className="b">{row.played}P · {row.wins}W {row.draws}D {row.losses}L · {row.gf}–{row.ga}</div>
      </div>
      <span className="rval">{row.winRate.toFixed(0)}%</span>
    </div>
  );
}

function aggregate(
  matches: Array<{ venue?: string; goals_for: number; goals_against: number }>,
  bucketKey: (m: any) => string | null,
): Array<{ label: string; played: number; wins: number; draws: number; losses: number; gf: number; ga: number; winRate: number }> {
  const map = new Map<string, { label: string; played: number; wins: number; draws: number; losses: number; gf: number; ga: number }>();
  for (const m of matches) {
    const key = bucketKey(m);
    if (!key) continue;
    const slot = map.get(key) ?? { label: key, played: 0, wins: 0, draws: 0, losses: 0, gf: 0, ga: 0 };
    slot.played += 1;
    if (m.goals_for > m.goals_against) slot.wins += 1;
    else if (m.goals_for === m.goals_against) slot.draws += 1;
    else slot.losses += 1;
    slot.gf += m.goals_for;
    slot.ga += m.goals_against;
    map.set(key, slot);
  }
  return Array.from(map.values())
    .map((s) => ({ ...s, winRate: s.played > 0 ? (s.wins / s.played) * 100 : 0 }))
    .sort((a, b) => b.played - a.played);
}

type H2HSummary = { wins: number; draws: number; losses: number; goals_for: number; goals_against: number };

function summarize(matches: FullMatch[]): H2HSummary {
  const s: H2HSummary = { wins: 0, draws: 0, losses: 0, goals_for: 0, goals_against: 0 };
  for (const m of matches) {
    s.goals_for += m.goals_for;
    s.goals_against += m.goals_against;
    if (m.goals_for > m.goals_against) s.wins++;
    else if (m.goals_for === m.goals_against) s.draws++;
    else s.losses++;
  }
  return s;
}

function formatDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  return d.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
}
