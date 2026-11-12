import { describe, it, expect } from 'vitest';
import { exportPlayer, exportGoal, exportMatchExtras } from './offlineExport';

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
});
