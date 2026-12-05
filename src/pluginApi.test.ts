import { describe, it, expect } from 'vitest';
import {
  pluginTokenFromHeaders,
  mergeSameNamePlayers,
  isValidPluginToken,
  normalizePluginMatch,
  pickActiveSeason,
  resolvePluginSave,
  applyNameAliases,
  pluginMatchExtras,
  applyFmIdentity,
  resolvedPlayerName, learnCompetitionNames, nameCompetitionsFromIds, foreignMatchCheck, applySaveNames } from './pluginApi';

describe('pluginTokenFromHeaders', () => {
  it('reads a bearer token', () => {
    expect(pluginTokenFromHeaders({ authorization: 'Bearer abc123' })).toBe('abc123');
    expect(pluginTokenFromHeaders({ authorization: 'bearer  abc123 ' })).toBe('abc123');
  });
  it('falls back to X-Plugin-Token', () => {
    expect(pluginTokenFromHeaders({ 'x-plugin-token': 'xyz' })).toBe('xyz');
  });
  it('returns null when absent or not bearer', () => {
    expect(pluginTokenFromHeaders({})).toBeNull();
    expect(pluginTokenFromHeaders({ authorization: 'Basic Zm9vOmJhcg==' })).toBeNull();
  });
});

describe('isValidPluginToken', () => {
  it('accepts only the exact token', () => {
    expect(isValidPluginToken('secret-token', 'secret-token')).toBe(true);
    expect(isValidPluginToken('secret-tokem', 'secret-token')).toBe(false);
  });
  it('rejects when either side is missing, without throwing on length mismatch', () => {
    expect(isValidPluginToken(null, 'x')).toBe(false);
    expect(isValidPluginToken('x', undefined)).toBe(false);
    expect(isValidPluginToken('short', 'a-much-longer-token-עברית')).toBe(false);
  });
});

/** Normalizes and unwraps, failing the test on a rejection. */
function matchOf(raw: unknown): Record<string, unknown> {
  const r = normalizePluginMatch(raw);
  if ('error' in r) throw new Error(r.error);
  return r.match;
}

describe('normalizePluginMatch', () => {
  const base = { opponent: 'Hapoel Be\'er Sheva', competition: "Ligat Ha'Al", goals_for: 2, goals_against: 1 };

  it('requires opponent, competition and both scores', () => {
    expect(normalizePluginMatch({ ...base, opponent: '' }).ok).toBe(false);
    expect(normalizePluginMatch({ ...base, competition: undefined }).ok).toBe(false);
    expect(normalizePluginMatch({ ...base, goals_against: undefined }).ok).toBe(false);
    expect(normalizePluginMatch(null).ok).toBe(false);
  });

  it('drops unknown keys and coerces numbers', () => {
    const m = matchOf({ ...base, possession: '55.5', corners: 6.4, id: 99, season_id: 3, evil: 'x' });
    expect(m.possession).toBe(55.5);
    expect(m.corners).toBe(6);
    expect(m).not.toHaveProperty('id');
    expect(m).not.toHaveProperty('season_id');
    expect(m).not.toHaveProperty('evil');
  });

  it('trims ISO timestamps to a date and defaults venue to home', () => {
    const m = matchOf({ ...base, match_date: '2026-08-14T19:30:00Z', venue: 'sideways' });
    expect(m.match_date).toBe('2026-08-14');
    expect(m.venue).toBe('home');
  });

  it('cleans players and caps cards at 1', () => {
    const m = matchOf({
      ...base,
      players: [
        { name: ' Abada ', goals: 2, assists: '1', rating: 8.4, yellow_cards: 3, position: 'AM(R)' },
        { name: '' },
        'junk',
      ],
    });
    expect(m.players).toEqual([
      { name: 'Abada', goals: 2, assists: 1, yellow_cards: 1, red_cards: 0, rating: 8.4, played: true, position: 'AM(R)' },
    ]);
    expect(m.has_advanced_stats).toBe(true);
  });

  it('marks a match with no rated players as basic', () => {
    const m = matchOf({ ...base, players: [{ name: 'Abada', goals: 1 }] });
    expect(m.has_advanced_stats).toBe(false);
  });

  it('keeps goal events with flags as booleans', () => {
    const m = matchOf({
      ...base,
      goal_events: [{ player_name: 'Abada', assist_player_name: 'El Khannouss', minute: 22, is_penalty: 'yes' }],
      opposition_goal_events: [{ scorer_name: 'Opp', minute: 80, is_penalty: true }],
    });
    expect(m.goal_events).toEqual([
      { player_name: 'Abada', assist_player_name: 'El Khannouss', minute: 22, is_own_goal: false, is_penalty: false, is_penalty_missed: false },
    ]);
    expect(m.opposition_goal_events).toEqual([{ scorer_name: 'Opp', minute: 80, is_penalty: true }]);
  });
});

