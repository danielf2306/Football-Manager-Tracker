import * as React from 'react';
import { useFetch } from '../hooks/useFetch';
import { ClubCrest } from './ClubCrest';
import { competitionAccent } from '../lib/competitionColor';

/* ──────────────────────────────────────────────────────────────────────────
   UpcomingFixturesSection — "Next matches" on the Home tab. The FM26
   plugin sends the club's schedule tile (src/pluginScreens.ts →
   upcoming_fixtures); fixtures the app already has a result for are
   dropped server-side. Under each one: their top scorers against you in
   this save (match_opposition_goals). Hidden when there's nothing to show
   (OCR-only saves never have a schedule).
   ────────────────────────────────────────────────────────────────────── */

type Fixture = {
  match_date: string;
  opponent: string;
  venue: 'home' | 'away' | 'neutral';
  competition: string | null;
  kickoff: string | null;
  /** Their top scorers against us in this save (most goals first). */
  top_scorers?: Array<{ name: string; goals: number }>;
};

const MAX_ROWS = 5;

export function UpcomingFixturesSection({
  seasonId,
  onSelectTeam,
  onSelectFixture,
}: {
  seasonId: number | null | undefined;
  onSelectTeam?: (teamName: string) => void;
  /** Opens the pre-match report; falls back to onSelectTeam. */
  onSelectFixture?: (fixture: Fixture) => void;
}) {
  const url = seasonId ? `/api/seasons/${seasonId}/upcoming-fixtures` : null;
  const { data } = useFetch<{ fixtures: Fixture[] }>(url, { persistKey: url ? `upcoming-fixtures:${seasonId}` : undefined });
  const fixtures = (data?.fixtures ?? []).slice(0, MAX_ROWS);
  if (fixtures.length === 0) return null;

  return (
    <section
      className="rounded-lg p-3 mb-4"
      style={{
        background: 'var(--surface-2, var(--surface))',
        border: '1px solid var(--line-soft)',
      }}
    >
      <p className="text-[11px] font-semibold uppercase tracking-wide text-[color:var(--ink-3)] mb-2">
        Next matches
      </p>
      <ul className="space-y-1.5">
        {fixtures.map((f, i) => (
          <li key={`${f.match_date}-${f.opponent}`}>
            <button
              type="button"
              onClick={onSelectFixture ? () => onSelectFixture(f) : onSelectTeam ? () => onSelectTeam(f.opponent) : undefined}
              disabled={!onSelectFixture && !onSelectTeam}
              className="w-full flex items-center gap-3 text-left rounded-md"
              style={{
                padding: '8px 10px',
                background: i === 0 ? 'var(--accent-soft)' : 'transparent',
                borderLeft: `3px solid ${competitionAccent(f.competition)}`,
              }}
            >
              <span className="w-[60px] shrink-0 whitespace-nowrap text-[11.5px] font-bold leading-tight text-[color:var(--ink-2)]">
                {fmt(f.match_date, { day: 'numeric', month: 'short' })}
                <span className="block text-[10.5px] font-medium text-[color:var(--ink-3)]">
                  {[fmt(f.match_date, { weekday: 'short' }), f.kickoff].filter(Boolean).join(' ')}
                </span>
              </span>
              <ClubCrest name={f.opponent} size={26} radius={7} />
              <span className="flex-1 min-w-0">
                <span className="block truncate text-[13.5px] font-bold text-[color:var(--ink)]">{f.opponent}</span>
                {f.competition && (
                  <span className="block truncate text-[11px] font-medium text-[color:var(--ink-3)]">{f.competition}</span>
                )}
                {f.top_scorers && f.top_scorers.length > 0 && (
                  <span
                    className="block truncate text-[11px] font-medium text-[color:var(--ink-2)]"
                    title="Their top scorers against you"
                  >
                    <span aria-hidden>⚽ </span>
                    {f.top_scorers.map((t) => `${t.name} ${t.goals}`).join(' · ')}
                  </span>
                )}
              </span>
              <span
                className="shrink-0 text-[11px] font-extrabold rounded px-1.5 py-0.5"
                style={{ color: 'var(--ink-2)', border: '1px solid var(--line-soft)' }}
                title={f.venue === 'home' ? 'Home' : f.venue === 'away' ? 'Away' : 'Neutral ground'}
              >
                {f.venue === 'home' ? 'H' : f.venue === 'away' ? 'A' : 'N'}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function fmt(date: string, opts: Intl.DateTimeFormatOptions): string {
  const d = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return date;
  return d.toLocaleDateString('en-GB', { ...opts, timeZone: 'UTC' });
}

/* ──────────────────────────────────────────────────────────────────────────
   NextMatchesCards — the Broadcast layout of "Next matches": one card per
   fixture in a horizontal row (scrolls sideways on narrow screens) with the
   countdown, the opponent's table position, kickoff and a Derby tag when
   the opponent is one of the save's rivals.
   ────────────────────────────────────────────────────────────────────── */

export function NextMatchesCards({
  seasonId,
  saveId,
  positions,
  refDate,
  onSelectTeam,
  onSelectFixture,
}: {
  seasonId: number | null | undefined;
  saveId: number;
  positions?: Record<string, { position: number; points: number }>;
  /** In-game "today" — the last recorded match's date. FM's calendar has
   *  nothing to do with the real one, so the countdown counts from here. */
  refDate?: string | null;
  onSelectTeam?: (teamName: string) => void;
  /** Opens the pre-match report; falls back to onSelectTeam. */
  onSelectFixture?: (fixture: Fixture) => void;
}) {
  const url = seasonId ? `/api/seasons/${seasonId}/upcoming-fixtures` : null;
  const { data } = useFetch<{ fixtures: Fixture[] }>(url, { persistKey: url ? `upcoming-fixtures:${seasonId}` : undefined });
  const { data: rivalsData } = useFetch<{ rivals: Array<{ club_name: string | null }> }>(`/api/saves/${saveId}/rivals`, { persistKey: `rivals:${saveId}` });
  const rivals = React.useMemo(
    () => new Set((rivalsData?.rivals ?? []).map((r) => (r.club_name ?? '').toLowerCase()).filter(Boolean)),
    [rivalsData],
  );
  const fixtures = (data?.fixtures ?? []).slice(0, MAX_ROWS);
  if (fixtures.length === 0) return null;

  return (
    <section className="hb-next">
      <div className="hb-next-h">
        <span className="lab">Next matches</span>
        <span className="sub">From the in-game schedule</span>
      </div>
      <div className="hb-next-row">
        {fixtures.map((f, i) => {
          const pos = positions?.[f.opponent.toLowerCase()];
          const days = daysUntil(f.match_date, refDate);
          const derby = rivals.has(f.opponent.toLowerCase());
          return (
            <button
              key={`${f.match_date}-${f.opponent}`}
              type="button"
              onClick={onSelectFixture ? () => onSelectFixture(f) : onSelectTeam ? () => onSelectTeam(f.opponent) : undefined}
              disabled={!onSelectFixture && !onSelectTeam}
              className={'hb-fx' + (i === 0 ? ' first' : '')}
              style={{ ['--fx' as never]: competitionAccent(f.competition) }}
            >
              <span className="hb-fx-top">
                <b>{fmt(f.match_date, { weekday: 'short', day: 'numeric', month: 'short' })}</b>
                {derby ? <span className="tag derby">Derby</span> : i === 0 && days != null && days >= 0 ? <span className="tag soon">{days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : `In ${days} days`}</span> : null}
              </span>
              <span className="hb-fx-club">
                <ClubCrest name={f.opponent} size={32} radius={9} />
                <span className="min-w-0">
                  <b>{f.opponent}</b>
                  <span>
                    {f.competition}
                    {pos ? <em>{pos.position}{ord(pos.position)} · {pos.points} pts</em> : null}
                  </span>
                </span>
              </span>
              {f.top_scorers && f.top_scorers.length > 0 && (
                <span className="hb-fx-sc" title="Their top scorers against you">
                  ⚽ {f.top_scorers.map((t) => `${t.name} ${t.goals}`).join(' · ')}
                </span>
              )}
              <span className="hb-fx-bot">
                <span>{f.kickoff ? `${f.kickoff} kickoff` : 'Kickoff TBC'}</span>
                <span className="ha" title={f.venue === 'home' ? 'Home' : f.venue === 'away' ? 'Away' : 'Neutral ground'}>
                  {f.venue === 'home' ? 'H' : f.venue === 'away' ? 'A' : 'N'}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function daysUntil(date: string, ref: string | null | undefined): number | null {
  if (!ref) return null;
  const d = new Date(`${date}T00:00:00Z`).getTime();
  const r = new Date(`${ref.slice(0, 10)}T00:00:00Z`).getTime();
  if (Number.isNaN(d) || Number.isNaN(r)) return null;
  return Math.round((d - r) / 86400000);
}

function ord(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return s[(v - 20) % 10] ?? s[v] ?? s[0];
}
