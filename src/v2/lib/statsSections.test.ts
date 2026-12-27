import { describe, it, expect } from 'vitest';
import {
  resultOf,
  normalizeMatches,
  recordOf,
  seasonHero,
  isUefaProper,
  chronological,
  formOf,
  seasonVerdict,
  headlineMetrics,
  topScorer,
  biggestWin,
  longestWinStreak,
  longestUnbeaten,
  cleanSheets,
  summaryStandouts,
  type SMatch,
  type SPlayer,
} from './statsSections';

const M = (gf: number, ga: number, over: Partial<SMatch> = {}): SMatch => ({
  goals_for: gf,
  goals_against: ga,
  venue: 'home',
  ...over,
});

describe('resultOf', () => {
  it('classifies W / D / L', () => {
    expect(resultOf(M(2, 0))).toBe('W');
    expect(resultOf(M(1, 1))).toBe('D');
    expect(resultOf(M(0, 3))).toBe('L');
  });
});

describe('normalizeMatches', () => {
  it('adds res, gd and pts and preserves order', () => {
    const out = normalizeMatches([M(3, 1), M(0, 0), M(0, 2)]);
    expect(out.map((m) => m.res)).toEqual(['W', 'D', 'L']);
    expect(out.map((m) => m.gd)).toEqual([2, 0, -2]);
    expect(out.map((m) => m.pts)).toEqual([3, 1, 0]);
  });
});

describe('recordOf', () => {
  it('tallies a mixed set', () => {
    const r = recordOf([M(2, 0), M(1, 1), M(0, 1), M(3, 0)]);
    expect(r).toMatchObject({ p: 4, w: 2, d: 1, l: 1, gf: 6, ga: 2, gd: 4, pts: 7 });
    expect(r.ppg).toBeCloseTo(1.75, 2);
    expect(r.winPct).toBe(50);
  });

  it('is all-zero for an empty set (no division by zero)', () => {
    const r = recordOf([]);
    expect(r).toMatchObject({ p: 0, w: 0, d: 0, l: 0, pts: 0, ppg: 0, winPct: 0 });
  });
});

describe('chronological / formOf', () => {
  it('sorts oldest → newest by date', () => {
    const a = M(1, 0, { match_date: '2025-09-01', opponent: 'B' });
    const b = M(2, 0, { match_date: '2025-08-01', opponent: 'A' });
    expect(chronological([a, b]).map((m) => m.opponent)).toEqual(['A', 'B']);
  });

  it('formOf returns the last n results oldest-first', () => {
    const ms = [
      M(1, 0, { match_date: '2025-08-01' }),
      M(0, 1, { match_date: '2025-08-08' }),
      M(2, 2, { match_date: '2025-08-15' }),
      M(3, 0, { match_date: '2025-08-22' }),
    ];
    expect(formOf(ms, 3)).toEqual(['L', 'D', 'W']);
  });

  it('keeps undated matches at the end', () => {
    const dated = M(1, 0, { match_date: '2025-08-01', opponent: 'dated' });
    const undated = M(0, 0, { match_date: null, opponent: 'undated' });
    expect(chronological([undated, dated]).map((m) => m.opponent)).toEqual(['dated', 'undated']);
  });
});

describe('seasonVerdict', () => {
  it('combines record, form and an injected position', () => {
    const ms = [M(2, 0, { match_date: '2025-08-01' }), M(0, 1, { match_date: '2025-08-08' })];
    const v = seasonVerdict(ms, 3);
    expect(v).toMatchObject({ p: 2, w: 1, l: 1, pos: 3 });
    expect(v.form).toEqual(['W', 'L']);
  });

  it('defaults position to null', () => {
    expect(seasonVerdict([]).pos).toBeNull();
  });
});

describe('headlineMetrics', () => {
  it('formats the four tiles from string aggregates', () => {
    const out = headlineMetrics({ average_possession: '53', xg: '1.85', shot_conversion: '14.2', oppda: '9.1' });
    expect(out.map((m) => m.value)).toEqual(['53%', '1.85', '14.2%', '9.1']);
    expect(out.filter((m) => m.accent).map((m) => m.key)).toEqual(['poss', 'xgm']);
  });

  it('falls back to zeros when the aggregate is missing', () => {
    const out = headlineMetrics(null);
    expect(out.map((m) => m.value)).toEqual(['0%', '0.00', '0%', '0']);
  });
});

