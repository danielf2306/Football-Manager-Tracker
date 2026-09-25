import { describe, expect, it } from 'vitest';
import { buildSeasonReview, type RvGoal, type RvInput, type RvMatch } from './seasonReview';

let nextId = 1;
function m(opponent: string, gf: number, ga: number, extra: Partial<RvMatch> = {}): RvMatch {
  return {
    id: nextId++, opponent, competition: 'League', goals_for: gf, goals_against: ga,
    match_date: null, venue: 'home', xg: null, possession: null, ...extra,
  };
}
function g(match: RvMatch, name: string, minute: number, extra: Partial<RvGoal> = {}): RvGoal {
  return { match_id: match.id, player_id: 1, player_name: name, minute, is_penalty: 0, is_own_goal: 0, assist_name: null, ...extra };
}
function input(p: Partial<RvInput>): RvInput {
  return {
    matches: [], goals: [], oppGoals: [], apps: [], prevApps: [], table: null,
    teamName: 'Us FC', leagueName: 'League', ...p,
  };
}

describe('upsets', () => {
  const table = [
    { team_name: 'Top FC', position: 1 },
    { team_name: 'Us FC', position: 6 },
    { team_name: 'Bottom FC', position: 16 },
    { team_name: 'Mid FC', position: 8 },
  ];
  it('lists wins over sides that finished above us, biggest gap first', () => {
    const a = m('Top FC', 2, 1);
    const b = m('Mid FC', 3, 0);
    const r = buildSeasonReview(input({ matches: [a, b], table }));
    expect(r.upsets.scalps.map((c) => c.opponent)).toEqual(['Top FC']);
    expect(r.table?.ourPosition).toBe(6);
  });
  it('flags losses to sides 5+ places below', () => {
    const r = buildSeasonReview(input({ matches: [m('Bottom FC', 0, 1), m('Mid FC', 0, 1)], table }));
    expect(r.upsets.shocks.map((c) => c.opponent)).toEqual(['Bottom FC']);
  });
  it('champions fall back to wins over the top sides', () => {
    const t = [{ team_name: 'Us FC', position: 1 }, { team_name: 'Rival FC', position: 2 }];
    const r = buildSeasonReview(input({ matches: [m('Rival FC', 1, 0)], table: t }));
    expect(r.upsets.scalpMode).toBe('top');
    expect(r.upsets.scalps).toHaveLength(1);
  });
});

describe('run of play', () => {
  it('smash and grab: won with goals well above xG, or low possession', () => {
    const r = buildSeasonReview(input({
      matches: [m('A', 3, 0, { xg: 1.1 }), m('B', 1, 0, { possession: 35 }), m('C', 2, 0, { xg: 1.9, possession: 55 })],
    }));
    expect(r.runOfPlay.smashAndGrab.map((c) => c.opponent).sort()).toEqual(['A', 'B']);
  });
  it('robbed: failed to win despite xG well above goals', () => {
    const r = buildSeasonReview(input({ matches: [m('A', 0, 1, { xg: 2.4 }), m('B', 1, 1, { xg: 1.2 })] }));
    expect(r.runOfPlay.robbed.map((c) => c.opponent)).toEqual(['A']);
  });
});

describe('drama', () => {
  it('late winner = the game-winning goal came from the 80th minute', () => {
    const a = m('A', 2, 1);
    const b = m('B', 2, 1);
    const r = buildSeasonReview(input({
      matches: [a, b],
      goals: [g(a, 'Cohen', 10), g(a, 'Levi', 88), g(b, 'Cohen', 5), g(b, 'Levi', 20)],
    }));
    expect(r.drama.lateWinners.map((c) => c.opponent)).toEqual(['A']);
    expect(r.drama.lateWinners[0].note).toContain('Levi');
  });
  it('comeback needs both sides timed', () => {
    const a = m('A', 2, 1);
    const r = buildSeasonReview(input({
      matches: [a],
      goals: [g(a, 'Cohen', 60), g(a, 'Levi', 70)],
      oppGoals: [{ match_id: a.id, minute: 10 }],
    }));
    expect(r.drama.comebacks).toHaveLength(1);
    expect(r.drama.timelineMatches).toBe(1);
    const noOpp = buildSeasonReview(input({ matches: [a], goals: [g(a, 'Cohen', 60), g(a, 'Levi', 70)] }));
    expect(noOpp.drama.comebacks).toHaveLength(0);
  });
  it('blown lead: led and lost', () => {
    const a = m('A', 1, 2);
    const r = buildSeasonReview(input({
      matches: [a],
      goals: [g(a, 'Cohen', 5)],
      oppGoals: [{ match_id: a.id, minute: 50 }, { match_id: a.id, minute: 60 }],
    }));
    expect(r.drama.blownLeads).toHaveLength(1);
  });
});

describe('streaks, arc, awards', () => {
  it('finds the longest win streak', () => {
    const ms = [m('A', 1, 0), m('B', 2, 0), m('C', 0, 0), m('D', 1, 0), m('E', 1, 0), m('F', 1, 0)];
    const r = buildSeasonReview(input({ matches: ms }));
    expect(r.streaks.wins.length).toBe(3);
    expect(r.streaks.wins.from?.opponent).toBe('D');
    expect(r.streaks.unbeaten.length).toBe(6);
    expect(r.arc.points.at(-1)?.cumPoints).toBe(16);
  });
  it('match winner award counts game-winning goals', () => {
    const a = m('A', 1, 0);
    const b = m('B', 3, 1);
    const r = buildSeasonReview(input({
      matches: [a, b],
      goals: [g(a, 'Cohen', 30), g(b, 'Levi', 10), g(b, 'Cohen', 20), g(b, 'Levi', 30)],
    }));
    const award = r.awards.find((x) => x.key === 'gwg');
    expect(award?.player).toBe('Cohen');
  });
  it('match of the season prefers drama', () => {
    const dull = m('A', 3, 0);
    const wild = m('B', 3, 2);
    const r = buildSeasonReview(input({ matches: [dull, wild], goals: [g(wild, 'X', 10), g(wild, 'X', 20), g(wild, 'X', 85)] }));
    expect(r.matchOfTheSeason?.opponent).toBe('B');
  });
});
