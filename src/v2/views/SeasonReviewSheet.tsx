import * as React from 'react';
import {
  Sheet,
  SheetTitle,
  SheetDescription,
  SheetCloseButton,
} from '@/src/components/ui/Sheet';
import { useFetch } from '../hooks/useFetch';
import { playerDisplayName } from '../lib/playerDisplay';
import '../styles/sheets.css';

/* ──────────────────────────────────────────────────────────────────────────
   SeasonReviewSheet — one season recap in the Broadcast layout: trophy chips,
   season awards, overview KPIs, a delta panel vs last season, and the
   per-competition leaders. Same /api/seasons/:id/summary fetch + props.
   ────────────────────────────────────────────────────────────────────── */

type SeasonAggregate = {
  totalMatches: number;
  wins: number;
  draws: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
  cleanSheets: number;
  avgPossession: number;
  avgXg: number;
  winRate: number;
  topScorer: { name: string; goals: number } | null;
  topAssister: { name: string; assists: number } | null;
  topRated: { name: string; avgRating: number } | null;
};

type SummaryResponse = {
  current?: SeasonAggregate;
  previous?: { season: { id: number; name: string }; data: SeasonAggregate };
  trophies?: Array<{ id: number; competition: string; result: string; details: string | null }>;
  competitions?: Array<{ id: number; competition: string }>;
  competitionLeaders?: Record<
    string,
    {
      matches: number;
      topScorer: { name: string; goals: number } | null;
      topAssister: { name: string; assists: number } | null;
      topRated: { name: string; avgRating: number } | null;
    }
  >;
};

export type SeasonReviewSheetProps = {
  open: boolean;
  seasonId: number | null;
  seasonName: string | null;
  onClose: () => void;
  onSelectPlayer?: (name: string) => void;
};

const TROPHY_RESULT_LABEL: Record<string, string> = {
  winner: 'Winner',
  'position-1': 'Champions',
  'position-2': 'Runner-up',
  'position-3': '3rd place',
  'runner-up': 'Runner-up',
  qualified: 'Qualified',
  'not-qualified': 'Not qualified',
};

