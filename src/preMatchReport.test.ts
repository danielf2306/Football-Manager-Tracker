import { describe, it, expect } from 'vitest';
import { buildPreMatchReport, type Meeting } from './preMatchReport';

const m = (o: Partial<Meeting>): Meeting => ({
  id: 1, match_date: null, competition: "Ligat Ha'Al", venue: 'home', goals_for: 0, goals_against: 0,
  opponent_manager: null, opponent_formation: null, season_name: '2026/27', ...o,
});

const meetings = [
  m({ id: 1, match_date: '2026-08-20', venue: 'home', goals_for: 3, goals_against: 0, opponent_manager: 'Y. Abuksis', opponent_formation: '4-3-3' }),
  m({ id: 2, match_date: '2026-11-02', venue: 'away', goals_for: 1, goals_against: 1, opponent_manager: 'R. Kozuch', opponent_formation: '4-4-2' }),
  m({ id: 3, match_date: '2027-01-15', venue: 'home', goals_for: 0, goals_against: 2, opponent_formation: '4-4-2' }),
  m({ id: 4, match_date: null, venue: 'away', goals_for: 2, goals_against: 1 }),
];

describe('buildPreMatchReport', () => {
  const r = buildPreMatchReport({
    meetings,
    players: [
      { match_id: 1, name: 'Gabay', goals: 2, assists: 0, rating: 8.1 },
      { match_id: 2, name: 'Gabay', goals: 1, assists: 1, rating: 7.5 },
      { match_id: 1, name: 'Mora', goals: 0, assists: 2, rating: 7.9 },
      { match_id: 3, name: 'Glazer', goals: 0, assists: 0, rating: 0 },
    ],
    theirScorers: [{ name: 'Khalifa', goals: 2 }, { name: 'Diop', goals: 1 }],
    venue: 'home',
    theirRow: { position: 4, points: 46, played: 28 },
    ourRow: { position: 1, points: 77, played: 27 },
  });
  it('totals the head-to-head and our record at this venue', () => {
    expect(r.record).toEqual({ played: 4, wins: 2, draws: 1, losses: 1, goalsFor: 6, goalsAgainst: 4 });
    expect(r.atVenue).toEqual({ venue: 'home', played: 2, wins: 1, draws: 0, losses: 1, goalsFor: 3, goalsAgainst: 2 });
  });
  it('lists the last meetings newest first, undated last', () => {
    expect(r.lastMeetings.map((x) => [x.id, x.result])).toEqual([[3, 'L'], [2, 'D'], [1, 'W'], [4, 'W']]);
  });
  it('marks repeat scorers, gives the table gap and the latest manager', () => {
    expect(r.dangerMen).toEqual([{ name: 'Khalifa', goals: 2, repeat: true }, { name: 'Diop', goals: 1, repeat: false }]);
    expect(r.table).toEqual({ position: 4, points: 46, played: 28, ourPosition: 1, ourPoints: 77 });
    expect(r.manager).toBe('R. Kozuch');
    expect(r.formations).toEqual([{ formation: '4-4-2', count: 2 }, { formation: '4-3-3', count: 1 }]);
  });
  it('ranks our best by goals + assists, ignoring unrated games in the average', () => {
    expect(r.ourBest).toEqual([
      { name: 'Gabay', apps: 2, goals: 3, assists: 1, avgRating: 7.8 },
      { name: 'Mora', apps: 1, goals: 0, assists: 2, avgRating: 7.9 },
    ]);
  });
  it('a first meeting has an empty history', () => {
    const e = buildPreMatchReport({ meetings: [], players: [], theirScorers: [], venue: 'away', theirRow: null, ourRow: null });
    expect(e.record.played).toBe(0);
    expect(e.atVenue).toBeNull();
    expect(e.table).toBeNull();
  });
});