describe('pickActiveSeason', () => {
  it('prefers the newest unended season', () => {
    expect(pickActiveSeason([{ id: 3, is_ended: 1 }, { id: 2, is_ended: 0 }, { id: 1, is_ended: 0 }])?.id).toBe(2);
  });
  it('falls back to the newest season when all are ended', () => {
    expect(pickActiveSeason([{ id: 3, is_ended: 1 }, { id: 2, is_ended: 1 }])?.id).toBe(3);
  });
  it('returns null with no seasons', () => {
    expect(pickActiveSeason([])).toBeNull();
  });
});

describe('resolvePluginSave', () => {
  const saves = [
    { id: 1, name: 'Maccabi Haifa', is_archived: 0 },
    { id: 2, name: 'Old Save', is_archived: 1 },
  ];
  it('uses the only live save when none is configured', () => {
    expect(resolvePluginSave(saves, undefined)?.id).toBe(1);
    expect(resolvePluginSave([...saves, { id: 3, name: 'Leeds', is_archived: 0 }], '')).toBeNull();
  });
  it('matches by id or case-insensitive name', () => {
    expect(resolvePluginSave(saves, 2)?.id).toBe(2);
    expect(resolvePluginSave(saves, '2')?.id).toBe(2);
    expect(resolvePluginSave(saves, ' maccabi haifa ')?.id).toBe(1);
    expect(resolvePluginSave(saves, 'nope')).toBeNull();
  });
  it('with no save set, picks the one live save of the FM the plugin runs in', () => {
    const two = [
      { id: 1, name: 'Maccabi Haifa', is_archived: 0, game_version: null },
      { id: 3, name: 'Leeds', is_archived: 0, game_version: 'FM27' },
    ];
    expect(resolvePluginSave(two, '', 'FM27')?.id).toBe(3);
    expect(resolvePluginSave(two, undefined, 'FM26')?.id).toBe(1);
    expect(resolvePluginSave(two, '', null)).toBeNull();
    expect(resolvePluginSave([...two, { id: 4, name: 'Celtic', is_archived: 0, game_version: 'FM27' }], '', 'FM27')).toBeNull();
    // A configured save always wins over the game.
    expect(resolvePluginSave(two, 'Maccabi Haifa', 'FM27')?.id).toBe(1);
  });
});

