import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { gunzipSync } from 'zlib';
import { join } from 'path';
import { decodeMatchEvents, goalDetails, playerEventStats, sideTotals, sanitizeEventStats, isShotAttempt, formatEventStats } from './matchEventStats';

// A real FM27 recording (Maccabi Haifa 2-2 Ironi Tiberias, Toto Cup) in the
// shape the plugin sends it: match_events = { kinds, rows }.
const fx = JSON.parse(gunzipSync(readFileSync(join(__dirname, '__fixtures__/match-events/tiberias-2-2.json.gz'))).toString('utf8'));
const events = decodeMatchEvents(fx.match_events);
const id = (name: string) => Number(Object.entries(fx.players as Record<string, { name: string }>).find(([, p]) => p.name === name)![0]);

describe('decodeMatchEvents', () => {
  it('reads every row, in time order', () => {
    expect(events).toHaveLength(1784);
    expect(events.every((e, i) => i === 0 || events[i - 1].t <= e.t)).toBe(true);
    expect(events[0]).toMatchObject({ kind: 'EventStartMatch', side: 0 });
  });
  it('drops what is malformed, never throws', () => {
    expect(decodeMatchEvents(null)).toEqual([]);
    expect(decodeMatchEvents({ kinds: ['EventGoalScored', 'rm -rf'], rows: [[1, 1, 0, 0, 5], [2, 1, 0, 1, 5], 'x', [3]] }))
      .toEqual([{ t: 1, minute: 1, side: 0, kind: 'EventGoalScored', players: [5] }]);
  });
});

describe('goalDetails', () => {
  it('tells how each goal was scored and set up', () => {
    expect(goalDetails(events).map((g) => ({ ...g, minute: undefined }))).toEqual([
      // "A real belter of a goal by Dasa!" after a one-two with Mohamed.
      { side: 0, scorer: id('E. Dasa'), assister: id('A. Mohamed'), goalType: 'long_range', assistType: 'one_two', minute: undefined },
      // Bruninho's first-time ball into Toklomati's path; "in the clear".
      { side: 0, scorer: id('I. Toklomati'), assister: id('Bruninho'), goalType: 'shot', assistType: 'through_ball', minute: undefined },
      { side: 1, scorer: id('A. Miranyan'), assister: id('Q. Ghanem'), goalType: 'shot', assistType: 'one_two', minute: undefined },
      { side: 1, scorer: id('S. Farhud'), assister: null, goalType: 'shot', assistType: null, minute: undefined },
    ]);
  });
  it('reads headers, free kicks and penalties from the shot', () => {
    const ev = (t: number, kind: string, players: number[], side: 0 | 1 = 0) => ({ t, minute: 10, side, kind, players });
    expect(goalDetails([ev(1, 'EventCrossLowNearPostFromLeft', [7, 9]), ev(5, 'EventShotHeader', [9, 1]), ev(8, 'EventGoalScored', [9, 7])])[0])
      .toMatchObject({ goalType: 'header', assistType: 'cross' });
    expect(goalDetails([ev(5, 'EventShotFreeKick', [9, 1]), ev(8, 'EventGoalScored', [9])])[0].goalType).toBe('free_kick');
    expect(goalDetails([ev(8, 'EventGoalScored', [9])])[0].goalType).toBeNull();
  });
});

describe('playerEventStats', () => {
  const stats = playerEventStats(events);
  it("comes close to FM's own numbers for the match", () => {
    const [home, away] = sideTotals(events, stats);
    // FM: shots 14 / 7, on target 4 / 3, offsides 4 / 2, headers won 16 / 15.
    expect(home).toMatchObject({ shots: 15, shotsOnTarget: 4, offsides: 4, headersWon: 15 });
    expect(away).toMatchObject({ shots: 7, shotsOnTarget: 3, offsides: 2, headersWon: 15 });
    // FM's shot map: 1 of their shots saved, 2 of ours.
    expect(stats.get(id('O. Glazer'))).toEqual({ saves: 1 });
    expect(stats.get(id('I. Sharon'))).toEqual({ saves: 2 });
  });
  it('credits the actor', () => {
    expect(stats.get(id('I. Toklomati'))).toMatchObject({ shots: 2, shotsOnTarget: 2 });
    expect(stats.get(id('N. Lonwijk'))).toMatchObject({ clearances: 9, interceptions: 5 });
    expect(stats.get(id('Bruninho'))).toMatchObject({ shots: 5, keyPasses: 2 });
  });
  it("a shot's follow-up is not a second shot", () => {
    expect(isShotAttempt({ t: 0, minute: 1, side: 0, kind: 'EventShotOver', players: [5] })).toBe(false);
    expect(isShotAttempt({ t: 0, minute: 1, side: 0, kind: 'EventShotHeader', players: [5, 1] })).toBe(true);
  });
});

describe('formatEventStats', () => {
  it('reads as one line, shots first', () => {
    expect(formatEventStats({ tackles: 3, shots: 2, shotsOnTarget: 1, keyPasses: 1 })).toBe('Shots 2 (1 on target) · Key passes 1 · Tackles 3');
    expect(formatEventStats({ saves: 2 })).toBe('Saves 2');
  });
});

describe('sanitizeEventStats', () => {
  it('keeps known positive counts', () => {
    expect(sanitizeEventStats('{"shots":2,"tackles":0,"x":5,"saves":"3"}')).toEqual({ shots: 2, saves: 3 });
    expect(sanitizeEventStats('nope')).toBeNull();
  });
});
