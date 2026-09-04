import * as React from 'react';
import { Sheet } from '@/src/components/ui/Sheet';
import { useFetch } from '../hooks/useFetch';
import '../styles/sheets.css';

/* ──────────────────────────────────────────────────────────────────────────
   StadiumDetailSheet — a venue's full record in the Broadcast layout: a blue
   record hero, the FM / home / away / real-world / combined aggregates as KPI
   blocks, then the match list (each row drills into MatchDetailSheet). Same
   props + the same /api/stadiums/by-name/:name/details fetch.
   ────────────────────────────────────────────────────────────────────── */

type Aggregate = {
  matches: number;
  wins: number;
  draws: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
  cleanSheets?: number;
  winRate: number;
};

type StadiumMatch = {
  id: number;
  opponent: string;
  competition: string;
  match_date: string | null;
  goals_for: number;
  goals_against: number;
  venue: 'home' | 'away' | 'neutral';
  season_id: number;
  season_name: string | null;
};

type Response = {
  stadium: {
    id: number;
    name: string;
    city: string | null;
    country: string | null;
    capacity: number | null;
    team_name: string | null;
  };
  fm: { all: Aggregate; home: Aggregate; away: Aggregate; neutral: Aggregate };
  realWorld: Aggregate & { notes?: string };
  combined: Aggregate;
  matches: StadiumMatch[];
};

export type StadiumDetailSheetProps = {
  open: boolean;
  stadiumName: string | null;
  /** Optional — used to scope the request to the active team when set. */
  teamName?: string | null;
  onClose: () => void;
  onSelectMatch?: (id: number) => void;
};

export function StadiumDetailSheet({
  open,
  stadiumName,
  teamName,
  onClose,
  onSelectMatch,
}: StadiumDetailSheetProps) {
  const url =
    open && stadiumName
      ? `/api/stadiums/by-name/${encodeURIComponent(stadiumName)}/details${teamName ? `?team=${encodeURIComponent(teamName)}` : ''}`
      : null;
  const { data, loading } = useFetch<Response>(url, { persistKey: url ?? undefined });

  const location = data?.stadium?.city
    ? `${data.stadium.city}${data.stadium.country ? `, ${data.stadium.country}` : ''}`
    : null;
  const cap = data?.stadium?.capacity ? `${data.stadium.capacity.toLocaleString()} cap` : null;
  const sub = [location, cap].filter(Boolean).join(' · ') || (data ? `${data.matches?.length ?? 0} matches` : '');

  return (
    <Sheet open={open} onClose={onClose} desktopWidth={480} ariaLabel="Stadium details">
      <div className="bcast">
        <div className="rhero blue">
          <button type="button" className="bc-x" style={{ position: 'absolute', top: 12, right: 12 }} onClick={onClose} aria-label="Close">✕</button>
          <div className="emblem" aria-hidden>🏟️</div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="rt">{stadiumName ?? 'Stadium'}</div>
            <div className="rs">{sub}</div>
          </div>
        </div>

        {loading && !data ? (
          <div className="hint" style={{ textAlign: 'center', padding: 18 }}>Loading…</div>
        ) : !data ? (
          <div className="hint" style={{ textAlign: 'center', padding: 18 }}>Couldn't load this stadium's records.</div>
        ) : (
          <>
            <AggBlock label="FM record" agg={data.fm.all} />
            {data.fm.home.matches > 0 && <AggBlock label="Home venue" agg={data.fm.home} />}
            {data.fm.away.matches > 0 && <AggBlock label="Away venue" agg={data.fm.away} />}
            {data.realWorld.matches > 0 && <AggBlock label="Real world" agg={data.realWorld} />}
            {data.realWorld.matches > 0 && data.fm.all.matches > 0 && <AggBlock label="Combined" agg={data.combined} />}

            <div className="panel">
              <div className="ph"><span className="pt">Matches<span className="ct">{data.matches.length}</span></span></div>
              {data.matches.slice(0, 50).map((m) => {
                const result = m.goals_for > m.goals_against ? 'w' : m.goals_for === m.goals_against ? 'd' : 'l';
                const tap = onSelectMatch ? () => onSelectMatch(m.id) : undefined;
                const Tag: any = tap ? 'button' : 'div';
                return (
                  <Tag key={m.id} type={tap ? 'button' : undefined} className="rrow" onClick={tap}>
                    <div className="rmain">
                      <div className="a">{m.venue === 'home' ? 'vs' : m.venue === 'neutral' ? 'v' : '@'} {m.opponent}</div>
                      <div className="b">
                        {m.competition}
                        {m.match_date && ` · ${formatDate(m.match_date)}`}
                        {m.season_name && ` · ${m.season_name}`}
                      </div>
                    </div>
                    <span className={`score-pill ${result}`}>{m.goals_for}–{m.goals_against}</span>
                  </Tag>
                );
              })}
              {data.matches.length > 50 && (
                <div className="hint" style={{ padding: '10px 13px', borderTop: '1px solid var(--line-soft)', textAlign: 'center' }}>
                  + {data.matches.length - 50} earlier matches
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </Sheet>
  );
}

function AggBlock({ label, agg }: { label: string; agg: Aggregate }) {
  return (
    <div className="grp">
      <span className="gl">{label}</span>
      <div className="kpis four">
        <div className="kpi"><div className="v">{agg.matches}</div><div className="l">Played</div></div>
        <div className="kpi"><div className="v">{agg.wins}–{agg.draws}–{agg.losses}</div><div className="l">W–D–L</div></div>
        <div className="kpi"><div className="v">{agg.goalsFor}–{agg.goalsAgainst}</div><div className="l">Goals</div></div>
        <div className="kpi"><div className="v blue">{agg.winRate}%</div><div className="l">Win</div></div>
      </div>
    </div>
  );
}

function formatDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  return `${m[3]}/${m[2]}/${m[1].slice(2)}`;
}