describe('pluginMatchExtras', () => {
  it('reads the FM match id and per-player FM data', () => {
    const x = pluginMatchExtras({
      fm_match_id: 3878621162496,
      players: [
        { name: 'Gallo', fm_id: 43297394, minutes_played: 28, sub_on_minute: 62, started: false },
        { name: 'Glazer', fm_id: '42058059', minutes_played: 90, started: true },
        { name: 'NoId' },
      ],
    });
    expect(x.fmMatchId).toBe('3878621162496');
    expect(x.players[0]).toEqual({ name: 'Gallo', fmId: 43297394, minutesPlayed: 28, subOnMinute: 62, subOffMinute: null, started: false, fmStats: null, yellowCardMinute: null, redCardMinute: null });
    expect(x.players[1].fmId).toBe(42058059);
    expect(x.players[2]).toMatchObject({ fmId: null, minutesPlayed: null, started: null });
  });
  it('keeps well-formed FM events only', () => {
    const x = pluginMatchExtras({ fm_events: [
      { kind: 'EventPlayerInjuredForcedOff', minute: 75, fm_id: 42058069 },
      { kind: 'not an event', minute: 1, fm_id: 1 },
      { kind: 'EventFirstEverGoalForClub', fm_id: 0 },
    ] });
    expect(x.events).toEqual([{ kind: 'EventPlayerInjuredForcedOff', minute: 75, fmId: 42058069 }]);
  });
  it('rejects a non-numeric match id', () => {
    expect(pluginMatchExtras({ fm_match_id: 'abc' }).fmMatchId).toBeNull();
    expect(pluginMatchExtras(null).players).toEqual([]);
  });
});

describe('applyFmIdentity', () => {
  it('renames known FM ids to the stored name everywhere and pre-resolves them', () => {
    const match: any = {
      players: [{ name: 'Khalaily' }, { name: 'Abada' }],
      goal_events: [{ player_name: 'Khalaily', assist_player_name: 'Abada' }],
    };
    const extras = pluginMatchExtras({ players: [{ name: 'Khalaily', fm_id: 7 }, { name: 'Abada', fm_id: 8 }] });
    const res = applyFmIdentity(match, extras, new Map([[7, 'Khalaili']]));
    expect(match.players.map((p: any) => p.name)).toEqual(['Khalaili', 'Abada']);
    expect(match.goal_events[0]).toMatchObject({ player_name: 'Khalaili', assist_player_name: 'Abada' });
    expect(res).toEqual({ Khalaili: 'Khalaili' });
    expect(extras.players[0].name).toBe('Khalaili');
  });
  it('leaves unknown players alone', () => {
    const match: any = { players: [{ name: 'Gabay' }], goal_events: [] };
    expect(applyFmIdentity(match, pluginMatchExtras({ players: [{ name: 'Gabay', fm_id: 9 }] }), new Map())).toEqual({});
    expect(match.players[0].name).toBe('Gabay');
  });
});

describe('resolvedPlayerName', () => {
  it('follows a chosen resolution but not "Create new"', () => {
    expect(resolvedPlayerName('Khalaily', { Khalaily: 'Khalaili' })).toBe('Khalaili');
    expect(resolvedPlayerName('Cohen', { Cohen: 'Create new "Cohen"' })).toBe('Cohen');
    expect(resolvedPlayerName('Gabay', undefined)).toBe('Gabay');
  });
});

describe('applyNameAliases', () => {
  it('lands a name the user tied to a player on him — players, goals, extras', () => {
    const match: any = { players: [{ name: 'Brazão' }, { name: 'Dasa' }], goal_events: [{ player_name: 'Dasa', assist_player_name: 'Brazão' }] };
    const extras: any = { players: [{ name: 'Brazão', fmId: 83261936 }] };
    const res = applyNameAliases(match, extras, new Map([['Brazão', 'Pedro Brazão'], ['X', 'Create new player']]));
    expect(match.players.map((p: any) => p.name)).toEqual(['Pedro Brazão', 'Dasa']);
    expect(match.goal_events[0].assist_player_name).toBe('Pedro Brazão');
    expect(extras.players[0].name).toBe('Pedro Brazão');
    expect(res).toEqual({ 'Pedro Brazão': 'Pedro Brazão' });
  });
});

