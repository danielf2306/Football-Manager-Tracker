import { describe, it, expect } from 'vitest';
import { decidedLabel, decidedFromPayload, shootoutResult, shootoutOf, resultLine } from './matchDecided';

describe('decidedLabel', () => {
  it('says how a match was settled beyond 90 minutes', () => {
    expect(decidedLabel({ extra_time: 1 })).toBe('AET');
    expect(decidedLabel({ extra_time: true, pens_for: 4, pens_against: 3 })).toBe('AET · pens 4–3');
    expect(decidedLabel({ pens_for: 5, pens_against: 4 })).toBe('pens 5–4');
  });
  it('is null for a match settled in 90 minutes or with half a shootout', () => {
    expect(decidedLabel({})).toBeNull();
    expect(decidedLabel({ extra_time: 0 })).toBeNull();
    expect(decidedLabel({ pens_for: 4, pens_against: null })).toBeNull();
    expect(decidedLabel(null)).toBeNull();
  });
});

describe('shootoutResult', () => {
  it('names who went through', () => {
    expect(shootoutResult({ pens_for: 4, pens_against: 2 })).toBe('W');
    expect(shootoutResult({ pens_for: 2, pens_against: 4 })).toBe('L');
    expect(shootoutResult({})).toBeNull();
    expect(shootoutOf({ pens_for: '3' as never, pens_against: 1 })).toEqual({ for: 3, against: 1 });
  });
});

describe('decidedFromPayload', () => {
  it('reads extra time from a player who played more than 90 minutes (the recorder plays 4 periods as 120)', () => {
    expect(decidedFromPayload({ players: [{ minutes_played: 90 }, { minutes_played: 120 }] }).extraTime).toBe(true);
    expect(decidedFromPayload({ players: [{ minutes_played: 90 }, { minutes_played: 12 }] }).extraTime).toBeNull();
    expect(decidedFromPayload({ extra_time: true, players: [] }).extraTime).toBe(true);
  });
  it('keeps a shootout only when both sides are known', () => {
    expect(decidedFromPayload({ pens_for: 4, pens_against: 3 })).toMatchObject({ pensFor: 4, pensAgainst: 3 });
    expect(decidedFromPayload({ pens_for: 4 })).toMatchObject({ pensFor: null, pensAgainst: null });
    expect(decidedFromPayload({ pens_for: -1, pens_against: 3 })).toMatchObject({ pensFor: null });
  });
});

describe('resultLine', () => {
  it('says how the match ended', () => {
    expect(resultLine({ goals_for: 2, goals_against: 1 })).toEqual({ text: 'FULL TIME · WIN', tone: 'W' });
    expect(resultLine({ goals_for: 3, goals_against: 2, extra_time: 1 })).toEqual({ text: 'AFTER EXTRA TIME · WIN', tone: 'W' });
    expect(resultLine({ goals_for: 1, goals_against: 1, pens_for: 4, pens_against: 3 })).toEqual({ text: 'WON 4–3 ON PENALTIES', tone: 'W' });
    expect(resultLine({ goals_for: 1, goals_against: 1, extra_time: 1, pens_for: 2, pens_against: 4 })).toEqual({ text: 'AFTER EXTRA TIME · LOST 2–4 ON PENALTIES', tone: 'L' });
    expect(resultLine({ goals_for: 1, goals_against: 1 })).toEqual({ text: 'FULL TIME · DRAW', tone: 'D' });
  });
});
