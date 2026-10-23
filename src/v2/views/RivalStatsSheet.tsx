import * as React from 'react';
import { Sheet } from '@/src/components/ui/Sheet';
import { clubBrandColors } from '../lib/clubColor';
import { readableForeground } from '../lib/colorNames';
import { playerDisplayName } from '../lib/playerDisplay';
import { usePreferences } from '../hooks/PreferencesProvider';
import { ClubCrest } from '../components/ClubCrest';
import { WdlBar } from '../components/WdlBar';
import '../styles/sheets.css';
import '../styles/home.css';

/* ──────────────────────────────────────────────────────────────────────────
   RivalStatsSheet — the deep dive on one save-scoped rival. Loads
   /api/saves/:saveId/rivals/:rivalId/stats in one round-trip and renders:

     - Hero card in the rival's colours with overall W/D/L + goal diff
     - Form arrow (last 10, newest → oldest)
     - Notable meetings (biggest win, worst loss, highest-scoring)
     - Streaks (current + longest win/lose/unbeaten/winless)
     - By season, competition, venue, manager
     - Our scorers vs them / their scorers vs us
     - Full meeting log grouped by season, tap-through to match detail

   The sheet is opened from the Rivals card's expanded row via
   `onOpenStats` → HomeView → SaveScope.
   ────────────────────────────────────────────────────────────────────── */

type Record = { wins: number; draws: number; losses: number; goalsFor: number; goalsAgainst: number; totalMatches: number };
type MeetingRow = {
  id: number; competition: string | null; match_date: string | null;
  venue: string | null; stadium: string | null;
  goals_for: number; goals_against: number;
  opponent_manager: string | null;
};
type SeasonBlock = {
  season_id: number; season_name: string;
  played: number; wins: number; draws: number; losses: number; gf: number; ga: number;
  meetings: MeetingRow[];
};
type Notable = {
  id: number; season_name: string;
  competition: string | null; match_date: string | null;
  venue: string | null;
  goals_for: number; goals_against: number;
} | null;

type StatsResponse = {
  rival: { id: number; save_id: number; club_name: string | null; manager_name: string | null };
  overall: Record;
  form: Array<'W' | 'D' | 'L'>;
  notable: {
    biggest_win: Notable;
    worst_loss: Notable;
    highest_scoring: Notable;
    first_meeting: Notable;
    last_meeting: Notable;
  };
  by_season: SeasonBlock[];
  by_competition: Array<{ competition: string; played: number; wins: number; draws: number; losses: number; gf: number; ga: number }>;
  by_venue: Array<{ venue: string; played: number; wins: number; draws: number; losses: number; gf: number; ga: number }>;
  by_manager: Array<{ manager_name: string; played: number; wins: number; draws: number; losses: number; gf: number; ga: number }>;
  our_scorers: Array<{ player_id: number; player_name: string; goals: number; assists: number; matches_played: number }>;
  their_scorers: Array<{ scorer_name: string; goals: number }>;
  streaks: {
    current: { kind: 'W' | 'D' | 'L' | null; length: number };
    longest_win: number;
    longest_unbeaten: number;
    longest_losing: number;
    longest_winless: number;
  };
};

