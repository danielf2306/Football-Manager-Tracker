import { describe, it, expect } from 'vitest';
import { exportPlayer, exportGoal, exportMatchExtras, exportTables, exportBrackets, exportHallOfFame, exportPlayerProfiles, exportSquads } from './offlineExport';

describe('offline export (the in-game plugin\'s import.json)', () => {
  it('carries a player\'s minutes, cards and FM numbers (Postgres or SQLite shapes)', () => {
    expect(exportPlayer({
      name: 'Kani', fm_id: '2000015129', goals: 1, assists: 0, rating: 7.87, yellow_cards: 1, red_cards: 0, position: 'ST',
      minutes_played: 74, started: 1, sub_on_minute: null, sub_off_minute: 74, yellow_card_minute: 30, red_card_minute: null,
      fm_stats: '{"xg":0.61,"Distance":10.2,"bad":"x"}',
    })).toEqual({
      name: 'Kani', goals: 1, assists: 0, rating: 7.87, fmId: 2000015129, position: 'ST', started: true, minutes: 74,
      subOn: undefined, subOff: 74, yellow: 1, red: 0, yellowMinute: 30, redMinute: undefined, stats: { xg: 0.61, Distance: 10.2 },
    });
    // No rating (0) and no FM numbers: left out, not zero.
    const p = exportPlayer({ name: 'Lavi', goals: 0, assists: 0, rating: 0, started: false, fm_stats: { } });
    expect(p.rating).toBeUndefined();
    expect(p.stats).toBeUndefined();
    expect(p.started).toBe(false);
  });

  it('names an own goal\'s scorer from og_player_name', () => {
    expect(exportGoal({ minute: 12, is_own_goal: 1, is_penalty: 0, og_player_name: 'Ohana', scorer: null, assist: null }))
      .toEqual({ scorer: 'Ohana', assist: undefined, minute: 12, ownGoal: true, penalty: false });
    expect(exportGoal({ minute: 50, is_own_goal: false, is_penalty: true, scorer: 'Kani', assist: 'Lavi' }))
      .toEqual({ scorer: 'Kani', assist: 'Lavi', minute: 50, ownGoal: false, penalty: true });
  });

  it('carries the match\'s report facts and both teams\' stats', () => {
    const x = exportMatchExtras({
      stadium: 'Sammy Ofer Stadium', opponent_manager: 'R. Kozuch', attendance: '28000', weather: '', fm_potm: 'Kani', fm_potm_rating: 8.4,
      fm_team_stats: { us: { possession: 58, xg: 1.9 }, them: { possession: 42 } },
      fm_opposition_players: '[{"name":"Høgh","full_name":"Jonas Høgh","rating":7.1,"goals":2,"assists":0,"red":false,"sub":false}]',
    });
    expect(x).toMatchObject({
      stadium: 'Sammy Ofer Stadium', opponentManager: 'R. Kozuch', attendance: 28000, weather: undefined, potm: 'Kani', potmRating: 8.4,
      teamStats: { us: { possession: 58, xg: 1.9 }, them: { possession: 42 } },
      theirPlayers: [{ name: 'Høgh', fullName: 'Jonas Høgh', rating: 7.1, goals: 2, assists: 0, red: false, sub: false }],
    });
    expect(exportMatchExtras({}).teamStats).toBeUndefined();
  });

  it('marks a manager taken from the other meetings, so the sync never copies him', () => {
    expect(exportMatchExtras({ opponent_manager: 'R. Kozuch', manager_inferred: 1 }).managerInferred).toBe(true);
    expect(exportMatchExtras({ opponent_manager: 'R. Kozuch', manager_inferred: 0 }).managerInferred).toBeUndefined();
  });
});

