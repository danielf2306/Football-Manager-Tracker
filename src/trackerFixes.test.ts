import { describe, it, expect } from 'vitest';
import { normalizeTrackerFix, findFixMatch, findPlayerByName, trackerFixesSummary, normalizeTrackerSquad, normalizeSaveTable, normalizeSaveCup, normalizeSaveScorers, normalizeSaveSchedule, normalizeSavePlayers, savePlayerFill } from './trackerFixes';

describe('normalizeTrackerFix', () => {
  it('takes a merge of two different names', () => {
    expect(normalizeTrackerFix({ id: 'fix-1', kind: 'merge', keep: 'Saba', merge: 'Sabia' })).toEqual({ id: 'fix-1', kind: 'merge', keep: 'Saba', merge: 'Sabia' });
    expect(normalizeTrackerFix({ id: 'fix-1', kind: 'merge', keep: 'Saba', merge: 'Saba' })).toBeNull();
  });

  it('rejects unknown kinds and fixes with no id', () => {
    expect(normalizeTrackerFix({ id: 'x', kind: 'notsame', a: 'A', b: 'B' })).toBeNull();
    expect(normalizeTrackerFix({ kind: 'merge', keep: 'A', merge: 'B' })).toBeNull();
  });

  it('keeps only the edited fields of a match edit, checked', () => {
    const f = normalizeTrackerFix({
      id: 'fix-2', kind: 'match.edit',
      match: { appId: 12, date: '2026-09-14', opponent: 'Beitar', goalsFor: 2, goalsAgainst: 1 },
      set: { opponent: 'Beitar Jerusalem', venue: 'castle', goalsFor: '3', stadium: '', date: '14/09/2026' },
    });
    expect(f?.set).toEqual({ opponent: 'Beitar Jerusalem', goalsFor: 3, stadium: null });
    expect(f?.match?.appId).toBe(12);
  });

  it('needs a way to find the match', () => {
    expect(normalizeTrackerFix({ id: 'd', kind: 'match.delete', match: { opponent: 'Beitar' } })).toBeNull();
    expect(normalizeTrackerFix({ id: 'd', kind: 'match.delete', match: { date: '2026-09-14', opponent: 'Beitar', goalsFor: 0, goalsAgainst: 0 } })).not.toBeNull();
  });

  it('needs a category and a name or value for the Hall of Fame', () => {
    expect(normalizeTrackerFix({ id: 'h', kind: 'hof.save', club: 'Maccabi Haifa', category: 'Legend' })).toBeNull();
    const f = normalizeTrackerFix({ id: 'h', kind: 'hof.save', club: 'Maccabi Haifa', category: 'Legend', player: 'Omri Glazer', shirt: 1, trackerRef: 'hof-abc' });
    expect(f).toMatchObject({ player: 'Omri Glazer', shirt: 1, trackerRef: 'hof-abc', value: null });
    expect(normalizeTrackerFix({ id: 'h2', kind: 'hof.delete' })).toBeNull();
  });

  it('takes a player\'s details, dropping a bad date', () => {
    expect(normalizeTrackerFix({ id: 'p', kind: 'player.save', name: 'Glazer', fmId: 123, birthDate: 'soon', position: 'GK', shirt: 1 }))
      .toMatchObject({ name: 'Glazer', fmId: 123, birthDate: null, position: 'GK', shirt: 1 });
  });
});

describe('findFixMatch', () => {
  const rows = [
    { id: 1, fm_match_id: '555', match_date: '2026-09-14', opponent: 'Beitar Jerusalem', goals_for: 2, goals_against: 1 },
    { id: 2, fm_match_id: null, match_date: '2026-09-21', opponent: 'Sport Club Ikhud Qalansawe', goals_for: 3, goals_against: 0 },
    { id: 3, fm_match_id: null, match_date: '2026-09-28', opponent: 'Hapoel Haifa', goals_for: 1, goals_against: 1 },
  ];

  it('finds by app id, then FM id', () => {
    expect(findFixMatch(rows, { appId: 3 })?.id).toBe(3);
    expect(findFixMatch(rows, { appId: 99, fmMatchId: '555' })?.id).toBe(1);
  });

  it('finds by day, score and club — the club loosely', () => {
    expect(findFixMatch(rows, { date: '2026-09-21', opponent: 'Ikhud Qalansawe', goalsFor: 3, goalsAgainst: 0 })?.id).toBe(2);
    expect(findFixMatch(rows, { date: '2026-09-21', opponent: 'Ikhud Qalansawe', goalsFor: 2, goalsAgainst: 0 })).toBeNull();
  });

  it('never guesses between two', () => {
    const twice = [...rows, { id: 4, match_date: '2026-09-28', opponent: 'Hapoel Haifa', goals_for: 1, goals_against: 1 }];
    expect(findFixMatch(twice, { date: '2026-09-28', opponent: 'Hapoel Haifa', goalsFor: 1, goalsAgainst: 1 })).toBeNull();
  });
});

