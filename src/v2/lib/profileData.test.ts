import { describe, it, expect } from 'vitest';
import {
  ageFromBirth,
  mostRecentSeason,
  seasonMatches,
  formArray,
  lastRatings,
  monthBuckets,
  recentMatches,
  meanTo2,
  type PlayerMatch,
} from './profileData';

let seq = 0;
const M = (over: Partial<PlayerMatch>): PlayerMatch => ({
  match_id: ++seq,
  match_date: '2025-08-01',
  opponent: 'Someone',
  competition: 'EFL Championship',
  season_name: '25/26',
  venue: 'home',
  goals_for: 2,
  goals_against: 0,
  goals: 0,
  assists: 0,
  rating: 7,
  ...over,
});

/* The API returns matches most-recent first; build lists that way. */
describe('ageFromBirth', () => {
  it('computes whole years, accounting for the birthday', () => {
    expect(ageFromBirth('2004-06-21', new Date('2026-06-21'))).toBe(22);
    expect(ageFromBirth('2004-06-22', new Date('2026-06-21'))).toBe(21); // day before birthday
  });
  it('returns null for missing/garbage input', () => {
    expect(ageFromBirth(null)).toBeNull();
    expect(ageFromBirth('unknown')).toBeNull();
  });
});

describe('mostRecentSeason', () => {
  it('is the season of the first (newest) match', () => {
    expect(mostRecentSeason([M({ season_name: '25/26' }), M({ season_name: '24/25' })])).toBe('25/26');
    expect(mostRecentSeason([])).toBeNull();
  });
});

describe('seasonMatches', () => {
  it('keeps one season and orders chronologically (oldest first)', () => {
    const list = [
      M({ season_name: '25/26', match_date: '2025-12-10', match_id: 3 }),
      M({ season_name: '25/26', match_date: '2025-08-09', match_id: 1 }),
      M({ season_name: '24/25', match_date: '2025-03-01', match_id: 9 }),
    ];
    const got = seasonMatches(list, '25/26');
    expect(got.map((m) => m.match_date)).toEqual(['2025-08-09', '2025-12-10']);
  });
});

describe('formArray', () => {
  it('returns rated values for the season, chronological, skipping null/zero', () => {
    const list = [
      M({ match_date: '2025-10-01', rating: 8.2 }),
      M({ match_date: '2025-09-01', rating: null }),
      M({ match_date: '2025-08-01', rating: 7.1 }),
    ];
    expect(formArray(list, '25/26')).toEqual([7.1, 8.2]);
  });
  it('is empty when nothing is rated', () => {
    expect(formArray([M({ rating: null })], '25/26')).toEqual([]);
  });
});

describe('lastRatings', () => {
  it('takes the last N rated, returned chronological', () => {
    // newest-first input spanning a boundary
    const list = [
      M({ match_date: '2025-12-01', rating: 9.0, season_name: '25/26' }),
      M({ match_date: '2025-11-01', rating: null, season_name: '25/26' }),
      M({ match_date: '2025-10-01', rating: 6.8, season_name: '25/26' }),
      M({ match_date: '2025-05-01', rating: 7.5, season_name: '24/25' }),
    ];
    expect(lastRatings(list, 2)).toEqual([6.8, 9.0]); // 2 newest rated, oldest→newest
  });
});

describe('monthBuckets', () => {
  it('sums goals/assists per month, in calendar order', () => {
    const list = [
      M({ match_date: '2025-09-20', goals: 1, assists: 0 }),
      M({ match_date: '2025-08-09', goals: 2, assists: 1 }),
      M({ match_date: '2025-08-23', goals: 0, assists: 2 }),
    ];
    expect(monthBuckets(list, '25/26')).toEqual([
      { month: 'Aug', goals: 2, assists: 3 },
      { month: 'Sep', goals: 1, assists: 0 },
    ]);
  });
  it('ignores undated matches', () => {
    expect(monthBuckets([M({ match_date: null, goals: 3 })], '25/26')).toEqual([]);
  });
});

describe('recentMatches', () => {
  it('shapes H/A, result and score from the team perspective', () => {
    const list = [
      M({ opponent: 'Charlton', venue: 'home', goals_for: 4, goals_against: 0, rating: 9, goals: 2, assists: 1 }),
      M({ opponent: 'Wrexham', venue: 'away', goals_for: 2, goals_against: 3, rating: 6.5 }),
      M({ opponent: 'Bristol', venue: 'away', goals_for: 1, goals_against: 1, rating: null }),
    ];
    const shaped = recentMatches(list, 3);
    expect(shaped.map((r) => ({
      opponent: r.opponent, ha: r.ha, result: r.result, score: r.score,
      rating: r.rating, goals: r.goals, assists: r.assists,
    }))).toEqual([
      { opponent: 'Charlton', ha: 'H', result: 'W', score: '4–0', rating: 9, goals: 2, assists: 1 },
      { opponent: 'Wrexham', ha: 'A', result: 'L', score: '2–3', rating: 6.5, goals: 0, assists: 0 },
      { opponent: 'Bristol', ha: 'A', result: 'D', score: '1–1', rating: null, goals: 0, assists: 0 },
    ]);
    // Every row should also carry match_id and match_date so the row can
    // link straight through to the MatchDetailSheet.
    expect(shaped.every((r) => typeof r.match_id === 'number' && r.match_id > 0)).toBe(true);
  });
  it('tolerates missing venue/score', () => {
    const [r] = recentMatches([M({ venue: null, goals_for: null, goals_against: null })], 1);
    expect(r.ha).toBeNull();
    expect(r.result).toBeNull();
    expect(r.score).toBeNull();
  });
});

describe('meanTo2', () => {
  it('averages to 2 dp or null when empty', () => {
    expect(meanTo2([7, 8])).toBe(7.5);
    expect(meanTo2([])).toBeNull();
  });
});
