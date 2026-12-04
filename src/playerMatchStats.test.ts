import { describe, it, expect } from 'vitest';
import { sanitizePlayerStats, mergePlayerStats, playerStatLabel, playerStatColumns, formatPlayerStat, playerStatGroups, playerStatSummary, seasonPlayerStats, statLeaders, statTotals, compareRadar, teamSeasonFmStats } from './playerMatchStats';
import { parseMatchReport, mergeReportIntoMatch, reportPlayers, type BindingLine } from './pluginScreens';
import { pluginMatchExtras } from './pluginApi';

describe('sanitizePlayerStats', () => {
  it('keeps FM keys with numbers', () => {
    expect(sanitizePlayerStats('{"PassesCompleted":"54","DistanceRan":11.234,"bad key":3,"Flag":"True"}')).toEqual({ PassesCompleted: 54, DistanceRan: 11.23 });
    expect(sanitizePlayerStats({})).toBeNull();
  });
  it('keeps all six Player Stats tabs of one player (well over 80 numbers)', () => {
    const many = Object.fromEntries(Array.from({ length: 150 }, (_, i) => [`Stat${i}`, i]));
    expect(Object.keys(sanitizePlayerStats(many)!)).toHaveLength(150);
  });
});

describe('mergePlayerStats', () => {
  it('fills only what is missing', () => {
    expect(mergePlayerStats({ PassesCompleted: 54 }, { PassesCompleted: 60, Tackles: 3 })).toEqual({ merged: { PassesCompleted: 54, Tackles: 3 }, added: 1 });
    expect(mergePlayerStats(null, null)).toEqual({ merged: null, added: 0 });
  });
});

describe('labels and columns', () => {
  it('splits FM keys into words', () => {
    expect(playerStatLabel('PassesCompleted')).toBe('Passes completed');
    expect(playerStatLabel('KeyPasses')).toBe('Key passes');
    expect(playerStatLabel('DistanceRan')).toBe('Distance (km)');
  });
  it('puts the keys most players have first', () => {
    expect(playerStatColumns([{ A: 1, B: 2 }, { B: 1 }, null])).toEqual(['B', 'A']);
  });
  it('puts xG, xA, pass % and distance first, in that order', () => {
    expect(playerStatColumns([{ DistanceRan: 6.5, Tackles: 2, ExpectedAssists: 0, PassCompletionPercentage: 81, ExpectedGoals: 0.1 }]))
      .toEqual(['ExpectedGoals', 'ExpectedAssists', 'PassCompletionPercentage', 'DistanceRan', 'Tackles']);
  });
  it('formats a stat for the player row', () => {
    expect(formatPlayerStat('ExpectedGoals', 0.117)).toBe('xG 0.12');
    expect(formatPlayerStat('ExpectedAssists', 0)).toBe('xA 0.00');
    expect(formatPlayerStat('PassCompletionPercentage', 81)).toBe('Pass 81%');
    expect(formatPlayerStat('DistanceRan', 12.23)).toBe('12.2 km');
    expect(formatPlayerStat('KeyPasses', 3)).toBe('Key passes 3');
  });
});

describe('the report parser collects every other number a player row binds', () => {
  const row = 'x/TeamFormationHomeCarousel1/y/AllPlayerStats2/TileVariables3/0/items0/1A';
  const lines: BindingLine[] = [
    { path: 'x/MatchResult1/0/Fixture/Result', value: '2 - 0' },
    { path: `${row}/2/row/Player/ShirtName`, value: 'Gabay' },
    { path: `${row}/row/TotalRating`, value: '8.1' },
    { path: `${row}/row/Goals`, value: '1' },
    { path: `${row}/row/PassesCompleted`, value: '54' },
    { path: `${row}/row/KeyPasses`, value: '3' },
    { path: `${row}/row/IsCaptain`, value: 'True' },
    { path: `${row}/row/Player/Age`, value: '23' },
  ];
  const report = parseMatchReport(lines)!;
  it('reads them into stats', () => {
    expect(report.players[0]).toMatchObject({ name: 'Gabay', rating: 8.1, goals: 1, stats: { PassesCompleted: 54, KeyPasses: 3 } });
  });
  it('carries them to the match the plugin recorded, and to the extras the server saves', () => {
    expect(reportPlayers(report, 'home')[0]).toMatchObject({ fm_stats: { PassesCompleted: 54, KeyPasses: 3 } });
    const m = mergeReportIntoMatch({ players: [{ name: 'Gabay', rating: 0 }] }, report, 'home');
    expect(m.players[0]).toMatchObject({ rating: 8.1, fm_stats: { PassesCompleted: 54, KeyPasses: 3 } });
    expect(pluginMatchExtras(m).players[0].fmStats).toEqual({ PassesCompleted: 54, KeyPasses: 3 });
  });
});

describe('playerStatGroups / playerStatSummary — the Player Stats screen', () => {
  const glazer = { DefendingFreeKicks: 2, TotalSaves: 8, SavesHeld: 4, SavesParried: 4, ShotsFaced: 7, Conceded: 1, ShortPassesCompleted: 24, ShortPassesAttempted: 24, PassCompleted: 42, PassAttempts: 42, PassCompletionPercentage: 100, TotalShots: 0, ShotsOnTarget: 0, DistanceRan: 4.2, Mystery: 3 };
  it('groups the numbers, pairs made / attempted, skips empty groups', () => {
    const g = playerStatGroups(glazer);
    expect(g.map((x) => x.group)).toEqual(['Passing', 'Goalkeeping', 'Physical', 'Set pieces', 'Other']);
    expect(g[0].items[0]).toEqual({ key: 'PassCompleted', label: 'Passes', value: '42/42 · 100%' });
    expect(g[1].items.find((i) => i.label === 'Saves')?.value).toBe('8');
    expect(g.at(-1)!.items).toEqual([{ key: 'Mystery', label: 'Mystery', value: '3' }]);
  });
  it('a short line for the closed row', () => {
    expect(playerStatSummary(glazer)).toBe('Pass 100% · 8 saves · 4.2 km');
    expect(playerStatSummary({ ExpectedGoals: 0.41, TotalShots: 3, ShotsOnTarget: 2, KeyPasses: 1 })).toBe('xG 0.41 · 3 shots (2 on target) · 1 key pass');
  });
});

