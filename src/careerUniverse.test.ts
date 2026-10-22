import { describe, it, expect } from 'vitest';
import {
  mergePlayers,
  ratingMinApps,
  scanMatches,
  pickFortress,
  pickGraveyard,
  neverLostCount,
  type PlayerSaveRow,
  type ScanMatch,
  type Ground,
} from './careerUniverse';

const P = (over: Partial<PlayerSaveRow> = {}): PlayerSaveRow => ({
  id: 1,
  name: 'Player',
  save_id: 1,
  apps: 10,
  goals: 5,
  assists: 2,
  rating: 7,
  rated_apps: 10,
  ...over,
});

const M = (gf: number, ga: number, over: Partial<ScanMatch> = {}): ScanMatch => ({
  id: 1,
  save_id: 1,
  opponent: 'Opponent',
  competition: 'League',
  season_name: '2025/26',
  match_date: '2025-01-01',
  goals_for: gf,
  goals_against: ga,
  venue: 'home',
  ...over,
});

const G = (over: Partial<Ground> = {}): Ground => ({
  stadium: 'Ground',
  matches: 5,
  wins: 3,
  draws: 1,
  losses: 1,
  win_rate: 60,
  ...over,
});

describe('mergePlayers', () => {
  it('keeps a single-save player as one row', () => {
    const [p] = mergePlayers([P({ apps: 12, goals: 7, assists: 3 })]);
    expect(p.apps).toBe(12);
    expect(p.goals).toBe(7);
    expect(p.save_ids).toEqual([1]);
    expect(p.splits).toHaveLength(1);
  });

  it('sums a player across saves into one career row', () => {
    const [p] = mergePlayers([
      P({ id: 9, name: 'Chery', save_id: 1, apps: 150, goals: 41, assists: 20 }),
      P({ id: 9, name: 'Chery', save_id: 2, apps: 59, goals: 32, assists: 11 }),
    ]);
    expect(p.goals).toBe(73);
    expect(p.apps).toBe(209);
    expect(p.assists).toBe(31);
    expect(p.save_ids).toEqual([1, 2]);
  });

  it('orders splits biggest-first so a merged row reads naturally', () => {
    const [p] = mergePlayers([
      P({ id: 9, save_id: 1, apps: 40 }),
      P({ id: 9, save_id: 2, apps: 138 }),
    ]);
    expect(p.splits.map((s) => s.save_id)).toEqual([2, 1]);
  });

  it('weights the merged rating by appearances, not by save', () => {
    // 200 games at 7.80 and 3 games at 9.00 must stay close to 7.80 — an
    // unweighted mean of means would give 8.40 and put the cameo on top.
    const [p] = mergePlayers([
      P({ id: 3, save_id: 1, apps: 200, rating: 7.8, rated_apps: 200 }),
      P({ id: 3, save_id: 2, apps: 3, rating: 9, rated_apps: 3 }),
    ]);
    expect(p.rating).toBeCloseTo(7.82, 2);
  });

  it('ignores saves with no rated appearances', () => {
    const [p] = mergePlayers([
      P({ id: 4, save_id: 1, apps: 10, rating: 8, rated_apps: 10 }),
      P({ id: 4, save_id: 2, apps: 5, rating: null, rated_apps: 0 }),
    ]);
    expect(p.rating).toBe(8);
  });

  it('returns a null rating when nothing was ever rated', () => {
    const [p] = mergePlayers([P({ rating: null, rated_apps: 0 })]);
    expect(p.rating).toBeNull();
  });

  it('keeps different players apart', () => {
    const out = mergePlayers([P({ id: 1, name: 'A' }), P({ id: 2, name: 'B' })]);
    expect(out).toHaveLength(2);
  });

  it('computes per-90 from minutes-recorded goals only, not total goals', () => {
    // 10 goals total but only 3 from plugin matches (with minutes).
    // 450 minutes recorded. Per-90 should be (3/450)*90 = 0.6, NOT (10/450)*90 = 2.0.
    const [p] = mergePlayers([P({
      id: 1, goals: 10, assists: 4, minutes: 450,
      goals_with_minutes: 3, assists_with_minutes: 1,
    })]);
    expect(p.goals_per90).toBeCloseTo(0.6, 2);
    expect(p.assists_per90).toBeCloseTo(0.2, 2);
    expect(p.contributions_per90).toBeCloseTo(0.8, 2);
  });

  it('returns null per-90 when below the minutes floor', () => {
    const [p] = mergePlayers([P({ id: 1, goals: 5, minutes: 200, goals_with_minutes: 5 })]);
    expect(p.goals_per90).toBeNull();
  });

  it('sums minutes-recorded goals across saves for per-90', () => {
    const [p] = mergePlayers([
      P({ id: 1, save_id: 1, goals: 8, assists: 2, minutes: 300, goals_with_minutes: 4, assists_with_minutes: 1 }),
      P({ id: 1, save_id: 2, goals: 6, assists: 3, minutes: 200, goals_with_minutes: 3, assists_with_minutes: 2 }),
    ]);
    // 500 min total, 7 goals with minutes, 3 assists with minutes
    expect(p.goals_per90).toBeCloseTo((7 / 500) * 90, 2);
    expect(p.assists_per90).toBeCloseTo((3 / 500) * 90, 2);
    expect(p.contributions_per90).toBeCloseTo((10 / 500) * 90, 2);
  });
});

describe('ratingMinApps', () => {
  it('floors at 5 so a young career still gets a leaderboard', () => {
    expect(ratingMinApps(mergePlayers([P({ apps: 8 })]))).toBe(5);
  });

  it('caps at 40 for a long career', () => {
    expect(ratingMinApps(mergePlayers([P({ apps: 400 })]))).toBe(40);
  });

  it('scales in between', () => {
    expect(ratingMinApps(mergePlayers([P({ apps: 80 })]))).toBe(20);
  });

  it('handles an empty squad', () => {
    expect(ratingMinApps([])).toBe(5);
  });
});

