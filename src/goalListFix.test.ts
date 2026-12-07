import { describe, it, expect } from 'vitest';
import { goalListPlan, goalListComplete } from './goalListFix';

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