describe('findPlayerByName', () => {
  it('takes the exact name, else the one that differs only by accents', () => {
    const rows = [{ id: 1, name: 'Pedro Brazão' }, { id: 2, name: 'Levi' }, { id: 3, name: 'levi' }];
    expect(findPlayerByName(rows, 'Pedro Brazao')?.id).toBe(1);
    expect(findPlayerByName(rows, 'levi')?.id).toBe(3);
    expect(findPlayerByName(rows, 'LEVI')).toBeNull();
  });
});

describe('trackerFixesSummary', () => {
  it('counts what was done and what was already settled', () => {
    expect(trackerFixesSummary([
      { id: 'a', kind: 'merge', status: 'done', note: '' },
      { id: 'b', kind: 'match.delete', status: 'done', note: '' },
      { id: 'c', kind: 'match.delete', status: 'done', note: '' },
      { id: 'd', kind: 'match.edit', status: 'gone', note: '' },
    ])).toBe('1 player merge · 2 matches deleted · 1 already settled');
    expect(trackerFixesSummary([])).toBe('Nothing to change');
  });
});

describe('normalizeTrackerSquad', () => {
  it('keeps rows with an FM id and a name, once each, as a squad screen read', () => {
    const sq = normalizeTrackerSquad({ team: 'Maccabi Haifa', players: [
      { fmId: 7, name: 'Omri Glazer', fullName: 'Omri Glazer', shirt: 1, positions: ['GK'], fmPositions: 'GK' },
      { fmId: 7, name: 'Glazer again' },
      { fmId: 0, name: 'No id' },
      { fmId: 9, name: 'Saba', shirt: 120 },
    ] });
    expect(sq).toEqual({ kind: 'squad', team: 'Maccabi Haifa', players: [
      { fmId: 7, name: 'Omri Glazer', fullName: 'Omri Glazer', shirtNumber: 1, positions: ['GK'], fmPositions: 'GK' },
      { fmId: 9, name: 'Saba', fullName: null, shirtNumber: null, positions: [], fmPositions: null },
    ] });
    expect(normalizeTrackerSquad({ players: [{ name: 'x' }] })).toBeNull();
  });
});

describe('normalizeSaveTable', () => {
  const row = (position: number, team: string, points: number) => ({ position, team, played: 10, won: 3, drawn: 1, lost: 6, goalsFor: 12, goalsAgainst: 9, points });
  it('takes a table worked out from the save, dropping unnamed clubs', () => {
    const got = normalizeSaveTable({ competition: "Ligat Ha'Al", date: '2027-12-28', rows: [row(1, 'Maccabi Haifa', 25), row(2, 'Hapoel Beer Sheva', 22), row(3, 'Beitar Jerusalem', 20), row(4, 'club #35317', 18), row(5, 'Maccabi Netanya', 12)] })!;
    expect(got.date).toBe('2027-12-28');
    expect(got.table.competition).toBe("Ligat Ha'Al");
    expect(got.table.rows.map((r) => r.team)).toEqual(['Maccabi Haifa', 'Hapoel Beer Sheva', 'Beitar Jerusalem', 'Maccabi Netanya']);
    expect(got.table.rows[0].goalDifference).toBe(3);
  });
  it('refuses a table with too few rows', () => {
    expect(normalizeSaveTable({ rows: [row(1, 'A', 3)] })).toBeNull();
    expect(normalizeSaveTable(null)).toBeNull();
  });
});

describe('normalizeSaveSchedule', () => {
  it('takes the next matches from the save, keeping a stored kick-off and competition', () => {
    const got = normalizeSaveSchedule({
      gameDate: '2027-09-13',
      fixtures: [
        { date: '2027-09-21', opponent: 'Hapoel Beer Sheva', venue: 'away' },
        { date: '2027-09-17', opponent: 'Beitar Jerusalem', venue: 'home', competition: "Ligat Ha'Al" },
        { date: '2027-09-25', opponent: 'club #35317', venue: 'home' },
        { date: '2027-09-01', opponent: 'Old', venue: 'home' },
      ],
    }, [{ match_date: '2027-09-21', opponent: "Hapoel Be'er-Sheva", competition: "Ligat Ha'Al", kickoff: '19:30' }])!;
    expect(got.fixtures.map((f) => f.opponent)).toEqual(['Beitar Jerusalem', 'Hapoel Beer Sheva']);
    expect(got.fixtures[1]).toMatchObject({ venue: 'away', competition: "Ligat Ha'Al", kickoff: '19:30', played: false });
    expect(got.fixtures[0].kickoff).toBeNull();
  });
  it('refuses nothing to take', () => {
    expect(normalizeSaveSchedule({ fixtures: [] })).toBeNull();
    expect(normalizeSaveSchedule(null)).toBeNull();
  });
});