describe('naming a match competition from FM id (FM27 names none at the whistle)', () => {
  it('learns id → name from matches carrying both', () => {
    expect(learnCompetitionNames([
      { competition_id: 7864596, competition: 'Gvia HaMedina' },
      { competition_id: 123, competition: '' },
      { competition: 'Toto Cup' },
    ])).toEqual({ '7864596': 'Gvia HaMedina' });
  });
  it('fills an empty competition from a learnt or known id, never overwrites one', () => {
    const ms: any[] = [
      { competition_id: 7864596, competition: '' },
      { competition_id: 7864595 },
      { competition_id: 999, competition: '' },
      { competition_id: 7864595, competition: "Ligat Ha'Al" },
    ];
    expect(nameCompetitionsFromIds(ms, { '7864596': 'Gvia HaMedina' })).toBe(2);
    expect(ms.map((m) => m.competition)).toEqual(['Gvia HaMedina', 'Gvia HaToto Al', '', "Ligat Ha'Al"]);
  });
});

describe('foreignMatchCheck — a match FM played without us', () => {
  const ours = new Set(Array.from({ length: 20 }, (_, i) => 1000 + i));
  const side = (from: number, n: number) => ({ players: Array.from({ length: n }, (_, i) => ({ name: `P${i}`, fm_id: from + i })) });
  it('another club\'s match (none of our players) is foreign', () => {
    expect(foreignMatchCheck(side(5000, 16), ours)).toEqual({ foreign: true, known: 0, checked: 16 });
  });
  it('ours, even with a few new signings, is not', () => {
    const m = side(1000, 12);
    m.players.push(...side(9000, 4).players);
    expect(foreignMatchCheck(m, ours).foreign).toBe(false);
  });
  it('no verdict without enough to judge by', () => {
    expect(foreignMatchCheck(side(5000, 16), new Set([1, 2, 3])).foreign).toBe(false);
    expect(foreignMatchCheck({ players: [{ name: 'A' }, { name: 'B' }] }, ours).foreign).toBe(false);
  });
});

describe('applySaveNames — an FM27 report name the save knows in full', () => {
  const save = [{ name: 'Nevot Ratner', full_name: null }, { name: 'Marcel Ratnik', full_name: null }, { name: 'Yarin Levi' }, { name: 'Ofir Levi' }];
  const match = (players: any[]) => ({ opponent: 'Hapoel Tel-Aviv', players, goal_events: [{ player_name: 'Ratner', assist_player_name: null, minute: 10 }] });
  it('"Ratner" (no FM id) is the save\'s Nevot Ratner — by surname, and goal rows follow', () => {
    const m = match([{ name: 'Ratner', rating: 7.1 }]);
    const res = applySaveNames(m, pluginMatchExtras(m), save);
    expect(m.players[0].name).toBe('Nevot Ratner');
    expect(m.goal_events[0].player_name).toBe('Nevot Ratner');
    expect(res).toEqual({ 'Nevot Ratner': 'Nevot Ratner' });
  });
  it('the full name FM\'s link carries wins, and two namesakes are no answer', () => {
    const m = match([{ name: 'Levi', full_name: 'Yarin Levi' }, { name: 'Ratner' }]);
    applySaveNames(m, pluginMatchExtras(m), save);
    expect(m.players.map((p: any) => p.name)).toEqual(['Yarin Levi', 'Nevot Ratner']);
    const m2 = match([{ name: 'Levi' }]);
    applySaveNames(m2, pluginMatchExtras(m2), save);
    expect(m2.players[0].name).toBe('Levi');
  });
  it('finds him in another save by the full name — exact, or first + last — never by surname alone', () => {
    const other = [{ name: 'Nevot Ratner' }, { name: 'Nigel Lonwijk' }, { name: 'Dor Levi' }];
    const m = match([{ name: 'Ratner', full_name: 'Nevot Ratner' }, { name: 'Lonwijk', full_name: 'Nigel Cello Lonwijk' }, { name: 'Peretz', full_name: 'Omer Peretz' }]);
    applySaveNames(m, pluginMatchExtras(m), [], other);
    expect(m.players.map((p: any) => p.name)).toEqual(['Nevot Ratner', 'Nigel Lonwijk', 'Peretz']);
    const bare = match([{ name: 'Ratner' }]);
    applySaveNames(bare, pluginMatchExtras(bare), [], other);
    expect(bare.players[0].name).toBe('Ratner');
  });
  it('confirms a name that is already his, when the save hasn\'t played him yet', () => {
    // Stored as "Ratner" (full name Nevot Ratner) in another save only.
    const m = match([{ name: 'Ratner', full_name: 'Nevot Ratner' }]);
    const res = applySaveNames(m, pluginMatchExtras(m), [], [{ name: 'Ratner', full_name: 'Nevot Ratner' }]);
    expect(m.players[0].name).toBe('Ratner');
    expect(res).toEqual({ Ratner: 'Ratner' });
  });
  it('confirms a name the save has (a squad player who hasn\'t played), so the pipeline doesn\'t ask', () => {
    const m = match([{ name: 'Ratner' }]);
    expect(applySaveNames(m, pluginMatchExtras(m), [{ name: 'Ratner', full_name: null }])).toEqual({ Ratner: 'Ratner' });
  });
  it('leaves a player with an FM id, or one the save already has by that name', () => {
    const m = match([{ name: 'Ratner', fm_id: 123 }, { name: 'Marcel Ratnik' }]);
    applySaveNames(m, pluginMatchExtras(m), save);
    expect(m.players.map((p: any) => p.name)).toEqual(['Ratner', 'Marcel Ratnik']);
  });
});