describe('offline export of tables and knockout trees', () => {
  it('files a league snapshot under the season\'s league and a cup group under its label', () => {
    const snaps = [
      { id: 1, save_id: 2, season_name: '2026/27', league_name: "Ligat Ha'Al", competition: null, label: 'In-game', matches_played_at_upload: 5, uploaded_at: '2026-10-01' },
      { id: 2, save_id: 2, season_name: '2026/27', league_name: "Ligat Ha'Al", competition: 'Toto Cup', label: 'Group A', matches_played_at_upload: 3 },
      { id: 3, save_id: 2, season_name: '2026/27', league_name: null, competition: null, label: null, matches_played_at_upload: 1 },
    ];
    const entries = [
      { snapshot_id: 1, position: 2, team_name: 'B', matches_played: 5, wins: 3, draws: 0, losses: 2, goals_for: 7, goals_against: 5, goal_difference: 2, points: 9 },
      { snapshot_id: 1, position: 1, team_name: 'A', matches_played: 5, wins: 4, draws: 1, losses: 0, goals_for: 9, goals_against: 2, goal_difference: 7, points: 13 },
      { snapshot_id: 2, position: 1, team_name: 'C', matches_played: 3, points: 9 },
      { snapshot_id: 3, position: 1, team_name: 'D', matches_played: 1, points: 3 },
    ];
    const out = exportTables(snaps, entries, (c) => c === 'Toto Cup');
    expect(out).toHaveLength(2); // no competition for the third
    expect(out[0]).toMatchObject({ saveKey: 'app-2', season: '2026/27', competition: "Ligat Ha'Al", group: null, played: 5 });
    expect((out[0].rows as any[]).map((r) => r.team)).toEqual(['A', 'B']);
    expect(out[1]).toMatchObject({ competition: 'Toto Cup', group: 'Group A', played: 3 });
  });

  it('keeps the latest bracket per competition, ties in round order', () => {
    const brackets = [
      { id: 1, season_id: 9, save_id: 2, season_name: '2026/27', competition: 'State Cup' },
      { id: 4, season_id: 9, save_id: 2, season_name: '2026/27', competition: 'State Cup' },
    ];
    const ties = [
      { bracket_id: 1, round_key: 'r16', slot: 0, home_team: 'Old', away_team: 'Tree' },
      { bracket_id: 4, round_key: 'qf', slot: 0, home_team: 'A', away_team: 'B', agg_home: 2, agg_away: 1, winner_team: 'A' },
      { bracket_id: 4, round_key: 'r16', slot: 1, home_team: 'C', away_team: 'D' },
      { bracket_id: 4, round_key: 'r16', slot: 0, home_team: 'A', away_team: 'E' },
    ];
    const [b] = exportBrackets(brackets, ties);
    expect(b).toMatchObject({ saveKey: 'app-2', competition: 'State Cup' });
    expect((b.ties as any[]).map((t) => `${t.round_key}:${t.slot}:${t.home_team}`)).toEqual(['r16:0:A', 'r16:1:C', 'qf:0:A']);
    expect((b.ties as any[])[2]).toMatchObject({ agg_home: 2, agg_away: 1, winner_team: 'A', pens_home: null });
  });
});

describe('offline export of the Hall of Fame', () => {
  it('keeps each entry with a stable id, the numeric value when there is no text', () => {
    const out = exportHallOfFame([
      { id: 4, team_name: 'Maccabi Haifa', category: 'legend', player_name: 'Zahi Armeli', value: null, numeric_value: 1995, detail: 'striker', shirt_number: 9, sort_order: 2 },
      { id: 5, team_name: '', category: 'legend', player_name: 'x' },
    ]);
    expect(out).toEqual([{ id: 'app-hof-4', club: 'Maccabi Haifa', category: 'legend', player: 'Zahi Armeli', value: '1995', detail: 'striker', shirt: 9, sort: 2 }]);
  });

  it('carries the players\' own details, only rows with something to carry', () => {
    const out = exportPlayerProfiles([
      { name: 'Glazer', full_name: 'Omri Glazer', fm_id: 123, birth_date: '1996-03-11T00:00:00Z', position: 'GK', shirt_number: 1, nation: 'Israel' },
      { name: 'Nobody' },
    ]);
    expect(out).toEqual([{ name: 'Glazer', fullName: 'Omri Glazer', fmId: 123, birthDate: '1996-03-11', position: 'GK', secondaryPositions: undefined, shirt: 1, nation: 'Israel', secondNation: undefined }]);
  });
});

describe('exportSquads', () => {
  it('turns each stored squad read into the plugin\'s squad shape, players with an FM id only', () => {
    const out = exportSquads(
      [{ saveId: 3, at: '2026-12-05T10:00:00Z', playerIds: [1, 2, 99] }, { saveId: 4, playerIds: [2] }],
      [
        { id: 1, name: 'Omri Glazer', full_name: 'Omri Glazer', fm_id: 7, shirt_number: 1, position: 'GK', secondary_positions: null },
        { id: 2, name: 'No Id', fm_id: null },
      ],
    );
    expect(out).toEqual([{ saveKey: 'app-3', readAt: '2026-12-05T10:00:00Z', players: [
      { fmId: 7, name: 'Omri Glazer', fullName: 'Omri Glazer', shirt: 1, positions: ['GK'] },
    ] }]);
  });
});
