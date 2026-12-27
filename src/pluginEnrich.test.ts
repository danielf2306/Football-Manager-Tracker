import { describe, it, expect } from 'vitest';
import { findExistingMatch, placeSaveMatch, saveCopyPlan, sameClubLoosely, shortOpponentName, reportTwinPlan, normPlayerName, pairPlayers, firstNamesAgree, pairSameNameLeftovers, fillPlan, describeEnrichment, type ExistingMatchRow } from './pluginEnrich';

const row = (o: Partial<ExistingMatchRow>): ExistingMatchRow => ({
  id: 1, fm_match_id: null, match_date: '2027-02-13', goals_for: 8, goals_against: 0, oppKey: 'Maccabi Petach Tikva', ...o,
});
const cand = { fmMatchId: '3878621162496', date: '2027-02-13', goalsFor: 8, goalsAgainst: 0, oppKey: 'Maccabi Petach Tikva' };

describe('findExistingMatch', () => {
  it('prefers the FM match id', () => {
    expect(findExistingMatch(cand, [row({ id: 1 }), row({ id: 2, fm_match_id: '3878621162496', match_date: null })])).toEqual({ id: 2, by: 'fm_match_id' });
  });
  it('falls back to date + score + opponent', () => {
    expect(findExistingMatch(cand, [row({ id: 5 })])).toEqual({ id: 5, by: 'date_score_opponent' });
  });
  it('matches an undated OCR match only when it is the only candidate', () => {
    expect(findExistingMatch(cand, [row({ id: 7, match_date: null })])).toEqual({ id: 7, by: 'score_opponent_undated' });
    expect(findExistingMatch(cand, [row({ id: 7, match_date: null }), row({ id: 8, match_date: null })])).toBeNull();
  });
  it('never merges into a match already linked to another FM match', () => {
    expect(findExistingMatch(cand, [row({ id: 9, fm_match_id: '111' })])).toBeNull();
  });
  it('a candidate without an FM id (a report screen) finds the recorded match', () => {
    expect(findExistingMatch({ ...cand, fmMatchId: null }, [row({ id: 9, fm_match_id: '111' })])).toEqual({ id: 9, by: 'date_score_opponent' });
  });
  it('a candidate with no date finds the one dated match with its club and score, never guesses between two', () => {
    const undated = { fmMatchId: null, date: null, goalsFor: 4, goalsAgainst: 2, oppKey: 'Ironi Tiberias' };
    expect(findExistingMatch(undated, [row({ id: 3, match_date: '2026-12-12', goals_for: 4, goals_against: 2, oppKey: 'Ironi Tiberias', fm_match_id: '9' })]))
      .toEqual({ id: 3, by: 'score_opponent_undated' });
    expect(findExistingMatch(undated, [
      row({ id: 3, match_date: '2026-12-12', goals_for: 4, goals_against: 2, oppKey: 'Ironi Tiberias' }),
      row({ id: 4, match_date: '2027-03-01', goals_for: 4, goals_against: 2, oppKey: 'Ironi Tiberias' }),
    ])).toBeNull();
  });
  it('needs score and opponent to agree', () => {
    expect(findExistingMatch(cand, [row({ goals_for: 7 })])).toBeNull();
    expect(findExistingMatch(cand, [row({ oppKey: 'Hapoel Tel Aviv' })])).toBeNull();
  });
});

describe('one club under two names (whistle "Sport Club Ikhud Qalansawe", report "Ikhud Qalansawe")', () => {
  const recorded = row({ id: 4, fm_match_id: '999', match_date: '2027-01-20', goals_for: 2, goals_against: 0, oppKey: 'Sport Club Ikhud Qalansawe' });
  const report = { fmMatchId: null, date: '2027-01-20', goalsFor: 2, goalsAgainst: 0, oppKey: 'Ikhud Qalansawe' };
  it('one name inside the other is the same club', () => {
    expect(sameClubLoosely('Sport Club Ikhud Qalansawe', 'Ikhud Qalansawe')).toBe(true);
    expect(sameClubLoosely('Hapoel Tel Aviv', 'Maccabi Tel Aviv')).toBe(false);
    expect(sameClubLoosely('Haifa', 'Maccabi Haifa')).toBe(false);
  });
  it('the report finds the recorded match on the same day and score', () => {
    expect(findExistingMatch(report, [recorded])).toEqual({ id: 4, by: 'date_score_opponent' });
    expect(findExistingMatch({ ...report, date: '2027-01-21' }, [recorded])).toBeNull();
    expect(findExistingMatch({ ...report, goalsFor: 3 }, [recorded])).toBeNull();
  });
  it('a copy the report made is paired with the recorded match', () => {
    const t = (o: Partial<Parameters<typeof reportTwinPlan>[0][number]>) => ({
      id: 1, save_id: 1, match_date: '2027-01-20', goals_for: 2, goals_against: 0, opponent: 'Sport Club Ikhud Qalansawe', fm_match_id: '999', ...o,
    });
    expect(reportTwinPlan([t({}), t({ id: 2, opponent: 'Ikhud Qalansawe', fm_match_id: null })])).toEqual([{ keep: 1, drop: 2 }]);
    // Another save, another score, or another club: left alone.
    expect(reportTwinPlan([t({}), t({ id: 2, save_id: 2, opponent: 'Ikhud Qalansawe', fm_match_id: null })])).toEqual([]);
    expect(reportTwinPlan([t({}), t({ id: 2, goals_for: 3, opponent: 'Ikhud Qalansawe', fm_match_id: null })])).toEqual([]);
    expect(reportTwinPlan([t({}), t({ id: 2, opponent: 'Hapoel Haifa', fm_match_id: null })])).toEqual([]);
  });
});

