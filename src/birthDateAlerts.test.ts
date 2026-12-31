import { describe, it, expect, beforeEach } from 'vitest';
import Database from 'better-sqlite3';
import { awayWithoutPlaying, isDepartureType, missingBirthDateMessage, sweepResolvedBirthDatePushes, checkMissingBirthDateAndPush } from './pushTriggers';

// A loaned-out player FM's squad list still shows, who never played here,
// isn't someone to chase a birth date for.
let raw: Database.Database;
const db: any = {
  get: async (sql: string, ...p: unknown[]) => raw.prepare(sql).get(...p),
  all: async (sql: string, ...p: unknown[]) => raw.prepare(sql).all(...p),
  run: async (sql: string, ...p: unknown[]) => raw.prepare(sql).run(...p),
};

beforeEach(() => {
  raw = new Database(':memory:');
  raw.exec(`
    CREATE TABLE players (id INTEGER PRIMARY KEY, name TEXT, birth_date TEXT, is_regen INTEGER DEFAULT 0, retired INTEGER DEFAULT 0);
    CREATE TABLE player_transfers (id INTEGER PRIMARY KEY AUTOINCREMENT, player_id INTEGER, transfer_type TEXT, save_id INTEGER);
    CREATE TABLE tenures (id INTEGER PRIMARY KEY, save_id INTEGER);
    CREATE TABLE seasons (id INTEGER PRIMARY KEY, tenure_id INTEGER);
    CREATE TABLE matches (id INTEGER PRIMARY KEY, season_id INTEGER);
    CREATE TABLE match_player_stats (id INTEGER PRIMARY KEY AUTOINCREMENT, match_id INTEGER, player_id INTEGER);
    CREATE TABLE push_events (id INTEGER PRIMARY KEY AUTOINCREMENT, event_key TEXT UNIQUE, category TEXT, title TEXT, body TEXT, data_json TEXT, team_color TEXT, resolved_at TEXT);
    INSERT INTO tenures VALUES (1, 9); INSERT INTO seasons VALUES (1, 1); INSERT INTO matches VALUES (1, 1);
    INSERT INTO players (id, name) VALUES (1, 'Arbel'), (2, 'Dixon Mohamed'), (3, 'Played Then Loaned'), (4, 'Still Here'), (5, 'Back Again');
    -- 1, 2: loaned out without playing. 3: loaned out after playing. 5: loaned out, then back.
    INSERT INTO player_transfers (player_id, transfer_type, save_id) VALUES (1, 'Loan Out', 9), (2, 'Sold', 9), (3, 'Loan Out', 9), (5, 'Loan Out', 9), (5, 'Loan', 9);
    INSERT INTO player_transfers (player_id, transfer_type, save_id) VALUES (4, 'Loan Out', 77);  -- another save's move
    INSERT INTO match_player_stats (match_id, player_id) VALUES (1, 3);
  `);
});

const alert = (ids: number[]) => {
  const names = ids.map((id) => ({ id, name: (raw.prepare('SELECT name FROM players WHERE id = ?').get(id) as any).name }));
  const m = missingBirthDateMessage({ saveId: 9, players: names });
  raw.prepare('INSERT INTO push_events (event_key, category, title, body, data_json) VALUES (?, ?, ?, ?, ?)').run(m.eventKey, m.category, m.title, m.body, JSON.stringify(m.data));
};
const open = () => raw.prepare('SELECT title, body, data_json, resolved_at FROM push_events').all() as any[];

describe('isDepartureType', () => {
  it.each([['Loan Out', true], ['sold', true], ['Released', true], ['Loan', false], ['Bought', false], ['Free', false], [null, false]])('%s', (t, out) => {
    expect(isDepartureType(t)).toBe(out);
  });
});

describe('awayWithoutPlaying', () => {
  it('is whoever left this save without an appearance in it', async () => {
    expect([...(await awayWithoutPlaying(db, 9, [1, 2, 3, 4, 5]))].sort()).toEqual([1, 2]);
    expect((await awayWithoutPlaying(db, 9, [])).size).toBe(0);
  });
});

describe('sweepResolvedBirthDatePushes', () => {
  it('drops the loaned-out names from an open alert without sending a new one', async () => {
    alert([1, 2, 3, 4]);
    expect(await sweepResolvedBirthDatePushes(db)).toEqual({ resolved: 0 });
    const [a] = open();
    expect(a.resolved_at).toBeNull();
    expect(a.title).toBe('⚠️ 2 players missing a birth date');
    expect(a.body).toContain('Played Then Loaned, Still Here');
    expect(JSON.parse(a.data_json).playerIds).toBe('3,4');
    expect(open()).toHaveLength(1);
  });

  it('clears an alert that only named players who left without playing', async () => {
    alert([1, 2]);
    expect(await sweepResolvedBirthDatePushes(db)).toEqual({ resolved: 1 });
    expect(open()[0].resolved_at).not.toBeNull();
  });

  it('still clears one whose players all have a date now', async () => {
    alert([3, 4]);
    raw.prepare("UPDATE players SET birth_date = '2000-01-01' WHERE id IN (3, 4)").run();
    expect(await sweepResolvedBirthDatePushes(db)).toEqual({ resolved: 1 });
  });
});

describe('an alert whose player list comes back to an earlier one (Arbel, Dec 27)', () => {
  const keys = () => (raw.prepare('SELECT event_key, resolved_at FROM push_events ORDER BY id').all() as any[]);
  it('the sweep takes the next free key instead of failing on the old one', async () => {
    alert([4]);
    raw.prepare('UPDATE push_events SET resolved_at = CURRENT_TIMESTAMP').run();
    alert([3, 4]);
    raw.prepare("UPDATE players SET birth_date = '2000-01-01' WHERE id = 3").run();
    expect(await sweepResolvedBirthDatePushes(db)).toEqual({ resolved: 0 });
    const k = keys();
    expect(k[0].event_key).toBe('missing_birth_date:save:9:4');
    expect(k[1]).toEqual({ event_key: 'missing_birth_date:save:9:4#2', resolved_at: null });
  });
  it('a new alert is raised even when an old, resolved one had the same players', async () => {
    raw.exec(`CREATE TABLE IF NOT EXISTS push_preferences (category TEXT PRIMARY KEY, enabled INTEGER);
              CREATE TABLE IF NOT EXISTS push_devices (device_token TEXT, enabled INTEGER)`);
    raw.prepare("INSERT INTO push_preferences (category, enabled) VALUES ('missing_birth_date', 1)").run();
    alert([4, 5]);
    raw.prepare('UPDATE push_events SET resolved_at = CURRENT_TIMESTAMP').run();
    alert([4]);
    expect(await checkMissingBirthDateAndPush(db, 9, [4, 5])).toBe(2);
    const k = keys();
    expect(k.filter((r) => r.resolved_at == null).map((r) => r.event_key)).toEqual(['missing_birth_date:save:9:4,5#2']);
  });
});