describe('players from the save', () => {
  it('keeps rows with an FM id and something to give', () => {
    const got = normalizeSavePlayers([
      { fmId: 42058059, birthDate: '1996-03-11', fullName: null, nation: 'Israel' },
      { fmId: 42058059, birthDate: '1996-03-12' },
      { fmId: 29164969, birthDate: 'soon', fullName: 'Jordan Bhekithemba Zemura' },
      { fmId: 0, birthDate: '2000-01-01' },
      { fmId: 5, birthDate: null },
    ]);
    expect(got).toEqual([
      { fmId: 42058059, birthDate: '1996-03-11', fullName: null, nation: 'Israel' },
      { fmId: 29164969, birthDate: null, fullName: 'Jordan Bhekithemba Zemura', nation: null },
    ]);
    expect(normalizeSavePlayers(null)).toEqual([]);
  });
  it('fills only what the row lacks', () => {
    const got = { fmId: 1, birthDate: '1996-03-11', fullName: 'Omri Glazer', nation: 'Israel' };
    expect(savePlayerFill({ birth_date: null, full_name: 'Omri Glazer', nation: '' }, got)).toEqual({ birth_date: '1996-03-11', nation: 'Israel' });
    expect(savePlayerFill({ birth_date: '1996-03-12', full_name: 'X', nation: 'Israel' }, got)).toBeNull();
  });
  it('marks a retirement the save names (0.43.0), never the other way', () => {
    const rows = normalizeSavePlayers([{ fmId: 42017841, retiredSince: '2027-05-29' }, { fmId: 7, retiredSince: 'x' }]);
    expect(rows).toEqual([{ fmId: 42017841, birthDate: null, fullName: null, nation: null, retiredSince: '2027-05-29' }]);
    const blank = { birth_date: '1992-12-03', full_name: 'Elazar Dasa', nation: 'Israel' };
    expect(savePlayerFill({ ...blank, retired: 0 }, rows[0])).toEqual({ retired: 1 });
    expect(savePlayerFill({ ...blank, retired: 1 }, rows[0])).toBeNull();
    expect(savePlayerFill({ ...blank, retired: 1 }, { fmId: 1, birthDate: null, fullName: null, nation: null })).toBeNull();
  });
});

describe('normalizeSaveCup (FM Match Data 0.38.0)', () => {
  it('takes a knockout round and a cup group, never one with an unnamed club', () => {
    const round = normalizeSaveCup({ date: '2027-05-19', round: { competition: 'Gvia HaMedina', stage: null, ties: [
      { home: 'Maccabi Haifa', away: "Hapoel Be'er Sheva", homeScore: 3, awayScore: 2, aggregateHome: null, aggregateAway: null, decidedOnPenalties: false, winner: 'home' },
    ] } });
    expect(round?.date).toBe('2027-05-19');
    expect(round?.round?.ties[0]).toMatchObject({ homeScore: 3, awayScore: 2, winner: 'home', aggregateHome: null });
    const group = normalizeSaveCup({ date: '2026-08-09', group: { competition: 'Toto Cup', group: 'Group C', rows: [
      { position: 1, team: 'Maccabi Haifa', played: 3, won: 3, drawn: 0, lost: 0, goalsFor: 11, goalsAgainst: 1, points: 9 },
      { position: 2, team: 'Bnei Sakhnin', played: 3, won: 1, drawn: 1, lost: 1, goalsFor: 4, goalsAgainst: 5, points: 4 },
      { position: 3, team: 'Ironi Tiberias', played: 3, won: 1, drawn: 0, lost: 2, goalsFor: 1, goalsAgainst: 7, points: 3 },
      { position: 4, team: 'Hapoel Haifa', played: 3, won: 0, drawn: 1, lost: 2, goalsFor: 1, goalsAgainst: 4, points: 1 },
    ] } });
    expect(group?.group).toMatchObject({ group: 'Group C', competition: 'Toto Cup' });
    expect(group?.group?.rows).toHaveLength(4);
    expect(normalizeSaveCup({ round: { ties: [{ home: 'club #35317', away: 'Maccabi Haifa' }] } })).toBeNull();
    expect(normalizeSaveCup({ group: { group: 'A', rows: [{ position: 1, team: 'club #9', played: 1, goalsFor: 0, goalsAgainst: 0, points: 0 }] } })).toBeNull();
    expect(normalizeSaveCup(null)).toBeNull();
  });
});

describe('normalizeSaveScorers (FM Match Data 0.38.0)', () => {
  it('keeps named scorers, top first, and drops clubs not named yet', () => {
    const got = normalizeSaveScorers({ competition: "Ligat ha'Al", date: '2027-04-10', games: 180, rows: [
      { name: 'Dor Turgeman', fmId: 7, club: 'Maccabi Tel Aviv', goals: 14, penalties: 2, assists: 3 },
      { name: 'Ali Mohamed', fmId: 8, club: 'Maccabi Haifa', goals: 19, penalties: 0, assists: 5 },
      { name: 'X', fmId: 9, club: 'club #35317', goals: 30 },
    ] });
    expect(got?.rows.map((r) => r.name)).toEqual(['Ali Mohamed', 'Dor Turgeman']);
    expect(got?.games).toBe(180);
    expect(normalizeSaveScorers({ rows: [] })).toBeNull();
  });
});
