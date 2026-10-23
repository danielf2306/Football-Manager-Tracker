import * as React from 'react';
import { Sheet } from '@/src/components/ui/Sheet';
import { useFetch } from '../hooks/useFetch';
import { RivalToggleButton } from '../components/RivalToggleButton';
import { usePreferences } from '../hooks/PreferencesProvider';
import { ClubCrest } from '../components/ClubCrest';
import { WdlBar } from '../components/WdlBar';
import { UserRound, ChevronRight } from 'lucide-react';
import '../styles/sheets.css';
import '../styles/home.css';

/* ──────────────────────────────────────────────────────────────────────────
   ManagerProfileSheet — head-to-head record against a rival manager.

   Mirrors the TeamProfileSheet layout: a compact W/D/L KPI block, a
   recent-form strip, the club(s) they were coaching when we met them,
   their most-used formation vs us, and every meeting. Data comes from
   /api/managers/:name?saveId= (already existed; now save-scoped).
   ────────────────────────────────────────────────────────────────────── */

type MgrMatch = {
  id: number;
  season_name?: string | null;
  opponent: string;
  competition: string;
  match_date: string | null;
  goals_for: number;
  goals_against: number;
  venue: 'home' | 'away' | 'neutral' | string;
  opponent_formation: string | null;
};

type MgrResponse = {
  manager: string;
  stats: {
    wins: number;
    draws: number;
    losses: number;
    goalsFor: number;
    goalsAgainst: number;
    totalMatches: number;
  } | null;
  teams: string[];
  formations: Array<{ formation: string; count: number }>;
  matches: MgrMatch[];
};

export type ManagerProfileSheetProps = {
  managerName: string | null;
  saveId?: number;
  onClose: () => void;
  onSelectMatch?: (matchId: number) => void;
  onSelectTeam?: (name: string) => void;
};

export function ManagerProfileSheet({
  managerName,
  saveId,
  onClose,
  onSelectMatch,
  onSelectTeam,
}: ManagerProfileSheetProps) {
  const open = managerName !== null;
  const url =
    open && managerName
      ? `/api/managers/${encodeURIComponent(managerName)}${saveId ? `?saveId=${saveId}` : ''}`
      : null;
  const { data } = useFetch<MgrResponse>(url, { persistKey: url ?? undefined });

  return (
    <Sheet open={open} onClose={onClose} desktopWidth={460} ariaLabel="Manager profile">
      {managerName && (
        <Body data={data ?? null} managerName={managerName} saveId={saveId} onClose={onClose} onSelectMatch={onSelectMatch} onSelectTeam={onSelectTeam} />
      )}
    </Sheet>
  );
}

function Body({
  data,
  managerName,
  saveId,
  onClose,
  onSelectMatch,
  onSelectTeam,
}: {
  data: MgrResponse | null;
  managerName: string;
  saveId?: number;
  onClose: () => void;
  onSelectMatch?: (matchId: number) => void;
  onSelectTeam?: (name: string) => void;
}) {
  const s = data?.stats ?? null;
  const matches = data?.matches ?? [];
  const total = s?.totalMatches ?? 0;

  const lastFive = [...matches]
    .sort((a, b) => (b.match_date ?? '').localeCompare(a.match_date ?? ''))
    .slice(0, 5)
    .map((m) => (m.goals_for > m.goals_against ? 'w' : m.goals_for === m.goals_against ? 'd' : 'l'))
    .reverse();

  const topFormation = data?.formations?.[0] ?? null;
  const { legacy } = usePreferences();

  return (
    <div className="bcast">
      <div className={'rhero blue' + (legacy ? '' : ' mgr-hero')}>
        <button type="button" className="bc-x" style={{ position: 'absolute', top: 12, right: 12 }} onClick={onClose} aria-label="Close">✕</button>
        {legacy ? <div className="emblem" aria-hidden>🎩</div> : <div className="emblem mgr-emblem" aria-hidden><UserRound size={24} /></div>}
        <div style={{ flex: 1, minWidth: 0 }}>
          {!legacy && <div className="rv-eyebrow">Manager</div>}
          <div className="rt">{managerName}</div>
          <div className="rs">{total} {total === 1 ? 'meeting' : 'meetings'}</div>
          <div style={{ marginTop: 8 }}>
            <RivalToggleButton saveId={saveId} managerName={managerName} />
          </div>
        </div>
      </div>

      {total === 0 ? (
        <div className="hint" style={{ textAlign: 'center', padding: 18 }}>
          No matches against {managerName} recorded yet.
        </div>
      ) : (
        <>
          <div className="kpis four">
            <div className="kpi"><div className="v pos">{s!.wins}</div><div className="l">W</div></div>
            <div className="kpi"><div className="v">{s!.draws}</div><div className="l">D</div></div>
            <div className="kpi"><div className="v neg">{s!.losses}</div><div className="l">L</div></div>
            <div className="kpi"><div className="v">{s!.goalsFor}–{s!.goalsAgainst}</div><div className="l">GF–GA</div></div>
          </div>
          {!legacy && <WdlBar w={s!.wins} d={s!.draws} l={s!.losses} />}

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

          {topFormation && (
            <div className="grp">
              <span className="gl">Favourite shape <span className="opt">vs us</span></span>
              <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                {data!.formations.slice(0, 4).map((f, i) => (
                  <span key={f.formation} className={'chip' + (!legacy && i === 0 ? ' mgr-top' : '')}>
                    {f.formation} <span className="opt">· {f.count}</span>
                  </span>
                ))}
              </div>
            </div>
          )}

          {data && data.teams.length > 0 && (
            <div className="grp">
              <span className="gl">Clubs coached <span className="opt">· {data.teams.length}</span></span>
              <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                {data.teams.map((t) => {
                  const tap = onSelectTeam ? () => onSelectTeam(t) : undefined;
                  const Tag: any = tap ? 'button' : 'span';
                  return (
                    <Tag key={t} type={tap ? 'button' : undefined} onClick={tap} className={'chip' + (legacy ? '' : ' mgr-club')}>
                      {!legacy && <ClubCrest name={t} size={22} radius={6} fontSize={8} />}
                      {t}
                      {!legacy && tap && <ChevronRight size={13} color="var(--ink-4)" aria-hidden />}
                    </Tag>
                  );
                })}
              </div>
            </div>
          )}

          <div className="panel">
            <div className="ph"><span className="pt">Every meeting<span className="ct">{matches.length}</span></span></div>
            {[...matches]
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
                  <Tag key={m.id ?? `${m.match_date}-${m.competition}`} type={tap ? 'button' : undefined} className="rrow" onClick={tap}>
                    <div className="rmain">
                      <div className="a">{m.venue === 'home' ? 'Home' : m.venue === 'neutral' ? 'Neutral' : 'Away'} · {m.competition}</div>
                      <div className="b">
                        {[m.season_name, m.opponent, m.match_date ? formatDate(m.match_date) : null].filter(Boolean).join(' · ')}
                      </div>
                    </div>
                    <span className={`score-pill ${result}`}>{m.goals_for}–{m.goals_against}</span>
                  </Tag>
                );
              })}
            {matches.length > 50 && (
              <div className="hint" style={{ padding: '10px 13px', borderTop: '1px solid var(--line-soft)', textAlign: 'center' }}>
                + {matches.length - 50} earlier
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
}