describe('scanMatches', () => {
  it('splits the record by venue', () => {
    const r = scanMatches([
      M(2, 0),
      M(1, 1, { venue: 'away' }),
      M(0, 3, { venue: 'away' }),
      M(1, 1, { venue: 'neutral' }),
    ]);
    expect(r.venue.home).toMatchObject({ played: 1, wins: 1, draws: 0, losses: 0 });
    expect(r.venue.away).toMatchObject({ played: 2, wins: 0, draws: 1, losses: 1 });
    expect(r.venue.neutral).toMatchObject({ played: 1, draws: 1 });
  });

  it('treats an unknown venue as home, matching the column default', () => {
    const r = scanMatches([M(1, 0, { venue: null })]);
    expect(r.venue.home.played).toBe(1);
  });

  it('groups by competition with points and win rate', () => {
    const r = scanMatches([
      M(2, 0, { competition: 'League' }),
      M(0, 1, { competition: 'League' }),
      M(3, 1, { competition: 'Cup' }),
    ]);
    const league = r.competitions.find((c) => c.competition === 'League');
    expect(league).toMatchObject({ played: 2, wins: 1, losses: 1, points: 3, win_rate: 50 });
    expect(r.competitions.find((c) => c.competition === 'Cup')?.win_rate).toBe(100);
  });

  it('buckets goals scored with a 6+ tail', () => {
    const r = scanMatches([M(0, 1), M(2, 0), M(2, 1), M(6, 0), M(9, 0)]);
    expect(r.distribution).toEqual([1, 0, 2, 0, 0, 0, 2]);
  });

  it('picks the biggest win by margin, breaking ties on goals scored', () => {
    const r = scanMatches([M(3, 0), M(5, 2, { opponent: 'Wide' }), M(4, 1, { opponent: 'Tie' })]);
    // 3-0, 5-2 and 4-1 are all +3; the 5-goal game wins the tie-break.
    expect(r.biggest_win?.opponent).toBe('Wide');
  });

  it('picks the heaviest defeat by margin', () => {
    const r = scanMatches([M(0, 2), M(1, 5, { opponent: 'Worst' }), M(2, 3)]);
    expect(r.heaviest_defeat?.opponent).toBe('Worst');
  });

  it('leaves records null when the career has no win or no defeat', () => {
    const r = scanMatches([M(1, 1), M(2, 2)]);
    expect(r.biggest_win).toBeNull();
    expect(r.heaviest_defeat).toBeNull();
    expect(r.highest_scoring).not.toBeNull();
  });

  it('walks streaks over a run', () => {
    // W W W L D W W  → best win 3, best unbeaten 3 (the W W W), then D W W = 3
    const r = scanMatches([M(1, 0), M(2, 0), M(3, 1), M(0, 1), M(1, 1), M(2, 1), M(3, 2)]);
    expect(r.streaks.win).toBe(3);
    expect(r.streaks.unbeaten).toBe(3);
  });

  it('counts clean-sheet and scoring runs separately', () => {
    const r = scanMatches([M(1, 0), M(2, 0), M(0, 0), M(3, 1)]);
    expect(r.streaks.clean_sheet).toBe(3);
    expect(r.streaks.scoring).toBe(2);
  });

  it('never lets a streak bridge two saves', () => {
    // Three wins in save 1 then three in save 2: the career best is 3, not 6.
    const r = scanMatches([
      M(1, 0, { save_id: 1 }),
      M(1, 0, { save_id: 1 }),
      M(1, 0, { save_id: 1 }),
      M(1, 0, { save_id: 2 }),
      M(1, 0, { save_id: 2 }),
      M(1, 0, { save_id: 2 }),
    ]);
    expect(r.streaks.win).toBe(3);
  });

  it('handles an empty career', () => {
    const r = scanMatches([]);
    expect(r.distribution).toEqual([0, 0, 0, 0, 0, 0, 0]);
    expect(r.streaks).toEqual({ win: 0, unbeaten: 0, clean_sheet: 0, scoring: 0 });
    expect(r.competitions).toEqual([]);
  });
});

describe('grounds', () => {
  it('needs five visits before a ground counts as a fortress', () => {
    expect(pickFortress([G({ stadium: 'Small', matches: 4, win_rate: 100 })])).toBeNull();
    expect(pickFortress([G({ stadium: 'Real', matches: 5, win_rate: 80 })])?.stadium).toBe('Real');
  });

  it('picks the highest win rate, breaking ties on visits', () => {
    const f = pickFortress([
      G({ stadium: 'A', matches: 6, win_rate: 70 }),
      G({ stadium: 'B', matches: 20, win_rate: 70 }),
      G({ stadium: 'C', matches: 9, win_rate: 65 }),
    ]);
    expect(f?.stadium).toBe('B');
  });

  it('only calls a ground a graveyard when you have actually lost there', () => {
    expect(pickGraveyard([G({ matches: 5, wins: 0, draws: 5, losses: 0, win_rate: 0 })])).toBeNull();
    expect(
      pickGraveyard([G({ stadium: 'Bad', matches: 3, wins: 0, draws: 1, losses: 2, win_rate: 0 })])
        ?.stadium,
    ).toBe('Bad');
  });

  it('counts unbeaten grounds only past the visit floor', () => {
    expect(
      neverLostCount([
        G({ matches: 2, losses: 0 }),
        G({ matches: 4, losses: 0 }),
        G({ matches: 9, losses: 2 }),
      ]),
    ).toBe(1);
  });
});