export function RivalStatsSheet({
  saveId, rivalId, onClose, onSelectMatch, onSelectPlayerByName,
}: {
  saveId: number;
  rivalId: number | null;
  onClose: () => void;
  onSelectMatch?: (matchId: number) => void;
  onSelectPlayerByName?: (name: string) => void;
}) {
  const open = rivalId !== null;
  const [data, setData] = React.useState<StatsResponse | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  // Monotonic counter so Try again re-triggers the effect even when the
  // other deps (rivalId, saveId) haven't changed.
  const [retryTick, setRetryTick] = React.useState(0);

  React.useEffect(() => {
    if (!open || rivalId == null) { setData(null); setError(null); return; }
    let cancelled = false;
    setLoading(true);
    setError(null);
    (async () => {
      try {
        const res = await fetch(`/api/saves/${saveId}/rivals/${rivalId}/stats`);
        if (!res.ok) {
          // Prefer the server's error message when it hands one out.
          let msg = `HTTP ${res.status}`;
          try { const j = await res.json(); if (j?.error) msg = String(j.error); } catch { /* body wasn't JSON */ }
          throw new Error(msg);
        }
        const j = (await res.json()) as StatsResponse;
        if (!cancelled) { setData(j); setError(null); }
      } catch (e: any) {
        if (!cancelled) {
          setData(null);
          setError(e?.message || 'Failed to load rival stats');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [open, rivalId, saveId, retryTick]);

  return (
    <Sheet open={open} onClose={onClose} desktopWidth={520} ariaLabel="Rival stats">
      {open && (loading
        ? <div className="hint" style={{ padding: 40, textAlign: 'center' }}>Loading rival stats…</div>
        : error
          ? (
            <div style={{ padding: 32, textAlign: 'center' }}>
              <div style={{ fontSize: 36, marginBottom: 8 }} aria-hidden>⚠️</div>
              <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--ink)', marginBottom: 6 }}>
                Couldn’t load rival stats
              </div>
              <div style={{ fontSize: 11, color: 'var(--ink-3)', maxWidth: 300, margin: '0 auto 14px', lineHeight: 1.4 }}>
                {error}
              </div>
              <button
                type="button"
                onClick={() => setRetryTick((t) => t + 1)}
                style={{
                  padding: '8px 16px',
                  borderRadius: 10,
                  border: 'none',
                  background: 'var(--team, var(--accent, #2563eb))',
                  color: '#fff',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Try again
              </button>
            </div>
          )
          : data
            ? <Body data={data} onClose={onClose} onSelectMatch={onSelectMatch} onSelectPlayerByName={onSelectPlayerByName} />
            : null
      )}
    </Sheet>
  );
}

function Body({
  data, onClose, onSelectMatch, onSelectPlayerByName,
}: {
  data: StatsResponse;
  onClose: () => void;
  onSelectMatch?: (matchId: number) => void;
  onSelectPlayerByName?: (name: string) => void;
}) {
  const rival = data.rival;
  const displayName = rival.club_name ?? rival.manager_name ?? 'Rival';
  const clubColours = rival.club_name ? clubBrandColors(rival.club_name) : null;
  const heroPrimary = clubColours?.primary ?? '#2C3E70';
  const heroSecondary = clubColours?.secondary ?? readableForeground(heroPrimary);
  const heroInk = readableForeground(heroPrimary);
  const heroBg = `linear-gradient(135deg, ${heroPrimary} 0%, color-mix(in srgb, ${heroPrimary} 70%, ${heroSecondary} 30%) 100%)`;

  const totalMeetings = data.overall.totalMatches;
  const { legacy } = usePreferences();

  return (
    <div className="bcast">
      <div
        className="rhero"
        style={{
          background: heroBg, color: heroInk, position: 'relative',
          display: 'flex', alignItems: 'center', gap: 14,
          padding: '18px 20px 20px',
        }}
      >
        <button type="button" className="bc-x" style={{ position: 'absolute', top: 12, right: 12, color: heroInk }} onClick={onClose} aria-label="Close">✕</button>
        {!legacy && rival.club_name ? (
          <span style={{ position: 'relative', flex: 'none' }}>
            <ClubCrest name={rival.club_name} size={52} radius={14} fontSize={15} style={{ boxShadow: 'inset 0 0 0 1px rgba(255,255,255,.2), 0 8px 18px rgba(0,0,0,.35)' }} />
            <span className="rv-swords" aria-hidden>⚔</span>
          </span>
        ) : (
        <div className="emblem" aria-hidden style={{
          background: `linear-gradient(135deg, ${heroSecondary}, ${heroPrimary})`,
          color: readableForeground(heroSecondary),
          boxShadow: 'inset 0 0 0 1px rgba(255,255,255,.15), 0 6px 14px rgba(0,0,0,.35)',
        }}>⚔️</div>
        )}
        <div style={{ flex: 1, minWidth: 0 }}>
          {!legacy && <div className="rv-eyebrow" style={{ color: heroInk }}>Head-to-head</div>}
          <div className="rt" style={{ color: heroInk }}>{displayName}</div>
          <div className="rs" style={{ color: heroInk, opacity: 0.85 }}>
            {totalMeetings} {totalMeetings === 1 ? 'meeting' : 'meetings'}
            {rival.club_name && rival.manager_name ? ` · manager ${rival.manager_name}` : ''}
          </div>
        </div>
      </div>

      {totalMeetings === 0 ? (
        <div className="hint" style={{ padding: 24, textAlign: 'center' }}>
          You haven't played this rival yet in this save.
        </div>
      ) : (
        <>
          <div className="kpis four">
            <div className="kpi"><div className="v pos">{data.overall.wins}</div><div className="l">W</div></div>
            <div className="kpi"><div className="v">{data.overall.draws}</div><div className="l">D</div></div>
            <div className="kpi"><div className="v neg">{data.overall.losses}</div><div className="l">L</div></div>
            <div className="kpi"><div className="v">{data.overall.goalsFor}–{data.overall.goalsAgainst}</div><div className="l">GF–GA</div></div>
          </div>
          {!legacy && <WdlBar w={data.overall.wins} d={data.overall.draws} l={data.overall.losses} />}

          {data.form.length > 0 && (
            <div className="grp">
              <span className="gl">Form <span className="opt">· last {data.form.length}</span></span>
              <div className="row" style={{ gap: 6 }}>
                {data.form.map((r, i) => (
                  <span key={i} className={`score-pill ${r.toLowerCase()}`}>{r}</span>
                ))}
              </div>
            </div>
          )}

          <StreaksPanel streaks={data.streaks} />

          <NotablePanel notable={data.notable} onSelectMatch={onSelectMatch} />

          {data.our_scorers.length > 0 && (
            <div className="panel">
              <div className="ph"><span className="pt">Our scorers vs {displayName}<span className="ct">{data.our_scorers.length}</span></span></div>
              {data.our_scorers.map((p) => (
                <button
                  key={p.player_id}
                  type="button"
                  className="rrow"
                  onClick={onSelectPlayerByName ? () => onSelectPlayerByName(p.player_name) : undefined}
                  disabled={!onSelectPlayerByName}
                  style={{ cursor: onSelectPlayerByName ? 'pointer' : 'default' }}
                >
                  <div className="rmain">
                    <div className="a">{playerDisplayName(p.player_name)}</div>
                    <div className="b">{p.matches_played} played · {p.assists} assist{p.assists === 1 ? '' : 's'}</div>
                  </div>
                  <span className="rval" style={{ color: 'var(--pos)' }}>{p.goals}</span>
                </button>
              ))}
            </div>
          )}

          {data.their_scorers.length > 0 && (
            <div className="panel">
              <div className="ph"><span className="pt">Their scorers vs you<span className="ct">{data.their_scorers.length}</span></span></div>
              {data.their_scorers.map((s, i) => (
                <div key={s.scorer_name + i} className="rrow">
                  <div className="rmain">
                    <div className="a">{playerDisplayName(s.scorer_name)}</div>
                    <div className="b">Detected from match-report OCR</div>
                  </div>
                  <span className="rval" style={{ color: 'var(--neg)' }}>{s.goals}</span>
                </div>
              ))}
            </div>
          )}

          {data.by_manager.length > 0 && (
            <div className="panel">
              <div className="ph"><span className="pt">Managers faced<span className="ct">{data.by_manager.length}</span></span></div>
              {data.by_manager.map((m) => (
                <React.Fragment key={m.manager_name}>
                  <SplitRow label={m.manager_name} row={m} />
                </React.Fragment>
              ))}
            </div>
          )}

          {data.by_venue.length > 1 && (
            <div className="panel">
              <div className="ph"><span className="pt">By venue</span></div>
              {data.by_venue.map((v) => (
                <React.Fragment key={v.venue}>
                  <SplitRow label={capitalise(v.venue)} row={v} />
                </React.Fragment>
              ))}
            </div>
          )}

          {data.by_competition.length > 1 && (
            <div className="panel">
              <div className="ph"><span className="pt">By competition</span></div>
              {data.by_competition.map((c) => (
                <React.Fragment key={c.competition}>
                  <SplitRow label={c.competition} row={c} />
                </React.Fragment>
              ))}
            </div>
          )}

          {data.by_season.length > 0 && (
            <div className="panel">
              <div className="ph"><span className="pt">By season<span className="ct">{data.by_season.length}</span></span></div>
              {data.by_season.map((s) => (
                <React.Fragment key={s.season_id}>
                  <SeasonBlockRow block={s} onSelectMatch={onSelectMatch} />
                </React.Fragment>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function StreaksPanel({ streaks }: { streaks: StatsResponse['streaks'] }) {
  const curTone = streaks.current.kind === 'W'
    ? 'var(--pos)'
    : streaks.current.kind === 'L'
      ? 'var(--neg)'
      : 'var(--ink-2)';
  const curLabel = streaks.current.kind
    ? `${streaks.current.length} ${streaks.current.kind === 'W' ? 'win' : streaks.current.kind === 'L' ? 'loss' : 'draw'}${streaks.current.length === 1 ? '' : streaks.current.kind === 'W' ? 's' : streaks.current.kind === 'L' ? 'es' : 's'} in a row`
    : '—';
  return (
    <div className="panel">
      <div className="ph"><span className="pt">Streaks</span></div>
      <div className="rrow">
        <div className="rmain"><div className="a">Current</div><div className="b">Since the most recent meeting</div></div>
        <span className="rval" style={{ color: curTone }}>{curLabel}</span>
      </div>
      <div className="rrow">
        <div className="rmain"><div className="a">Longest winning</div></div>
        <span className="rval" style={{ color: 'var(--pos)' }}>{streaks.longest_win}</span>
      </div>
      <div className="rrow">
        <div className="rmain"><div className="a">Longest unbeaten</div></div>
        <span className="rval">{streaks.longest_unbeaten}</span>
      </div>
      <div className="rrow">
        <div className="rmain"><div className="a">Longest losing</div></div>
        <span className="rval" style={{ color: 'var(--neg)' }}>{streaks.longest_losing}</span>
      </div>
      <div className="rrow">
        <div className="rmain"><div className="a">Longest winless</div></div>
        <span className="rval">{streaks.longest_winless}</span>
      </div>
    </div>
  );
}

function NotablePanel({
  notable, onSelectMatch,
}: {
  notable: StatsResponse['notable'];
  onSelectMatch?: (matchId: number) => void;
}) {
  const items: Array<{ key: string; label: string; row: Notable }> = [
    { key: 'biggest_win', label: 'Biggest win', row: notable.biggest_win },
    { key: 'worst_loss', label: 'Worst loss', row: notable.worst_loss },
    { key: 'highest_scoring', label: 'Highest-scoring', row: notable.highest_scoring },
    { key: 'first_meeting', label: 'First meeting', row: notable.first_meeting },
    { key: 'last_meeting', label: 'Last meeting', row: notable.last_meeting },
  ].filter((i) => !!i.row);
  if (items.length === 0) return null;
  return (
    <div className="panel">
      <div className="ph"><span className="pt">Notable meetings</span></div>
      {items.map((i) => {
        const m = i.row!;
        const result = m.goals_for > m.goals_against ? 'w' : m.goals_for === m.goals_against ? 'd' : 'l';
        const tap = onSelectMatch ? () => onSelectMatch(m.id) : undefined;
        const Tag: any = tap ? 'button' : 'div';
        return (
          <Tag
            key={i.key}
            type={tap ? 'button' : undefined}
            className="rrow"
            onClick={tap}
            style={tap ? { cursor: 'pointer' } : undefined}
          >
            <div className="rmain">
              <div className="a">{i.label}</div>
              <div className="b">
                {[m.season_name, m.competition, m.match_date ? formatDate(m.match_date) : null, m.venue ? capitalise(m.venue) : null].filter(Boolean).join(' · ')}
              </div>
            </div>
            <span className={`score-pill ${result}`}>{m.goals_for}–{m.goals_against}</span>
          </Tag>
        );
      })}
    </div>
  );
}

function SeasonBlockRow({
  block, onSelectMatch,
}: {
  block: SeasonBlock;
  onSelectMatch?: (matchId: number) => void;
}) {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <button
        type="button"
        className="rrow"
        onClick={() => setOpen((v) => !v)}
        style={{ cursor: 'pointer', width: '100%' }}
        aria-expanded={open}
      >
        <div className="rmain">
          <div className="a">{block.season_name}</div>
          <div className="b">{block.played}P · {block.wins}W {block.draws}D {block.losses}L · {block.gf}–{block.ga}</div>
        </div>
        <span className="rval" aria-hidden style={{ fontSize: 10, opacity: 0.7 }}>{open ? '▲' : '▼'}</span>
      </button>
      {open && block.meetings.map((m) => {
        const result = m.goals_for > m.goals_against ? 'w' : m.goals_for === m.goals_against ? 'd' : 'l';
        const tap = onSelectMatch ? () => onSelectMatch(m.id) : undefined;
        const Tag: any = tap ? 'button' : 'div';
        return (
          <Tag
            key={m.id}
            type={tap ? 'button' : undefined}
            className="rrow"
            onClick={tap}
            style={{
              paddingLeft: 26,
              cursor: tap ? 'pointer' : 'default',
              background: 'color-mix(in srgb, var(--ink) 3%, transparent)',
            }}
          >
            <div className="rmain">
              <div className="a" style={{ fontSize: 12 }}>{m.competition ?? 'Match'} · {m.venue === 'home' ? 'Home' : m.venue === 'neutral' ? 'Neutral' : 'Away'}</div>
              <div className="b">{[m.match_date ? formatDate(m.match_date) : null, m.opponent_manager].filter(Boolean).join(' · ')}</div>
            </div>
            <span className={`score-pill ${result}`}>{m.goals_for}–{m.goals_against}</span>
          </Tag>
        );
      })}
    </>
  );
}

function SplitRow({
  label,
  row,
}: {
  label: string;
  row: { played: number; wins: number; draws: number; losses: number; gf: number; ga: number };
}) {
  const winRate = row.played > 0 ? (row.wins / row.played) * 100 : 0;
  const { legacy } = usePreferences();
  return (
    <div className="rrow">
      <div className="rmain">
        <div className="a">{label}</div>
        <div className="b">{row.played}P · {row.wins}W {row.draws}D {row.losses}L · {row.gf}–{row.ga}</div>
        {!legacy && row.played > 0 && <WdlBar w={row.wins} d={row.draws} l={row.losses} mini />}
      </div>
      <span className="rval">{winRate.toFixed(0)}%</span>
    </div>
  );
}

function capitalise(s: string): string {
  if (!s) return s;
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
}

