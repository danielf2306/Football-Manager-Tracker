import { describe, it, expect } from 'vitest';
import { sanitizePlayerStats, mergePlayerStats, playerStatLabel, playerStatColumns, formatPlayerStat } from './playerMatchStats';
import { parseMatchReport, mergeReportIntoMatch, reportPlayers, type BindingLine } from './pluginScreens';
import { pluginMatchExtras } from './pluginApi';

describe('sanitizePlayerStats', () => {
  it('keeps FM keys with numbers', () => {
    expect(sanitizePlayerStats('{"PassesCompleted":"54","DistanceRan":11.234,"bad key":3,"Flag":"True"}')).toEqual({ PassesCompleted: 54, DistanceRan: 11.23 });
    expect(sanitizePlayerStats({})).toBeNull();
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