export function SeasonReviewSheet({
  open,
  seasonId,
  seasonName,
  onClose,
  onSelectPlayer,
}: SeasonReviewSheetProps) {
  const url = open && seasonId != null ? `/api/seasons/${seasonId}/summary` : null;
  const { data, loading } = useFetch<SummaryResponse>(url, { persistKey: url ?? undefined });

  const current = data?.current ?? null;
  const previous = data?.previous ?? null;
  const trophies = data?.trophies ?? [];
  const leaders = data?.competitionLeaders ?? null;

  return (
    <Sheet
      open={open}
      onClose={onClose}
      desktopWidth={520}
      ariaLabel="Season review"
      header={
        <>
          <div className="bc-head">
            <div className="min-w-0">
              <SheetTitle className="bc-title">Season review</SheetTitle>
              <SheetDescription className="bc-desc">
                {seasonName ?? 'Recap'}{previous?.season && ` · vs ${previous.season.name}`}
              </SheetDescription>
            </div>
          </div>
          <SheetCloseButton><span className="bc-x" aria-hidden>✕</span></SheetCloseButton>
        </>
      }
    >
      <div className="bcast">
        {loading && !data ? (
          <div className="hint" style={{ textAlign: 'center', padding: 18 }}>Crunching the season…</div>
        ) : !current ? (
          <div className="hint" style={{ textAlign: 'center', padding: 18 }}>No matches recorded for this season yet.</div>
        ) : (
          <>
            {trophies.length > 0 && (
              <div className="grp">
                <span className="lab gold">Trophies &amp; results</span>
                <div className="tchips">
                  {trophies.map((t) => {
                    const win = t.result === 'winner' || t.result === 'position-1';
                    const runnerUp = t.result === 'runner-up' || t.result === 'position-2';
                    const icon = win ? '🏆' : runnerUp ? '🥈' : '🏅';
                    const label = TROPHY_RESULT_LABEL[t.result] ?? t.result.replace(/-/g, ' ');
                    return (
                      <div className={'tchip' + (win ? ' win' : '')} key={t.id}>
                        <span className="ti" aria-hidden>{icon}</span>
                        <div>
                          <div className="tn">{t.competition}</div>
                          <div className="tr">{label}{t.details ? ` · ${t.details}` : ''}</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {(current.topScorer || current.topAssister || current.topRated) && (
              <div className="grp">
                <span className="lab">Season awards</span>
                <div className="awards">
                  {current.topScorer && <Award role="Top scorer" tint="gold" name={playerDisplayName(current.topScorer.name)} value={current.topScorer.goals} unit="G" onClick={onSelectPlayer ? () => onSelectPlayer(current.topScorer!.name) : undefined} />}
                  {current.topAssister && <Award role="Top assister" tint="blue" name={playerDisplayName(current.topAssister.name)} value={current.topAssister.assists} unit="A" onClick={onSelectPlayer ? () => onSelectPlayer(current.topAssister!.name) : undefined} />}
                  {current.topRated && <Award role="Top rated" tint="purple" name={playerDisplayName(current.topRated.name)} value={current.topRated.avgRating.toFixed(2)} onClick={onSelectPlayer ? () => onSelectPlayer(current.topRated!.name) : undefined} />}
                </div>
              </div>
            )}

            <div className="grp">
              <span className="lab">Season overview</span>
              <div className="kpis c4">
                <div className="kpi"><div className="v">{current.totalMatches}</div><div className="l">Matches</div></div>
                <div className="kpi"><div className="v pos">{current.wins}</div><div className="l">Wins</div></div>
                <div className="kpi"><div className="v">{current.draws}</div><div className="l">Draws</div></div>
                <div className="kpi"><div className="v neg">{current.losses}</div><div className="l">Losses</div></div>
                <div className="kpi"><div className="v">{current.goalsFor}</div><div className="l">GF</div></div>
                <div className="kpi"><div className="v neg">{current.goalsAgainst}</div><div className="l">GA</div></div>
                <div className="kpi"><div className="v pos">{current.cleanSheets}</div><div className="l">Clean</div></div>
                <div className="kpi"><div className="v blue">{current.winRate.toFixed(1)}%</div><div className="l">Win</div></div>
              </div>
            </div>

            {previous ? (
              <div className="panel">
                <div className="ph"><span className="pt">vs {previous.season.name}</span></div>
                {buildDeltaRows(current, previous.data).map((r) => (
                  <div className="drow" key={r.label}>
                    <div>
                      <div className="dl">{r.label}</div>
                      <div className="dv num">{r.curr}</div>
                      <div className="dp">prev: {r.prev}</div>
                    </div>
                    <span className={'delta ' + (r.positive ? 'up' : r.negative ? 'down' : 'flat')}>
                      {r.positive ? '▲' : r.negative ? '▼' : '—'} {Math.abs(r.delta).toFixed(r.delta % 1 === 0 ? 0 : 2)}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="grp">
                <span className="lab">vs previous season</span>
                <div className="hint" style={{ textAlign: 'center', padding: 14 }}>No earlier season recorded for this team.</div>
              </div>
            )}

            {leaders && Object.keys(leaders).length > 0 && (
              <div className="grp">
                <span className="lab">Competition leaders</span>
                {Object.entries(leaders).map(([comp, cl]) => (
                  <div className="panel" key={comp}>
                    <div className="ph"><span className="pt">{comp}<span className="ct">{cl.matches} matches</span></span></div>
                    <div className="awards" style={{ padding: 11 }}>
                      <Award role="Top scorer" tint="gold" name={cl.topScorer?.name ?? '—'} value={cl.topScorer ? cl.topScorer.goals : '—'} unit={cl.topScorer ? 'G' : undefined} onClick={cl.topScorer && onSelectPlayer ? () => onSelectPlayer(cl.topScorer!.name) : undefined} />
                      <Award role="Top assister" tint="blue" name={cl.topAssister?.name ?? '—'} value={cl.topAssister ? cl.topAssister.assists : '—'} unit={cl.topAssister ? 'A' : undefined} onClick={cl.topAssister && onSelectPlayer ? () => onSelectPlayer(cl.topAssister!.name) : undefined} />
                      <Award role="Top rated" tint="purple" name={cl.topRated?.name ?? '—'} value={cl.topRated ? cl.topRated.avgRating.toFixed(2) : '—'} onClick={cl.topRated && onSelectPlayer ? () => onSelectPlayer(cl.topRated!.name) : undefined} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </Sheet>
  );
}

function Award({
  role,
  tint,
  name,
  value,
  unit,
  onClick,
}: {
  role: string;
  tint: 'gold' | 'blue' | 'purple';
  name: string;
  value: React.ReactNode;
  unit?: string;
  onClick?: () => void;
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

function buildDeltaRows(
  current: SeasonAggregate,
  prev: SeasonAggregate,
): Array<{ label: string; curr: string; prev: string; delta: number; positive: boolean; negative: boolean }> {
  const gpm = (s: SeasonAggregate) => (s.totalMatches > 0 ? s.goalsFor / s.totalMatches : 0);
  const cpm = (s: SeasonAggregate) => (s.totalMatches > 0 ? s.goalsAgainst / s.totalMatches : 0);
  const raw: Array<{ label: string; curr: string; prev: string; delta: number; invert?: boolean }> = [
    { label: 'Win rate', curr: `${current.winRate.toFixed(1)}%`, prev: `${prev.winRate.toFixed(1)}%`, delta: current.winRate - prev.winRate },
    { label: 'Goals / match', curr: gpm(current).toFixed(2), prev: gpm(prev).toFixed(2), delta: gpm(current) - gpm(prev) },
    { label: 'Conceded / match', curr: cpm(current).toFixed(2), prev: cpm(prev).toFixed(2), delta: cpm(current) - cpm(prev), invert: true },
    { label: 'Avg possession', curr: `${current.avgPossession.toFixed(1)}%`, prev: `${prev.avgPossession.toFixed(1)}%`, delta: current.avgPossession - prev.avgPossession },
    { label: 'Avg xG', curr: current.avgXg.toFixed(2), prev: prev.avgXg.toFixed(2), delta: current.avgXg - prev.avgXg },
    { label: 'Clean sheets', curr: String(current.cleanSheets), prev: String(prev.cleanSheets), delta: current.cleanSheets - prev.cleanSheets },
  ];
  return raw.map((r) => ({
    label: r.label,
    curr: r.curr,
    prev: r.prev,
    delta: r.delta,
    positive: r.invert ? r.delta < 0 : r.delta > 0,
    negative: r.invert ? r.delta > 0 : r.delta < 0,
  }));
}