describe('seasonPlayerStats / statLeaders — over a season', () => {
  const rows = [
    { minutes_played: 90, fm_stats: { KeyPasses: 2, PassCompleted: 40, PassAttempts: 50, PassCompletionPercentage: 80, ExpectedGoals: 0.4, DistanceRan: 10.5 } },
    { minutes_played: 45, fm_stats: { KeyPasses: 1, PassCompleted: 20, PassAttempts: 20, ExpectedGoals: 0.2, DistanceRan: 5 } },
    // A screenshot match: no FM numbers, its minutes don't count.
    { minutes_played: 90, fm_stats: null },
  ];
  it('totals each stat, per 90 over the minutes of matches that carry it', () => {
    const s = seasonPlayerStats(rows)!;
    expect(s).toMatchObject({ matches: 2, minutes: 135 });
    const item = (label: string) => s.groups.flatMap((g) => g.items).find((i) => i.label === label)!;
    expect(item('Key passes')).toEqual({ key: 'KeyPasses', label: 'Key passes', total: '3', per90: '2.00' });
    // From the totals: 60/70, not the average of 80% and 100%.
    expect(item('Passes')).toMatchObject({ total: '60/70 · 86%', per90: '40.00' });
    expect(item('xG')).toMatchObject({ total: '0.60', per90: '0.40' });
    expect(item('Distance')).toMatchObject({ total: '15.5 km', per90: '10.3 km' });
    expect(seasonPlayerStats([{ minutes_played: 90, fm_stats: null }])).toBeNull();
  });
  it('ranks a board by total or per 90 — a cameo never tops the per-90 one', () => {
    const players = [
      { name: 'Lavi', totals: statTotals([{ minutes_played: 900, fm_stats: { KeyPasses: 10 } }]).totals },
      { name: 'Cameo', totals: statTotals([{ minutes_played: 20, fm_stats: { KeyPasses: 2 } }]).totals },
      { name: 'Dasa', totals: statTotals([{ minutes_played: 300, fm_stats: { KeyPasses: 6 } }]).totals },
    ];
    expect(statLeaders(players, 'KeyPasses', 'total').map((r) => r.name)).toEqual(['Lavi', 'Dasa', 'Cameo']);
    expect(statLeaders(players, 'KeyPasses', 'per90').map((r) => [r.name, r.per90?.toFixed(2)])).toEqual([['Dasa', '1.80'], ['Lavi', '1.00']]);
  });
});

describe('compareRadar — two players against the squad best', () => {
  const p = (name: string, minutes: number, stats: Record<string, number>) => ({ name, totals: statTotals([{ minutes_played: minutes, fm_stats: stats }]).totals });
  const players = [
    p('Lavi', 900, { KeyPasses: 20, TackleCompleted: 10 }),
    p('Dasa', 450, { KeyPasses: 5, TackleCompleted: 15 }),
    // 2 key passes in 20 minutes = 9 / 90: too few minutes to set the ring.
    p('Cameo', 20, { KeyPasses: 2 }),
  ];
  it('scales each axis to the best per 90 among regulars', () => {
    const axes = compareRadar(players, 'Lavi', 'Dasa');
    expect(axes.map((x) => x.id)).toEqual(['kp', 'tackles']);
    const kp = axes[0];
    expect(kp.best).toBe(2);
    expect([kp.aPct, kp.bPct]).toEqual([100, 50]);
    expect(axes[1]).toMatchObject({ aPct: 33, bPct: 100, best: 3 });
  });
  it('under 90 minutes a player has no per-90 figure to draw', () => {
    const kp = compareRadar(players, 'Cameo', 'Lavi')[0];
    expect(kp).toMatchObject({ a: null, aPct: 0, bPct: 100, best: 2 });
  });
});

describe('teamSeasonFmStats — the squad over a season', () => {
  it('adds every player up, per game over the matches that carry each number', () => {
    const t = teamSeasonFmStats([
      { match_id: 1, fm_stats: { KeyPasses: 3, PassCompleted: 200, PassAttempts: 250, ExpectedGoals: 1.1, PassCompletionPercentage: 80 } },
      { match_id: 1, fm_stats: { KeyPasses: 2, PassCompleted: 100, PassAttempts: 110, ExpectedGoals: 0.3 } },
      { match_id: 2, fm_stats: { KeyPasses: 4, PassCompleted: 300, PassAttempts: 340 } },
      { match_id: 3, fm_stats: null },
    ])!;
    expect(t.matches).toBe(2);
    const item = (label: string) => t.groups.flatMap((g) => g.items).find((i) => i.label === label)!;
    expect(item('Key passes')).toMatchObject({ total: '9', perGame: '4.5' });
    expect(item('Passes')).toMatchObject({ total: '600/700 · 86%', perGame: '300.0/350.0' });
    // xG came from match 1 only.
    expect(item('xG')).toMatchObject({ total: '1.40', perGame: '1.40' });
    expect(teamSeasonFmStats([{ match_id: 1, fm_stats: null }])).toBeNull();
  });
});
