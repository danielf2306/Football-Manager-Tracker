import { describe, it, expect } from 'vitest';
import { predictMatch, nearMilestones, describeMilestone, type ScoreLine, type TableRow } from './matchPrediction';

const games = (n: number, gf: number, ga: number): ScoreLine[] =>
  Array.from({ length: n }, () => ({ goals_for: gf, goals_against: ga }));

const league: TableRow[] = Array.from({ length: 14 }, () => ({ played: 20, goalsFor: 27, goalsAgainst: 27 }));

describe('predictMatch', () => {
  it('adds up to 100 and favours a strong side at home against a weak one', () => {
    const p = predictMatch({
      ours: games(20, 2.5, 0.5) as ScoreLine[],
      theirRow: { played: 20, goalsFor: 14, goalsAgainst: 40 },
      leagueRows: league,
      meetings: [],
      venue: 'home',
    });
    expect(p.win + p.draw + p.loss).toBe(100);
    expect(p.win).toBeGreaterThan(70);
    expect(p.ourGoals).toBeGreaterThan(p.theirGoals);
    expect(p.score.for).toBeGreaterThan(p.score.against);
    expect(p.confidence).toBe('high');
  });

  it('turns the other way for a weak side away at a strong one', () => {
    const p = predictMatch({
      ours: games(15, 0.6, 2),
      theirRow: { played: 20, goalsFor: 45, goalsAgainst: 12 },
      leagueRows: league,
      meetings: [],
      venue: 'away',
    });
    expect(p.loss).toBeGreaterThan(p.win);
  });

  it('home advantage alone tips an even match', () => {
    const even = { ours: games(10, 1.35, 1.35), theirRow: { played: 10, goalsFor: 13.5, goalsAgainst: 13.5 }, leagueRows: league, meetings: [] };
    const home = predictMatch({ ...even, venue: 'home' });
    const away = predictMatch({ ...even, venue: 'away' });
    expect(home.win).toBeGreaterThan(home.loss);
    expect(away.loss).toBeGreaterThan(away.win);
    expect(home.win).toBe(away.loss);
  });

  it('with no data is a low-confidence near coin flip on the default average', () => {
    const p = predictMatch({ ours: [], theirRow: null, leagueRows: [], meetings: [], venue: 'neutral' });
    expect(p.confidence).toBe('low');
    expect(p.win).toBe(p.loss);
    expect(p.ourGoals).toBe(1.4);
    expect(p.basis).toEqual([]);
  });

  it('shrinks a small sample toward the league average', () => {
    const p = predictMatch({ ours: games(2, 6, 0), theirRow: null, leagueRows: league, meetings: [], venue: 'neutral' });
    expect(p.ourGoals).toBeLessThan(3.5);
  });

  it('lets two or more meetings pull the numbers a little', () => {
    const base = { ours: games(10, 1.35, 1.35), theirRow: { played: 10, goalsFor: 13.5, goalsAgainst: 13.5 }, leagueRows: league, venue: 'neutral' as const };
    const without = predictMatch({ ...base, meetings: [] });
    const withH2h = predictMatch({ ...base, meetings: [{ goals_for: 4, goals_against: 0 }, { goals_for: 3, goals_against: 0 }] });
    expect(withH2h.ourGoals).toBeGreaterThan(without.ourGoals);
    expect(withH2h.theirGoals).toBeLessThan(without.theirGoals);
    expect(withH2h.basis).toContain('2 past meetings');
  });
});

describe('nearMilestones', () => {
  it('lists players a step from a round number, closest first', () => {
    const out = nearMilestones([
      { name: 'Ratner', goals: 99, assists: 3, apps: 120 },
      { name: 'Glazer', goals: 8, assists: 48, apps: 49 },
      { name: 'Far', goals: 5, assists: 2, apps: 30 },
    ]);
    expect(out.map((m) => `${m.name}:${m.type}:${m.target}:${m.needed}`)).toEqual([
      'Ratner:goals:100:1',
      'Glazer:apps:50:1',
      'Glazer:assists:50:2',
      'Glazer:goals:10:2',
    ]);
  });

  it('describes each one', () => {
    expect(describeMilestone({ name: 'x', type: 'goals', target: 100, current: 99, needed: 1 })).toBe('1 goal from 100');
    expect(describeMilestone({ name: 'x', type: 'assists', target: 50, current: 48, needed: 2 })).toBe('2 assists from 50');
    expect(describeMilestone({ name: 'x', type: 'apps', target: 50, current: 49, needed: 1 })).toBe('next game is his 50th appearance');
  });
});