describe('normPlayerName', () => {
  it('drops initials, accents, case and punctuation', () => {
    expect(normPlayerName('O. Glazer')).toBe('glazer');
    expect(normPlayerName('Daðason')).toBe('daðason');
    expect(normPlayerName('Cortés')).toBe('cortes');
    expect(normPlayerName("Ben-Haim")).toBe('ben haim');
  });
});

describe('pairPlayers', () => {
  const rows = [
    { playerId: 10, name: 'Gabai', fmId: 2000526346 },
    { playerId: 11, name: 'Glazer', fmId: null },
    { playerId: 12, name: 'Yonatan Cohen', fmId: null },
    { playerId: 13, name: 'Ido Cohen', fmId: null },
    { playerId: 14, name: 'Summerville', fmId: null },
  ];
  it('pairs by FM id, then name, then a unique surname', () => {
    const m = pairPlayers([
      { name: 'Gabay', fmId: 2000526346 },
      { name: 'Glazer', fmId: 42058059 },
      { name: 'C. Summerville', fmId: 37065567 },
      { name: 'Cohen', fmId: 1 },        // two Cohens → ambiguous, left unpaired
      { name: 'Bruninho', fmId: 19338024 }, // not on the match → added later
    ], rows);
    expect([...m.entries()]).toEqual([[0, 10], [1, 11], [2, 14]]);
  });
  it('never pairs a row that carries a different FM id', () => {
    const m = pairPlayers([{ name: 'Gabai', fmId: 999 }], rows);
    expect(m.size).toBe(0);
  });
});

describe('fillPlan', () => {
  it('fills empties, keeps equal values, reports real differences', () => {
    const plan = fillPlan(
      { possession: 0, xg: 4.52, corners: 13, stadium: null, venue: 'away' },
      { possession: 59, xg: '4.52', corners: 12, stadium: 'HaMoshava', venue: 'AWAY', fouls: 0 },
      ['possession', 'xg', 'corners', 'stadium', 'venue', 'fouls'],
    );
    expect(plan.updates).toEqual({ possession: 59, stadium: 'HaMoshava' });
    expect(plan.conflicts).toEqual([{ field: 'corners', existing: 13, incoming: 12 }]);
  });
});

describe('describeEnrichment', () => {
  it('summarises what changed', () => {
    expect(describeEnrichment({
      matchId: 1, foundBy: 'date_score_opponent', matchFieldsFilled: ['xg', 'possession'], playersUpdated: 15,
      playersAdded: ['Bruninho'], fmIdsLinked: 3, minutesAdded: 16, goalsAdded: 0, conflicts: [{ field: 'corners', existing: 13, incoming: 12 }],
    })).toBe('minutes for 16 · 1 player added · 2 stats filled · 1 difference left as they were');
    expect(describeEnrichment({ matchId: 1, foundBy: 'fm_match_id', matchFieldsFilled: [], playersUpdated: 0, playersAdded: [], fmIdsLinked: 0, minutesAdded: 0, goalsAdded: 0, conflicts: [] }))
      .toBe('Already complete — nothing to add.');
  });
  it('names opposition goals and filled assists', () => {
    expect(describeEnrichment({
      matchId: 1, foundBy: 'date_score_opponent', matchFieldsFilled: [], playersUpdated: 0, playersAdded: ['Bruninho'],
      fmIdsLinked: 0, minutesAdded: 0, goalsAdded: 0, oppositionGoalsAdded: 2, assistsAdded: 1, conflicts: [],
    })).toBe('1 player added · 2 opposition goals · 1 assist filled');
  });
});

