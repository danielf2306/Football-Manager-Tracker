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
}: {
  seasonId: number | null | undefined;
  onSelectTeam?: (teamName: string) => void;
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
              onClick={onSelectTeam ? () => onSelectTeam(f.opponent) : undefined}
              disabled={!onSelectTeam}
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
