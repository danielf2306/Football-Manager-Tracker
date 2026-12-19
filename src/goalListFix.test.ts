import { describe, it, expect } from 'vitest';
import { goalListPlan, goalListComplete, withoutGonePlayers, parseKeptMatches, incomingGoalsFitScore } from './goalListFix';

describe('goalListPlan', () => {
  it('raises a scorer his row counted short, and an assister', () => {
    expect(goalListPlan(
      [{ id: 1, goalsFor: 2 }],
      [{ matchId: 1, playerId: 10, goals: 1, assists: 0 }, { matchId: 1, playerId: 11, goals: 0, assists: 1 }],
      [
        { matchId: 1, playerId: 10, assistPlayerId: 11, isOwnGoal: false },
        { matchId: 1, playerId: 10, assistPlayerId: 11, isOwnGoal: false },
      ],
    )).toEqual([
      { matchId: 1, playerId: 10, goals: 2, assists: 0, insert: false },
      { matchId: 1, playerId: 11, goals: 0, assists: 2, insert: false },
    ]);
  });

  it('lowers a row over the list, never an assist; adds a missing scorer', () => {
    expect(goalListPlan(
      [{ id: 1, goalsFor: 2 }],
      [{ matchId: 1, playerId: 10, goals: 2, assists: 1 }],
      [
        { matchId: 1, playerId: 10, assistPlayerId: null, isOwnGoal: false },
        { matchId: 1, playerId: 12, assistPlayerId: null, isOwnGoal: false },
      ],
    )).toEqual([
      { matchId: 1, playerId: 10, goals: 1, assists: 1, insert: false },
      { matchId: 1, playerId: 12, goals: 1, assists: 0, insert: true },
    ]);
  });

  it('leaves a match whose list does not add up, and one already in line', () => {
    expect(goalListPlan(
      [{ id: 1, goalsFor: 3 }, { id: 2, goalsFor: 2 }, { id: 3, goalsFor: 1 }],
      [{ matchId: 1, playerId: 10, goals: 3, assists: 0 }, { matchId: 2, playerId: 10, goals: 1, assists: 0 }, { matchId: 3, playerId: 10, goals: 0, assists: 0 }],
      [
        { matchId: 1, playerId: 10, assistPlayerId: null, isOwnGoal: false },
        { matchId: 2, playerId: 10, assistPlayerId: null, isOwnGoal: false },
        { matchId: 2, playerId: null, assistPlayerId: null, isOwnGoal: true },
        { matchId: 3, playerId: null, assistPlayerId: null, isOwnGoal: false },
      ],
    )).toEqual([]);
  });

  it('needs every goal named', () => {
    expect(goalListComplete(1, [{ matchId: 1, playerId: null, assistPlayerId: null, isOwnGoal: false }])).toBe(false);
    expect(goalListComplete(0, [])).toBe(false);
  });
});

describe('withoutGonePlayers', () => {
  const known = new Set([10, 11]);
  it('drops an assister whose player row is gone, keeping the goal', () => {
    const goals = withoutGonePlayers([{ matchId: 1, playerId: 10, assistPlayerId: 1033, isOwnGoal: false }], known);
    expect(goals).toEqual([{ matchId: 1, playerId: 10, assistPlayerId: null, isOwnGoal: false }]);
    expect(goalListPlan([{ id: 1, goalsFor: 1 }], [{ matchId: 1, playerId: 10, goals: 1, assists: 0 }], goals)).toEqual([]);
  });
  it('a gone scorer leaves the list incomplete, so the match is skipped', () => {
    const goals = withoutGonePlayers([
      { matchId: 1, playerId: 331, assistPlayerId: 11, isOwnGoal: false },
    ], known);
    expect(goalListPlan([{ id: 1, goalsFor: 1 }], [], goals)).toEqual([]);
  });
});

describe('parseKeptMatches', () => {
  it('reads a JSON array of match ids', () => {
    expect([...parseKeptMatches('[986, 942]')]).toEqual([986, 942]);
  });
  it('treats missing or unreadable values as none', () => {
    expect(parseKeptMatches(null).size).toBe(0);
    expect(parseKeptMatches('nope').size).toBe(0);
    expect(parseKeptMatches('{"a":1}').size).toBe(0);
  });
});

describe('incomingGoalsFitScore', () => {
  it('refuses a scorer for a match we did not score in (own goal sent as a goal)', () => {
    expect(incomingGoalsFitScore(0, [{ is_penalty_missed: false }])).toBe(false);
  });
  it('takes a list that matches or falls short of the score', () => {
    expect(incomingGoalsFitScore(2, [{}, {}])).toBe(true);
    expect(incomingGoalsFitScore(3, [{}])).toBe(true);
    expect(incomingGoalsFitScore(0, [])).toBe(true);
  });
  it('leaves missed penalties out of the count', () => {
    expect(incomingGoalsFitScore(1, [{}, { is_penalty_missed: true }])).toBe(true);
  });
  it('refuses when the score is unknown', () => {
    expect(incomingGoalsFitScore(null, [{}])).toBe(false);
    expect(incomingGoalsFitScore(undefined, [{}])).toBe(false);
  });
});