describe('pairSameNameLeftovers', () => {
  const rows = [
    { playerId: 7, name: 'Dappa', fmId: 111 },
    { playerId: 8, name: 'Gabay', fmId: 2000526346 },
  ];
  it('pairs the one same-named player the FM ids kept apart', () => {
    const incoming = [{ name: 'Dappa', fmId: 2000440282 }, { name: 'Gabay', fmId: 2000526346 }];
    const pairs = pairPlayers(incoming, rows);
    expect(pairs.has(0)).toBe(false);
    expect([...pairSameNameLeftovers(incoming, rows, pairs)]).toEqual([[0, 7]]);
  });
  it('leaves two same-named incoming players alone', () => {
    const incoming = [{ name: 'Dappa', fmId: 1 }, { name: 'Dappa', fmId: 2 }];
    expect(pairSameNameLeftovers(incoming, rows, pairPlayers(incoming, rows)).size).toBe(0);
  });
});

describe('describeEnrichment — team stats', () => {
  it('names the FM match stats block apart from single fields', () => {
    const base = { matchId: 1, foundBy: 'fm_match_id' as const, playersUpdated: 0, playersAdded: [], fmIdsLinked: 0, minutesAdded: 0, goalsAdded: 0, conflicts: [] };
    expect(describeEnrichment({ ...base, matchFieldsFilled: ['fm_team_stats'] })).toBe('match stats added');
    expect(describeEnrichment({ ...base, matchFieldsFilled: ['offsides', 'fm_team_stats'] })).toBe('match stats added · 1 stat filled');
  });
});

describe('firstNamesAgree — one surname, two men', () => {
  it('another first name is another man', () => {
    expect(firstNamesAgree('Dixon Mohamed', 'Ali Mohamed')).toBe(false);
    expect(firstNamesAgree('D. Mohamed', 'Ali Mohamed')).toBe(false);
  });
  it('an initial, a bare surname or a shared first name agree', () => {
    expect(firstNamesAgree('D. Mohamed', 'Dixon Mohamed')).toBe(true);
    expect(firstNamesAgree('Mohamed', 'Ali Mohamed')).toBe(true);
    expect(firstNamesAgree('Abdoul Karim Coulibaly', 'Karim Coulibaly')).toBe(true);
    expect(firstNamesAgree('Pedro Brazão', 'Brazão')).toBe(true);
  });
  it('pairPlayers no longer gives Dixon\'s move to the save\'s only Mohamed', () => {
    expect(pairPlayers([{ name: 'Dixon Mohamed', fmId: null }], [{ playerId: 1, name: 'Ali Mohamed', fmId: 5 }]).size).toBe(0);
    expect(pairPlayers([{ name: 'Dixon Mohamed', fmId: null }], [{ playerId: 1, name: 'Mohamed', fmId: 5, fullName: 'Ali Mohamed' }]).size).toBe(0);
    expect(pairPlayers([{ name: 'Sagiv Jehezkel', fmId: null }], [{ playerId: 2, name: 'Jehezkel', fmId: 7 }]).get(0)).toBe(2);
  });
});

describe('shortOpponentName — FM27 names a club in full at the whistle', () => {
  const known = ['Hapoel Hadera', 'Hapoel Tel-Aviv', 'Maccabi Netanya'];
  it('takes the short name the save uses', () => {
    expect(shortOpponentName('Hapoel Hadera Givat Olga Shulem Schwarz', known, 'Maccabi Haifa')).toBe('Hapoel Hadera');
  });
  it('leaves a name the save already uses, or one it can\'t place', () => {
    expect(shortOpponentName('Hapoel Hadera', known)).toBe('Hapoel Hadera');
    expect(shortOpponentName('Bnei Sakhnin', known)).toBe('Bnei Sakhnin');
    expect(shortOpponentName('Hapoel Hadera Givat Olga', ['Hapoel Hadera', 'Hapoel Givat Olga'])).toBe('Hapoel Hadera Givat Olga');
  });
});