describe('player + margin helpers', () => {
  const players: SPlayer[] = [
    { name: 'Abada', goals: 20, assists: 7 },
    { name: 'Khannouss', goals: 11, assists: 9 },
    { name: 'Keeper', goals: 0, assists: 0 },
  ];

  it('topScorer picks the highest scorer and ignores 0-goal players', () => {
    expect(topScorer(players)?.name).toBe('Abada');
    expect(topScorer([{ name: 'X', goals: 0 }])).toBeNull();
  });

  it('biggestWin maximises GD then goals scored', () => {
    const ms = [M(2, 0, { opponent: 'A' }), M(5, 1, { opponent: 'B' }), M(4, 0, { opponent: 'C' })];
    expect(biggestWin(ms)).toMatchObject({ gf: 5, ga: 1, gd: 4, opponent: 'B' });
    expect(biggestWin([M(0, 1), M(1, 1)])).toBeNull();
  });

  it('streak helpers walk chronologically', () => {
    const ms = [
      M(1, 0, { match_date: '2025-08-01' }),
      M(2, 0, { match_date: '2025-08-08' }),
      M(1, 1, { match_date: '2025-08-15' }),
      M(0, 1, { match_date: '2025-08-22' }),
      M(3, 0, { match_date: '2025-08-29' }),
    ];
    expect(longestWinStreak(ms)).toBe(2);
    expect(longestUnbeaten(ms)).toBe(3);
    expect(cleanSheets(ms)).toBe(3);
  });
});

describe('summaryStandouts', () => {
  it('emits a tile per available stat', () => {
    const ms = [M(4, 0, { venue: 'home', opponent: 'Rivals' }), M(0, 1, { venue: 'away' })];
    const players: SPlayer[] = [{ name: 'Abada', goals: 12 }];
    const out = summaryStandouts(ms, players);
    expect(out.map((s) => s.to)).toEqual(['playersCat', 'analysisCat', 'streaksCat', 'playingStyleCat']);
    expect(out[0].big).toBe('12');
    expect(out[2].big).toBe('4–0');
  });

  it('drops the scorer tile when nobody has scored', () => {
    const out = summaryStandouts([M(0, 0)], []);
    expect(out.find((s) => s.to === 'playersCat')).toBeUndefined();
  });
});

describe('seasonHero', () => {
  const m = (competition: string, gf: number, ga: number, match_date: string | null = null) => ({ competition, goals_for: gf, goals_against: ga, match_date });
  it('records every competitive match and keeps league / European points apart', () => {
    const lg = [m("Ligat Ha'Al", 2, 0), m("Ligat Ha'Al", 1, 0), m("Ligat Ha'Al", 3, 1)];
    const rest = [m('Europa League', 4, 0, '2027-09-23'), m('Europa League', 1, 1, '2027-10-07'), m('Europa League', 2, 0, '2028-02-15'), m('EL Qualifiers', 1, 1), m('CL Qualifiers', 0, 1), m('Toto Cup', 0, 0), m('Super Cup', 2, 0), m('Friendly', 3, 0)];
    const out = seasonHero(recordOf(lg), [...lg, ...rest]);
    expect([out.w, out.d, out.l]).toEqual([6, 3, 1]);
    // league phase only: the February knockout tie doesn't count — 3 + 1
    expect([out.leaguePts, out.euroPts, out.euroLabel, out.pts]).toEqual([9, 4, 'UEL', 9]);
  });
  it('knows the Hebrew names; no European matches → no European points', () => {
    expect(isUefaProper('ליגת האלופות')).toBe(true);
    expect(isUefaProper('מוקדמות ליגת האלופות')).toBe(false);
    const lg = [m('ליגת העל', 1, 0)];
    const out = seasonHero(recordOf(lg), [...lg, m('גביע המדינה', 1, 1)]);
    expect([out.w, out.d, out.euroPts, out.leaguePts]).toEqual([1, 1, null, 3]);
  });
});
