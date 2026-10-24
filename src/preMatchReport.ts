/* ──────────────────────────────────────────────────────────────────────────
   preMatchReport — the report a "Next matches" card opens before a game:
   our record against the club (and at this venue), the last meetings,
   their scorers against us, where they stand in the table, the managers
   and formations they've used against us, and our best players against
   them. Pure — the server reads the rows (one club spell of one save).
   ────────────────────────────────────────────────────────────────────── */

import type { ScorerTally } from './oppositionScorers.ts';

export interface Meeting {
  id: number;
  match_date: string | null;
  competition: string | null;
  venue: string | null;
  goals_for: number;
  goals_against: number;
  opponent_manager: string | null;
  opponent_formation: string | null;
  season_name: string | null;
}

export interface MeetingPlayerRow {
  match_id: number;
  name: string;
  goals: number | null;
  assists: number | null;
  rating: number | null;
}

export interface TableEntry { position: number; points: number; played: number }

export interface Record3 { played: number; wins: number; draws: number; losses: number; goalsFor: number; goalsAgainst: number }

export interface PreMatchReport {
  record: Record3;
  atVenue: (Record3 & { venue: string }) | null;
  lastMeetings: Array<Meeting & { result: 'W' | 'D' | 'L' }>;
  dangerMen: Array<ScorerTally & { repeat: boolean }>;
  table: { position: number; points: number; played: number; ourPosition: number | null; ourPoints: number | null } | null;
  manager: string | null;
  formations: Array<{ formation: string; count: number }>;
  ourBest: Array<{ name: string; apps: number; goals: number; assists: number; avgRating: number | null }>;
}

const result = (m: Meeting): 'W' | 'D' | 'L' =>
  m.goals_for > m.goals_against ? 'W' : m.goals_for < m.goals_against ? 'L' : 'D';

function tally(ms: Meeting[]): Record3 {
  const r: Record3 = { played: ms.length, wins: 0, draws: 0, losses: 0, goalsFor: 0, goalsAgainst: 0 };
  for (const m of ms) {
    const x = result(m);
    if (x === 'W') r.wins++; else if (x === 'D') r.draws++; else r.losses++;
    r.goalsFor += Number(m.goals_for) || 0;
    r.goalsAgainst += Number(m.goals_against) || 0;
  }
  return r;
}

/** Newest first; undated meetings after the dated ones, newest id first. */
const newestFirst = (a: Meeting, b: Meeting) =>
  (b.match_date ?? '').localeCompare(a.match_date ?? '') || b.id - a.id;

export function buildPreMatchReport(input: {
  meetings: Meeting[];
  players: MeetingPlayerRow[];
  theirScorers: ScorerTally[];
  venue: string | null;
  theirRow: TableEntry | null;
  ourRow: TableEntry | null;
}): PreMatchReport {
  const meetings = [...input.meetings].sort(newestFirst);
  const venue = input.venue === 'home' || input.venue === 'away' ? input.venue : null;
  const atVenue = venue ? meetings.filter((m) => m.venue === venue) : [];

  const formations = new Map<string, number>();
  for (const m of meetings) {
    const f = m.opponent_formation?.trim();
    if (f) formations.set(f, (formations.get(f) ?? 0) + 1);
  }

  const ours = new Map<string, { name: string; apps: number; goals: number; assists: number; ratings: number[] }>();
  for (const p of input.players) {
    const e = ours.get(p.name) ?? { name: p.name, apps: 0, goals: 0, assists: 0, ratings: [] };
    e.apps++;
    e.goals += Number(p.goals) || 0;
    e.assists += Number(p.assists) || 0;
    if (p.rating != null && Number(p.rating) > 0) e.ratings.push(Number(p.rating));
    ours.set(p.name, e);
  }
  const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 100) / 100 : null);
  const ourBest = [...ours.values()]
    .map((e) => ({ name: e.name, apps: e.apps, goals: e.goals, assists: e.assists, avgRating: avg(e.ratings) }))
    .filter((e) => e.goals + e.assists > 0 || e.avgRating != null)
    .sort((a, b) => (b.goals + b.assists) - (a.goals + a.assists) || (b.avgRating ?? 0) - (a.avgRating ?? 0) || a.name.localeCompare(b.name))
    .slice(0, 5);

  return {
    record: tally(meetings),
    atVenue: venue && atVenue.length > 0 ? { venue, ...tally(atVenue) } : null,
    lastMeetings: meetings.slice(0, 5).map((m) => ({ ...m, result: result(m) })),
    dangerMen: input.theirScorers.slice(0, 5).map((s) => ({ ...s, repeat: s.goals >= 2 })),
    table: input.theirRow
      ? { ...input.theirRow, ourPosition: input.ourRow?.position ?? null, ourPoints: input.ourRow?.points ?? null }
      : null,
    manager: meetings.find((m) => m.opponent_manager?.trim())?.opponent_manager?.trim() ?? null,
    formations: [...formations].map(([formation, count]) => ({ formation, count })).sort((a, b) => b.count - a.count || a.formation.localeCompare(b.formation)),
    ourBest,
  };
}