describe('a match read from the save file (FM Match Data 0.29.0)', () => {
  const c = { fmMatchId: null, date: '2026-11-04', goalsFor: 2, goalsAgainst: 0, oppKey: 'Tseirey Kfar Kana' };
  it('is the match the app has that day, whatever the opponent is called', () => {
    expect(placeSaveMatch(c, [row({ id: 4, match_date: '2026-11-04', goals_for: 2, goals_against: 0, oppKey: 'Tzeirei Kafr Kanna' })])).toEqual({ kind: 'existing', id: 4 });
  });
  it('leaves a day with another score, or two matches, alone', () => {
    expect(placeSaveMatch(c, [row({ id: 4, match_date: '2026-11-04', goals_for: 1, goals_against: 0 })]).kind).toBe('skip');
    expect(placeSaveMatch(c, [row({ id: 4, match_date: '2026-11-04', goals_for: 2, goals_against: 0 }), row({ id: 5, match_date: '2026-11-04' })]).kind).toBe('skip');
    expect(placeSaveMatch({ ...c, fmMatchId: '7' }, [row({ id: 4, match_date: '2026-11-04', goals_for: 2, goals_against: 0, fm_match_id: '8' })]).kind).toBe('skip');
  });
  it('is new only on a day the save has no match, and never undated', () => {
    expect(placeSaveMatch(c, [row({ id: 4, match_date: '2026-11-07' })])).toEqual({ kind: 'new' });
    expect(placeSaveMatch({ ...c, date: null }, []).kind).toBe('skip');
  });
});

describe('saveCopyPlan', () => {
  const r = (o: Partial<Parameters<typeof saveCopyPlan>[0][number]>) => ({
    id: 1, save_id: 9, match_date: '2026-10-14', goals_for: 3, goals_against: 2, opponent: 'Hapoel Muawiyah',
    fm_match_id: '147850219822848', created_at: '2026-11-23T05:10:00Z', rated: 14, ...o,
  });
  it('folds an unrated copy made since the save reading shipped into the one match of that day', () => {
    const copy = r({ id: 50, fm_match_id: null, opponent: 'Muawiyah', created_at: '2026-12-03T18:00:00Z', rated: 0 });
    expect(saveCopyPlan([r({}), copy], '2026-12-02')).toEqual([{ keep: 1, drop: 50 }]);
  });
  it('leaves older rows, rated rows, other scores, other saves and crowded days', () => {
    const copy = { fm_match_id: null, created_at: '2026-12-03T18:00:00Z', rated: 0 };
    expect(saveCopyPlan([r({}), r({ id: 50, ...copy, created_at: '2026-11-30 10:00:00' })], '2026-12-02')).toEqual([]);
    expect(saveCopyPlan([r({}), r({ id: 50, ...copy, rated: 11 })], '2026-12-02')).toEqual([]);
    expect(saveCopyPlan([r({}), r({ id: 50, ...copy, goals_for: 4 })], '2026-12-02')).toEqual([]);
    expect(saveCopyPlan([r({}), r({ id: 50, ...copy, save_id: 1 })], '2026-12-02')).toEqual([]);
    expect(saveCopyPlan([r({}), r({ id: 2 }), r({ id: 50, ...copy })], '2026-12-02')).toEqual([]);
    expect(saveCopyPlan([r({ id: 50, ...copy })], '2026-12-02')).toEqual([]);
  });
});

describe('a one-word short name on the same day and score ("Riga" / "Riga FC")', () => {
  const recorded = row({ id: 1150, fm_match_id: '3835671531520', match_date: '2027-07-27', goals_for: 0, goals_against: 0, oppKey: 'Riga FC' });
  const report = { fmMatchId: null, date: '2027-07-27', goalsFor: 0, goalsAgainst: 0, oppKey: 'Riga' };
  it('is the same club only on the same day and score', () => {
    expect(sameClubLoosely('Riga', 'Riga FC')).toBe(false);
    expect(sameClubLoosely('Riga', 'Riga FC', { sameDayAndScore: true })).toBe(true);
    expect(sameClubLoosely('Riga', 'Rigas Futbola Skola', { sameDayAndScore: true })).toBe(false);
    expect(sameClubLoosely('Hapoel Tel Aviv', 'Maccabi Tel Aviv', { sameDayAndScore: true })).toBe(false);
  });
  it('the report finds the recorded match instead of adding a second one', () => {
    expect(findExistingMatch(report, [recorded])).toEqual({ id: 1150, by: 'date_score_opponent' });
    expect(findExistingMatch({ ...report, date: '2027-07-28' }, [recorded])).toBeNull();
    expect(findExistingMatch({ ...report, goalsFor: 1 }, [recorded])).toBeNull();
  });
  it('a copy the report already made is folded into the recorded match', () => {
    const t = (o: Partial<Parameters<typeof reportTwinPlan>[0][number]>) => ({
      id: 1150, save_id: 9, match_date: '2027-07-27', goals_for: 0, goals_against: 0, opponent: 'Riga FC', fm_match_id: '3835671531520', ...o,
    });
    expect(reportTwinPlan([t({}), t({ id: 1151, opponent: 'Riga', fm_match_id: null })])).toEqual([{ keep: 1150, drop: 1151 }]);
    expect(reportTwinPlan([t({}), t({ id: 1151, opponent: 'Riga', fm_match_id: null, goals_for: 1 })])).toEqual([]);
  });
});