describe('mergeSameNamePlayers', () => {
  it('keeps the copy with the FM id and numbers when a rename lands two on one name (Saba / "Sabia")', () => {
    const raw = {
      players: [
        { name: 'Glazer', fm_id: 42058059, rating: 7.17, minutes_played: 90, fm_stats: { PassAttempts: 30 } },
        { name: 'Saba', fm_id: 42029692, rating: 6.9, minutes_played: 70, started: true, fm_stats: { PassAttempts: 41, KeyPasses: 1 } },
        { name: 'Sabia', fm_id: null, rating: 6.9, full_name: "Dia'a Saba" },
      ],
    };
    const extras = pluginMatchExtras(raw);
    const match: Record<string, unknown> = { players: raw.players.map((p) => ({ name: p.name, rating: p.rating, goals: 0 })) };
    applySaveNames(match, extras, [{ name: 'Saba', full_name: "Dia'a Saba" }, { name: 'Glazer' }]);
    const sabas = extras.players.filter((p) => p.name === 'Saba');
    expect(sabas).toHaveLength(1);
    expect(sabas[0].fmId).toBe(42029692);
    expect(sabas[0].fmStats).toEqual({ PassAttempts: 41, KeyPasses: 1 });
    expect(sabas[0].fullName).toBe("Dia'a Saba");
    expect((match.players as any[]).filter((p) => p.name === 'Saba')).toHaveLength(1);
    expect((match.players as any[]).map((p) => p.name)).toEqual(['Glazer', 'Saba']);
  });

  it('puts the richer copy first even when the empty one came first', () => {
    const extras = pluginMatchExtras({ players: [
      { name: 'Saba', rating: 6.9 },
      { name: 'Saba', fm_id: 42029692, fm_stats: { PassAttempts: 41 } },
    ] });
    const match: Record<string, unknown> = { players: [{ name: 'Saba', rating: 6.9 }, { name: 'Saba', rating: 0 }] };
    mergeSameNamePlayers(match, extras);
    expect(extras.players).toHaveLength(1);
    expect(extras.players[0].fmId).toBe(42029692);
    expect(extras.players[0].fmStats).toEqual({ PassAttempts: 41 });
    expect(match.players).toEqual([{ name: 'Saba', rating: 6.9 }]);
  });
});
