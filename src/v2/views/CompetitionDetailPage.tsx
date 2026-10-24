import * as React from 'react';
import { isTrophyWin, normTrophyResult } from '../lib/trophyResult';
import { useFetch } from '../hooks/useFetch';
import { TrophyImage } from '../components/TrophyImage';
import { TrophyUploader } from '../components/TrophyUploader';
import { PlayerAvatar } from '../components/PlayerAvatar';
import { playerDisplayName } from '../lib/playerDisplay';
import { useOpenPlayer } from '../hooks/PlayerNav';
import { usePreferences } from '../hooks/PreferencesProvider';
import { competitionAccent } from '../lib/competitionColor';
import { WdlBar } from '../components/WdlBar';
import '../styles/sheets.css';
import '../styles/home.css';

/* ──────────────────────────────────────────────────────────────────────────
   CompetitionDetailPage — a full page inside SaveScope that tells one
   competition's story for the active save. Hero (trophy image + title +
   totals) → KPI row → trophies-won panel → season-by-season table → top
   players in this comp → trophy image uploader.

   Backed by GET /api/saves/:saveId/competitions/:comp (see server.ts).
   Every tap on a season name lifts the parent's season selector; tapping
   a player opens the standard player profile sheet via PlayerNav.
   ────────────────────────────────────────────────────────────────────── */

type SeasonRow = {
  season_id: number;
  season_name: string;
  is_ended: number | boolean;
  matches: number;
  wins: number;
  draws: number;
  losses: number;
  goals_for: number;
  goals_against: number;
  clean_sheets: number;
  trophy_result: string | null;
  trophy_details: string | null;
};

type PlayerLeader = {
  id: number;
  name: string;
  position: string | null;
  shirt_number: number | null;
  nation: string | null;
  fm_id: string | null;
  is_youth: boolean;
  goals: number;
  assists: number;
  apps: number;
  avg_rating: number | null;
  has_photo: boolean;
};

type CompetitionResponse = {
  competition: string;
  totals: {
    matches: number;
    wins: number;
    draws: number;
    losses: number;
    goals_for: number;
    goals_against: number;
    clean_sheets: number;
    titles: number;
    runners_up: number;
    seasons_played: number;
  };
  seasons: SeasonRow[];
  trophyYears: Array<{ season_id: number; season_name: string; details: string | null }>;
  runnerUpYears: Array<{ season_id: number; season_name: string; details: string | null }>;
  topScorers: PlayerLeader[];
  topAssisters: PlayerLeader[];
  bestRated: PlayerLeader[];
  mostApps: PlayerLeader[];
};

const shortSeason = (s: string) => s.replace(/\s*Season$/i, '');

const TROPHY_RESULT_LABEL: Record<string, string> = {
  winner: 'Champions',
  'position-1': 'Champions',
  'position-2': 'Runner-up',
  'position-3': '3rd place',
  'runner-up': 'Runner-up',
  qualified: 'Qualified',
  'not-qualified': 'Not qualified',
};

export type CompetitionDetailPageProps = {
  saveId: number;
  competition: string;
  onBack: () => void;
  onSelectSeason?: (seasonId: number) => void;
};

