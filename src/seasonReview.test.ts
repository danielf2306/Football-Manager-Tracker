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
  it('only champions get the top-4 fallback — 3rd with no win above has no scalps', () => {
    const t = [
      { team_name: 'One FC', position: 1 }, { team_name: 'Two FC', position: 2 },
      { team_name: 'Us FC', position: 3 }, { team_name: 'Four FC', position: 4 },
    ];
    const r = buildSeasonReview(input({ matches: [m('One FC', 0, 1), m('Four FC', 2, 0)], table: t }));
    expect(r.upsets.scalpMode).toBe('above');
    expect(r.upsets.scalps).toEqual([]);
  });
  it('matches the table across spelling variants of a club name', () => {
    const t = [{ team_name: 'FC Ashdod', position: 5 }, { team_name: 'Top FC', position: 1 }];
    const r = buildSeasonReview(input({ teamName: 'F.C. Ashdod', matches: [m('Top FC', 1, 0)], table: t }));
    expect(r.table?.ourPosition).toBe(5);
    expect(r.upsets.scalps.map((c) => c.opponent)).toEqual(['Top FC']);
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

describe('round two', () => {
  it('extremes: biggest win, heaviest defeat, highest-scoring', () => {
    const r = buildSeasonReview(input({ matches: [m('A', 5, 0), m('B', 1, 4), m('C', 4, 3), m('D', 6, 2)] }));
    expect(r.extremes.biggestWin?.opponent).toBe('A'); // +5 beats +4
    expect(r.extremes.heaviestDefeat?.opponent).toBe('B');
    expect(r.extremes.highestScoring?.opponent).toBe('D'); // 8 goals
  });

  it('halves: second half better by 0.3+ ppg = improved', () => {
    const ms = [m('A', 0, 1), m('B', 0, 1), m('C', 1, 1), m('D', 2, 0), m('E', 2, 0), m('F', 2, 0)];
    const r = buildSeasonReview(input({ matches: ms }));
    expect(r.halves?.verdict).toBe('improved');
    expect(r.halves?.first.played).toBe(3);
  });

  it('home / away split and fortress tag', () => {
    const home = Array.from({ length: 5 }, (_, i) => m(`H${i}`, 2, 0, { venue: 'home' }));
    const away = Array.from({ length: 5 }, (_, i) => m(`A${i}`, 0, 1, { venue: 'away' }));
    const r = buildSeasonReview(input({ matches: [...home, ...away] }));
    expect(r.homeAway.home.w).toBe(5);
    expect(r.homeAway.tags).toContain('Fortress');
    expect(r.homeAway.tags).toContain('Travel sickness');
  });

  it('months: best and worst with 3+ matches', () => {
    const ms = [
      m('A', 1, 0, { match_date: '2025-08-01' }), m('B', 1, 0, { match_date: '2025-08-10' }), m('C', 1, 0, { match_date: '2025-08-20' }),
      m('D', 0, 1, { match_date: '2025-09-01' }), m('E', 0, 1, { match_date: '2025-09-10' }), m('F', 0, 1, { match_date: '2025-09-20' }),
      m('G', 0, 1, { match_date: '2025-10-01' }),
    ];
    const r = buildSeasonReview(input({ matches: ms }));
    expect(r.bestMonth).toBe('2025-08');
    expect(r.worstMonth).toBe('2025-09'); // October has only 1 match
  });

  it('milestones crossed this season and breakthrough players', () => {
    const ms = Array.from({ length: 6 }, (_, i) => m(`O${i}`, 1, 0));
    const apps = ms.flatMap((x) => [
      { match_id: x.id, player_id: 1, player_name: 'Vet', goals: 1, assists: 0, rating: 7 },
      { match_id: x.id, player_id: 2, player_name: 'Kid', goals: 0, assists: 1, rating: 7.4 },
    ]);
    const r = buildSeasonReview(input({
      matches: ms, apps,
      prior: [{ player_id: 1, apps: 96, goals: 22, assists: 0 }],
      youthIds: [2],
    }));
    expect(r.milestones.map((x) => `${x.player}:${x.kind}:${x.milestone}`).sort()).toEqual(['Vet:apps:100', 'Vet:goals:25']);
    expect(r.breakthrough.map((x) => x.player)).toEqual(['Kid']);
  });

  it('goal timing buckets', () => {
    const a = m('A', 3, 0);
    const r = buildSeasonReview(input({ matches: [a], goals: [g(a, 'X', 5), g(a, 'X', 45), g(a, 'X', 93)] }));
    expect(r.goalTiming.buckets.map((b) => b.goals)).toEqual([1, 0, 1, 0, 0, 1]);
  });

  it('ranks the season against the save', () => {
    const cur = m('A', 3, 0);
    const r = buildSeasonReview(input({
      matches: [cur], seasonId: 2,
      saveSeasons: [
        { id: 1, name: '24/25', results: [{ gf: 1, ga: 1 }] },
        { id: 2, name: '25/26', results: [{ gf: 3, ga: 0 }] },
      ],
    }));
    expect(r.saveRank?.ranks.find((x) => x.key === 'ppg')?.rank).toBe(1);
  });

  it('super-sub counts only bench-labelled appearances', () => {
    const a = m('A', 2, 0);
    const b = m('B', 1, 0);
    const r = buildSeasonReview(input({
      matches: [a, b],
      apps: [
        { match_id: a.id, player_id: 1, player_name: 'Joker', goals: 2, assists: 0, rating: 7, position: 'S3' },
        { match_id: b.id, player_id: 2, player_name: 'Starter', goals: 1, assists: 0, rating: 7, position: 'ST' },
      ],
    }));
    expect(r.awards.find((x) => x.key === 'supersub')?.player).toBe('Joker');
  });

  it('breakthrough is youth only; newcomers get the signing award only when the save has an earlier season', () => {
    const ms = Array.from({ length: 10 }, (_, i) => m(`N${i}`, 1, 0));
    const apps = ms.flatMap((x) => [
      { match_id: x.id, player_id: 1, player_name: 'Star Signing', goals: 1, assists: 0, rating: 7.5 },
      { match_id: x.id, player_id: 2, player_name: 'Kid', goals: 0, assists: 0, rating: 6.8 },
      { match_id: x.id, player_id: 3, player_name: 'Old Hand', goals: 0, assists: 0, rating: 7.8 },
    ]);
    const prior = [{ player_id: 3, apps: 30, goals: 2, assists: 1 }];
    const later = buildSeasonReview(input({ matches: ms, apps, prior, youthIds: [2], earlierSeasons: 1 }));
    expect(later.breakthrough.map((x) => x.player)).toEqual(['Kid']);
    expect(later.awards.find((a) => a.key === 'signing')?.player).toBe('Star Signing');
    const first = buildSeasonReview(input({ matches: ms, apps, youthIds: [2], earlierSeasons: 0 }));
    expect(first.breakthrough.map((x) => x.player)).toEqual(['Kid']);
    expect(first.awards.find((a) => a.key === 'signing')).toBeUndefined();
  });

  it('arc counts league matches only (season league or any known league); none when too few', () => {
    const lg = Array.from({ length: 6 }, (_, i) => m(`L${i}`, 1, 0, { competition: "Ligat Ha'Al" }));
    const cups = Array.from({ length: 10 }, (_, i) => m(`C${i}`, 2, 0, { competition: 'State Cup' }));
    const r = buildSeasonReview(input({ matches: [...lg, ...cups], leagueName: null, leagueCompetitions: ["Ligat Ha'Al"] }));
    expect(r.arc.scope).toBe('league');
    expect(r.arc.points.at(-1)?.cumPoints).toBe(18);
    const none = buildSeasonReview(input({ matches: cups, leagueName: null, leagueCompetitions: ["Ligat Ha'Al"] }));
    expect(none.arc.scope).toBe('none');
    expect(none.arc.points).toHaveLength(0);
  });
});
