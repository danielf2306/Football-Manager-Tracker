import { describe, it, expect } from 'vitest';
import { goalCheckSeason, namesCouldMatch, type GcMatch } from './goalCheck';

const M = (id: number, gf: number, ga = 0): GcMatch => ({ id, date: `2026-09-${10 + id}`, opponent: 'Beitar', competition: "Ligat Ha'Al", venue: 'home', goalsFor: gf, goalsAgainst: ga });

describe('goalCheckSeason', () => {
  it('finds a scorer his row counted short, where the goal list adds up', () => {
    const r = goalCheckSeason(
      [M(1, 2), M(2, 1)],
      [
        { matchId: 1, playerId: 10, name: 'Toklomati', goals: 1, assists: 0 },
        { matchId: 1, playerId: 11, name: 'Brazão', goals: 0, assists: 1 },
        { matchId: 2, playerId: 10, name: 'Toklomati', goals: 1, assists: 0 },
      ],
      [
        { matchId: 1, playerId: 10, assistPlayerId: 11, isOwnGoal: false },
        { matchId: 1, playerId: 10, assistPlayerId: 11, isOwnGoal: false },
        { matchId: 2, playerId: 10, assistPlayerId: null, isOwnGoal: false },
      ],
    );
    expect(r.matches.map((m) => m.id)).toEqual([1]);
    expect(r.matches[0].issues).toEqual(['rows-short']);
    expect(r.matches[0].players).toEqual([
      { playerId: 11, name: 'Brazão', rowGoals: 0, listGoals: 0, rowAssists: 1, listAssists: 2 },
      { playerId: 10, name: 'Toklomati', rowGoals: 1, listGoals: 2, rowAssists: 0, listAssists: 0 },
    ]);
    const tok = r.players.find((p) => p.playerId === 10)!;
    expect([tok.rowGoals, tok.likelyGoals, tok.matches]).toEqual([2, 3, 1]);
  });

  it('keeps the row where the goal list is missing or short, and says so', () => {
    const r = goalCheckSeason(
      [M(1, 2), M(2, 3)],
      [
        { matchId: 1, playerId: 10, name: 'Toklomati', goals: 2, assists: 0 },
        { matchId: 2, playerId: 10, name: 'Toklomati', goals: 3, assists: 0 },
      ],
      [{ matchId: 2, playerId: 10, assistPlayerId: null, isOwnGoal: false }],
    );
    expect(r.matches.map((m) => m.issues)).toEqual([['no-goal-list'], ['list-short']]);
    expect(r.players[0].likelyGoals).toBe(5);
  });

  it('counts their own goals towards the score', () => {
    const r = goalCheckSeason([M(1, 2)], [{ matchId: 1, playerId: 10, name: 'Duda', goals: 1, assists: 0 }],
      [{ matchId: 1, playerId: 10, assistPlayerId: null, isOwnGoal: false }, { matchId: 1, playerId: null, assistPlayerId: null, isOwnGoal: true }]);
    expect(r.matches).toEqual([]);
  });

  it('lists two rows that may be one man, never two who played together', () => {
    const r = goalCheckSeason(
      [M(1, 1), M(2, 1), M(3, 0)],
      [
        { matchId: 1, playerId: 10, name: 'Idan Toklomati', goals: 1, assists: 0 },
        { matchId: 2, playerId: 12, name: 'Toklomati', goals: 1, assists: 0 },
        { matchId: 3, playerId: 13, name: 'Ali Mohamed', goals: 0, assists: 0 },
        { matchId: 3, playerId: 14, name: 'Dixon Mohamed', goals: 0, assists: 0 },
      ],
      [{ matchId: 1, playerId: 10, assistPlayerId: null, isOwnGoal: false }, { matchId: 2, playerId: 12, assistPlayerId: null, isOwnGoal: false }],
      [{ id: 10, name: 'Idan Toklomati', fmId: 5 }, { id: 12, name: 'Toklomati' }],
    );
    expect(r.maybeSame.map((x) => [x.a.name, x.b.name, x.why])).toEqual([['Idan Toklomati', 'Toklomati', 'similar name']]);
  });
});

describe('namesCouldMatch', () => {
  it('takes an initial or a bare surname, never two first names', () => {
    expect(namesCouldMatch('O. Glazer', 'Omri Glazer')).toBe(true);
    expect(namesCouldMatch('Glazer', 'Omri Glazer')).toBe(true);
    expect(namesCouldMatch('Pedro Brazão', 'Pedro Brazao')).toBe(true);
    expect(namesCouldMatch('Ali Mohamed', 'Dixon Mohamed')).toBe(false);
    expect(namesCouldMatch('Levi', 'Levi')).toBe(false);
  });
});