export function CompetitionDetailPage({
  saveId,
  competition,
  onBack,
  onSelectSeason,
}: CompetitionDetailPageProps) {
  const url = `/api/saves/${saveId}/competitions/${encodeURIComponent(competition)}`;
  const { data, loading, error } = useFetch<CompetitionResponse>(url, { persistKey: url });
  const openPlayer = useOpenPlayer();

  React.useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [competition]);

  const t = data?.totals;
  const seasons = data?.seasons ?? [];
  const trophyYears = data?.trophyYears ?? [];
  const runnerUpYears = data?.runnerUpYears ?? [];
  const topScorers = data?.topScorers ?? [];
  const topAssisters = data?.topAssisters ?? [];
  const bestRated = data?.bestRated ?? [];
  const mostApps = data?.mostApps ?? [];

  const winRate = t && t.matches > 0 ? (t.wins / t.matches) * 100 : 0;
  const gd = t ? t.goals_for - t.goals_against : 0;
  const { legacy } = usePreferences();

  return (
    <div style={{ maxWidth: 880, width: '100%', margin: '0 auto', overflowX: 'clip' }}>
      <div className="bcast" style={{ gap: 18, padding: '16px 16px 48px', minWidth: 0 }}>
        <div>
          <button
            type="button"
            onClick={onBack}
            style={{
              background: 'none', border: 'none', padding: 0, cursor: 'pointer',
              fontSize: 11, fontWeight: 700, letterSpacing: '.14em', textTransform: 'uppercase', color: 'var(--ink-3)',
            }}
          >
            ← Back
          </button>
        </div>

        <div className={'rhero gold' + (legacy ? '' : ' cd-hero')}>
          <div className="emblem" aria-hidden>
            <TrophyImage competition={competition} size={44} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            {!legacy && (
              <div className="cd-eyebrow">
                <i style={{ background: competitionAccent(competition) }} />Competition
              </div>
            )}
            <div className="rt">{competition}</div>
            <div className="rs">
              {t && t.titles > 0
                ? `Won ${t.titles} ${t.titles === 1 ? 'time' : 'times'}`
                : t && t.matches > 0
                  ? `${t.matches} matches played`
                  : 'No history yet'}
              {t && t.runners_up > 0 && ` · ${t.runners_up} runner-up${t.runners_up === 1 ? '' : 's'}`}
              {t && t.seasons_played > 0 && ` · ${t.seasons_played} season${t.seasons_played === 1 ? '' : 's'}`}
            </div>
          </div>
        </div>

        {loading && !data && (
          <div className="hint" style={{ padding: 14, textAlign: 'center' }}>Loading…</div>
        )}
        {error && (
          <div className="hint" style={{ padding: 14, textAlign: 'center', color: 'var(--neg)' }}>
            Failed to load: {error}
          </div>
        )}

        {t && t.matches > 0 && (
          <div className={'kpis' + (legacy ? '' : ' cd-kpis')}>
            <div className="kpi"><div className="v">{t.matches}</div><div className="l">Matches</div></div>
            <div className="kpi">
              <div className="v" style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'center', gap: 10 }}>
                <span style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'center', lineHeight: 1 }}>
                  <span style={legacy ? undefined : { color: 'var(--pos)' }}>{t.wins}</span>
                  <span style={{ fontSize: '.34em', color: 'var(--ink-3)', letterSpacing: '.14em', fontWeight: 700, marginTop: 3 }}>W</span>
                </span>
                <span style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'center', lineHeight: 1 }}>
                  <span>{t.draws}</span>
                  <span style={{ fontSize: '.34em', color: 'var(--ink-3)', letterSpacing: '.14em', fontWeight: 700, marginTop: 3 }}>D</span>
                </span>
                <span style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'center', lineHeight: 1 }}>
                  <span style={legacy ? undefined : { color: 'var(--neg)' }}>{t.losses}</span>
                  <span style={{ fontSize: '.34em', color: 'var(--ink-3)', letterSpacing: '.14em', fontWeight: 700, marginTop: 3 }}>L</span>
                </span>
              </div>
              {!legacy && <WdlBar w={t.wins} d={t.draws} l={t.losses} mini />}
              <div className="l">{winRate.toFixed(0)}% win rate</div>
            </div>
            <div className="kpi">
              <div className="v">{t.goals_for}–{t.goals_against}</div>
              <div className="l">GF · GA ({gd >= 0 ? '+' : ''}{gd})</div>
            </div>
            <div className="kpi"><div className="v" style={legacy ? undefined : { color: 'var(--accent-strong, var(--accent))' }}>{t.clean_sheets}</div><div className="l">Clean sheets</div></div>
          </div>
        )}

        {trophyYears.length + runnerUpYears.length > 0 && (
          <div className="panel gold">
            <div className="ph">
              <span className="pt">
                Silverware
                <span className="ct">
                  {trophyYears.length} title{trophyYears.length === 1 ? '' : 's'}
                </span>
              </span>
            </div>
            {trophyYears.map((y, i) => {
              const tap = onSelectSeason ? () => onSelectSeason(y.season_id) : undefined;
              const Tag: any = tap ? 'button' : 'div';
              return (
                <Tag key={`w-${y.season_id}`} type={tap ? 'button' : undefined} className="rrow" onClick={tap}>
                  <span className="rk medal">{['①', '②', '③'][i] ?? i + 1}</span>
                  <div className="rmain">
                    <div className="a">{shortSeason(y.season_name)}</div>
                    <div className="b">{y.details ?? 'FM season'}</div>
                  </div>
                  <span className="rval gold">Champions</span>
                </Tag>
              );
            })}
            {runnerUpYears.map((y) => {
              const tap = onSelectSeason ? () => onSelectSeason(y.season_id) : undefined;
              const Tag: any = tap ? 'button' : 'div';
              return (
                <Tag key={`r-${y.season_id}`} type={tap ? 'button' : undefined} className="rrow" onClick={tap}>
                  <span className="rk">🥈</span>
                  <div className="rmain">
                    <div className="a">{shortSeason(y.season_name)}</div>
                    <div className="b">{y.details ?? 'FM season'}</div>
                  </div>
                  <span className="rval">Runner-up</span>
                </Tag>
              );
            })}
          </div>
        )}

        {seasons.length > 0 && (
          <div className="panel">
            <div className="ph">
              <span className="pt">
                Season by season
                <span className="ct">
                  {seasons.length} season{seasons.length === 1 ? '' : 's'}
                </span>
              </span>
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'minmax(0, 1fr) auto auto auto auto',
                gap: '6px 10px',
                padding: '10px 14px',
                fontSize: 12,
                alignItems: 'center',
                minWidth: 0,
              }}
            >
              <div style={{ fontSize: 10, textTransform: 'uppercase', letterSpacing: '.14em', color: 'var(--ink-3)', fontWeight: 700 }}>Season</div>
              <div style={{ fontSize: 10, textTransform: 'uppercase', letterSpacing: '.14em', color: 'var(--ink-3)', fontWeight: 700, textAlign: 'right' }}>P</div>
              <div style={{ fontSize: 10, textTransform: 'uppercase', letterSpacing: '.14em', color: 'var(--ink-3)', fontWeight: 700, textAlign: 'right' }}>W–D–L</div>
              <div style={{ fontSize: 10, textTransform: 'uppercase', letterSpacing: '.14em', color: 'var(--ink-3)', fontWeight: 700, textAlign: 'right' }}>GF–GA</div>
              <div style={{ fontSize: 10, textTransform: 'uppercase', letterSpacing: '.14em', color: 'var(--ink-3)', fontWeight: 700, textAlign: 'right' }}>Result</div>
              {seasons.map((s) => {
                const tap = onSelectSeason ? () => onSelectSeason(s.season_id) : undefined;
                const win = isTrophyWin(s.trophy_result);
                const resultLabel = s.trophy_result
                  ? (TROPHY_RESULT_LABEL[normTrophyResult(s.trophy_result)] ?? s.trophy_result.replace(/-/g, ' '))
                  : '';
                const Tag: any = tap ? 'button' : 'div';
                return (
                  <React.Fragment key={s.season_id}>
                    <Tag
                      type={tap ? 'button' : undefined}
                      onClick={tap}
                      style={{
                        gridColumn: '1 / -1',
                        display: 'grid',
                        gridTemplateColumns: 'subgrid',
                        gap: 10,
                        padding: '8px 0',
                        borderTop: '1px solid var(--line-soft)',
                        background: 'none',
                        border: 'none',
                        borderTopColor: 'var(--line-soft)',
                        borderTopStyle: 'solid',
                        borderTopWidth: 1,
                        color: 'inherit',
                        textAlign: 'left',
                        cursor: tap ? 'pointer' : 'default',
                        font: 'inherit',
                        minWidth: 0,
                      }}
                    >
                      <div style={{ minWidth: 0, overflow: 'hidden' }}>
                        <div style={{ fontWeight: 700, color: 'var(--ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{shortSeason(s.season_name)}</div>
                        {resultLabel && (
                          <div style={{ fontSize: 10, color: win ? 'var(--gold, #fbbf24)' : 'var(--ink-3)', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {resultLabel}
                          </div>
                        )}
                      </div>
                      <div style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{s.matches}</div>
                      <div style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                        {s.wins}-{s.draws}-{s.losses}
                      </div>
                      <div style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                        {s.goals_for}-{s.goals_against}
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        {win ? <TrophyImage competition={competition} size={16} /> : <span style={{ color: 'var(--ink-3)' }}>—</span>}
                      </div>
                    </Tag>
                  </React.Fragment>
                );
              })}
            </div>
          </div>
        )}

        {(topScorers.length > 0 || topAssisters.length > 0 || bestRated.length > 0 || mostApps.length > 0) && (
          <div className="panel">
            <div className="ph"><span className="pt">Top players in {competition}</span></div>
            {/* Broadcast: a 2×2 grid on desktop, top 3 of each list. */}
            <div className={legacy ? undefined : 'cd-leaders'}>
            <PlayerLeaderList label="Top scorers" unit="G" rows={legacy ? topScorers : topScorers.slice(0, 3)} valueOf={(p) => p.goals} openPlayer={openPlayer} />
            <PlayerLeaderList label="Top assisters" unit="A" rows={legacy ? topAssisters : topAssisters.slice(0, 3)} valueOf={(p) => p.assists} openPlayer={openPlayer} />
            <PlayerLeaderList
              label="Best rated"
              unit="AVG"
              rows={legacy ? bestRated : bestRated.slice(0, 3)}
              valueOf={(p) => (p.avg_rating != null ? Number(p.avg_rating.toFixed(2)) : 0)}
              openPlayer={openPlayer}
            />
            <PlayerLeaderList label="Most apps" unit="APPS" rows={legacy ? mostApps : mostApps.slice(0, 3)} valueOf={(p) => p.apps} openPlayer={openPlayer} />
            </div>
          </div>
        )}

        <TrophyUploader competition={competition} />
      </div>
    </div>
  );
}

