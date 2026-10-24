import { describe, it, expect } from 'vitest';
import { normalizePluginBracket, completeTie, bracketChanges, type BracketTie } from './knockoutBracket';

const tie = (o: Partial<BracketTie>): BracketTie => ({
  round_key: 'qf', slot: 0, home_team: 'Maccabi Haifa', away_team: 'Atalanta',
  leg1_home_score: null, leg1_away_score: null, leg2_home_score: null, leg2_away_score: null,
  agg_home: null, agg_away: null, pens_home: null, pens_away: null, winner_team: null, ...o,
});

describe('normalizePluginBracket', () => {
  it('accepts FM sub-competition names and FM stage names', () => {
    const r = normalizePluginBracket({
      competition: 'UefaChampionsLeague',
      ties: [
        { round_key: 'SemiFinal', home_team: 'Real Madrid', away_team: 'Arsenal' },
        { round: 'QuarterFinal', home_team: 'Maccabi Haifa', away_team: 'Atalanta', leg1_home_score: 2, leg1_away_score: 1, leg2_home_score: 1, leg2_away_score: 1 },
        { round_key: 'qf', home_team: 'PSG', away_team: 'Inter' },
      ],
    });
    if ('error' in r) throw new Error(r.error);
    expect(r.competition).toBe('Champions League');
    // Sorted by round, slots per round in order.
    expect(r.ties.map((t) => [t.round_key, t.slot, t.home_team])).toEqual([
      ['qf', 0, 'Maccabi Haifa'], ['qf', 1, 'PSG'], ['sf', 0, 'Real Madrid'],
    ]);
    expect(r.ties[0]).toMatchObject({ agg_home: 3, agg_away: 2, winner_team: 'Maccabi Haifa' });
  });

  it('rejects an unknown round instead of guessing', () => {
    const r = normalizePluginBracket({ competition: 'Europa League', ties: [{ round_key: 'FirstRound', home_team: 'A', away_team: 'B' }] });
    expect(r.ok).toBe(false);
  });

  it('rejects other competitions and empty trees', () => {
    expect(normalizePluginBracket({ competition: 'Premier League', ties: [{ round_key: 'qf', home_team: 'A' }] }).ok).toBe(false);
    expect(normalizePluginBracket({ competition: 'Conference League', ties: [] }).ok).toBe(false);
  });

  it('drops duplicate ties and never keeps a leg 2 on the final', () => {
    const r = normalizePluginBracket({ competition: 'Europa League', ties: [
      { round_key: 'final', home_team: 'Roma', away_team: 'Porto', leg1_home_score: 1, leg1_away_score: 0, leg2_home_score: 3 },
      { round_key: 'final', home_team: 'Roma', away_team: 'Porto' },
    ] });
    if ('error' in r) throw new Error(r.error);
    expect(r.ties).toHaveLength(1);
    expect(r.ties[0]).toMatchObject({ leg2_home_score: null, agg_home: 1, agg_away: 0, winner_team: 'Roma' });
  });
});

describe('completeTie', () => {
  it('waits for leg 2 before naming a winner', () => {
    const t = tie({ leg1_home_score: 3, leg1_away_score: 0 });
    completeTie(t);
    expect(t.winner_team).toBeNull();
  });
  it('settles a level aggregate on penalties', () => {
    const t = tie({ leg1_home_score: 1, leg1_away_score: 1, leg2_home_score: 0, leg2_away_score: 0, pens_home: 3, pens_away: 4 });
    completeTie(t);
    expect(t).toMatchObject({ agg_home: 1, agg_away: 1, winner_team: 'Atalanta' });
  });
  it('drops a winner that is neither team', () => {
    const t = tie({ agg_home: 2, agg_away: 2, winner_team: 'Somebody' });
    completeTie(t);
    expect(t.winner_team).toBeNull();
  });
});

describe('bracketChanges', () => {
  it('reports our draw, then our result', () => {
    const drawn = [tie({})];
    expect(bracketChanges([], drawn, 'Maccabi Haifa')).toEqual([{ type: 'draw', round: 'qf', opponent: 'Atalanta' }]);
    const decided = [tie({ winner_team: 'Maccabi Haifa' })];
    expect(bracketChanges(drawn, decided, 'maccabi haifa')).toEqual([{ type: 'advanced', round: 'qf', opponent: 'Atalanta' }]);
    const lost = [tie({ winner_team: 'Atalanta' })];
    expect(bracketChanges(drawn, lost, 'Maccabi Haifa')).toEqual([{ type: 'eliminated', round: 'qf', opponent: 'Atalanta' }]);
  });
  it('is quiet when nothing about us changed', () => {
    const t = [tie({ home_team: 'PSG', away_team: 'Inter' })];
    expect(bracketChanges(t, t, 'Maccabi Haifa')).toEqual([]);
  });
  it('names the champion once, whoever it is', () => {
    const final = tie({ round_key: 'final', home_team: 'Roma', away_team: 'Porto', winner_team: 'Porto' });
    expect(bracketChanges([], [final], 'Maccabi Haifa')).toEqual([{ type: 'champion', winner: 'Porto', runnerUp: 'Roma', isUs: false }]);
    expect(bracketChanges([final], [final], 'Maccabi Haifa')).toEqual([]);
    const ours = tie({ round_key: 'final', away_team: 'Roma', winner_team: 'Maccabi Haifa' });
    expect(bracketChanges([tie({ round_key: 'final', away_team: 'Roma' })], [ours], 'Maccabi Haifa'))
      .toEqual([{ type: 'advanced', round: 'final', opponent: 'Roma' }]);
  });
});

describe('a domestic cup bracket (State Cup, from its 32-team round)', () => {
  it('is accepted with r32 ties, single-match scores kept', () => {
    const r = normalizePluginBracket({
      competition: 'State Cup',
      ties: [
        { round_key: 'r32', home_team: 'Hapoel Acre', away_team: 'Maccabi Haifa', leg1_home_score: 0, leg1_away_score: 4, agg_home: 0, agg_away: 4, winner_team: 'Maccabi Haifa' },
        { round_key: 'r32', home_team: 'Hapoel Afula', away_team: 'Hapoel Hadera', leg1_home_score: 2, leg1_away_score: 3, agg_home: 2, agg_away: 3, winner_team: 'Hapoel Hadera' },
      ],
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.competition).toBe('State Cup');
    expect(r.ties.map((t) => [t.round_key, t.slot, t.leg1_home_score, t.agg_away, t.winner_team])).toEqual([
      ['r32', 0, 0, 4, 'Maccabi Haifa'], ['r32', 1, 2, 3, 'Hapoel Hadera'],
    ]);
  });
  it('still refuses a league', () => {
    expect(normalizePluginBracket({ competition: "Ligat Ha'Al", ties: [{ round_key: 'r32', home_team: 'A', away_team: 'B' }] }).ok).toBe(false);
  });
});