function PlayerLeaderList({
  label,
  unit,
  rows,
  valueOf,
  openPlayer,
}: {
  label: string;
  unit: string;
  rows: PlayerLeader[];
  valueOf: (p: PlayerLeader) => number;
  openPlayer: ((name: string) => void) | null;
}) {
  if (rows.length === 0) return null;
  return (
    <div style={{ padding: '10px 14px', borderTop: '1px solid var(--line-soft)' }}>
      <div style={{ fontSize: 10, textTransform: 'uppercase', letterSpacing: '.14em', color: 'var(--ink-3)', fontWeight: 700, marginBottom: 8 }}>
        {label}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {rows.map((p, i) => {
          const tap = openPlayer ? () => openPlayer(p.name) : undefined;
          const Tag: any = tap ? 'button' : 'div';
          return (
            <Tag
              key={p.id}
              type={tap ? 'button' : undefined}
              onClick={tap}
              style={{
                display: 'flex', alignItems: 'center', gap: 10,
                background: 'none', border: 'none', padding: '2px 0',
                color: 'inherit', textAlign: 'left',
                cursor: tap ? 'pointer' : 'default',
                font: 'inherit',
              }}
            >
              <span
                style={{
                  width: 20, height: 20, fontSize: 11, fontWeight: 800,
                  color: 'var(--ink-3)', textAlign: 'center', flexShrink: 0,
                }}
              >
                {i + 1}
              </span>
              <PlayerAvatar playerId={p.id} name={p.name} shirtNumber={p.shirt_number} size={30} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {playerDisplayName(p.name)}
                </div>
                <div style={{ fontSize: 10, color: 'var(--ink-3)', fontWeight: 700 }}>
                  {p.apps} app{p.apps === 1 ? '' : 's'}
                  {p.position ? ` · ${p.position}` : ''}
                </div>
              </div>
              <div style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 800, fontSize: 14, color: 'var(--ink)' }}>
                {valueOf(p)}
                <span style={{ fontSize: 9, color: 'var(--ink-3)', marginLeft: 3, letterSpacing: '.1em' }}>{unit}</span>
              </div>
            </Tag>
          );
        })}
      </div>
    </div>
  );
}
