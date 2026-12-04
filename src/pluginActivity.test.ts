import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { summarizeInboxItem, pluginVersionFromUserAgent, pluginGameFromUserAgent, gameMismatchWarning, pluginOutdatedWarning, compareVersions, joinWarnings, LATEST_PLUGIN_VERSION, type InboxRow } from './pluginActivity';

const row = (o: Partial<InboxRow>): InboxRow => ({
  id: 1, kind: 'matches', status: 'done', payload: {}, result: {}, error: null, received_at: '2026-10-17 15:00:00', processed_at: null, ...o,
});
const match = { opponent: 'Hapoel Jerusalem', goals_for: 3, goals_against: 0, players: [{ name: 'Gabay', rating: 9.32 }] };

describe('summarizeInboxItem', () => {
  it('a match saved after the whistle', () => {
    expect(summarizeInboxItem(row({ payload: { source: 'auto', matches: [match] }, result: { matchesInserted: 1 } }))).toMatchObject({
      icon: '⚽', title: 'vs Hapoel Jerusalem 3-0', detail: 'After the match · Saved with ratings', tone: 'ok', canRetry: false, canDismiss: false,
    });
    const noRatings = { ...match, players: [{ name: 'Gabay', rating: 0 }] };
    expect(summarizeInboxItem(row({ payload: { matches: [noRatings] }, result: { matchesInserted: 1 } })).detail)
      .toBe("Saved — no ratings (the Full-Time Report wasn't opened)");
  });
  it('a match waiting for names carries the choices', () => {
    const ambiguousNames = { Khalaily: ['Create new "Khalaily"', 'Khalaili'] };
    expect(summarizeInboxItem(row({ status: 'needs_resolution', payload: { matches: [match] }, result: { ambiguousNames } }))).toMatchObject({
      tone: 'wait', detail: 'Waiting — confirm 1 player name to save it', ambiguousNames, canRetry: true, canDismiss: true,
    });
  });
  it('a report that completed an existing match', () => {
    const enriched = [{ matchId: 5, foundBy: 'date_score_opponent', matchFieldsFilled: ['xg', 'corners'], playersUpdated: 3, playersAdded: [], fmIdsLinked: 0, minutesAdded: 0, goalsAdded: 0, conflicts: [] }];
    expect(summarizeInboxItem(row({ payload: { source: 'screen', matches: [match] }, result: { matchesInserted: 0, enriched } })).detail)
      .toBe('From a match report · Completed the match the app had — 2 stats filled');
  });
  it('tables, brackets, squad and transfers', () => {
    expect(summarizeInboxItem(row({ kind: 'league_table', result: { competition: "Ligat Ha'Al", played: 24, rows: 14 } }))).toMatchObject({
      icon: '📊', title: "Ligat Ha'Al table", detail: 'Standings after 24 games · 14 teams',
    });
    expect(summarizeInboxItem(row({ kind: 'knockout_bracket', payload: { stage: 'Round of 16' }, result: { competition: 'Champions League', ties: 8, changes: [{}] } }))).toMatchObject({
      title: 'Champions League — Round of 16', detail: 'Bracket saved · 8 ties · 1 change',
    });
    expect(summarizeInboxItem(row({ kind: 'squad', result: { updated: 20, added: ['Rayan'], shirtChanges: [{}, {}] } })).detail)
      .toBe('1 player added · 2 shirt numbers · 20 players updated');
    expect(summarizeInboxItem(row({ kind: 'transfers', result: { season: '2026/27', added: [{}, {}] } }))).toMatchObject({ title: 'Transfers 2026/27', detail: '2 new transfers' });
  });
  it('failures can be retried or dismissed', () => {
    expect(summarizeInboxItem(row({ status: 'failed', error: 'No active season', payload: { matches: [match] } }))).toMatchObject({
      tone: 'bad', detail: 'No active season', canRetry: true, canDismiss: true,
    });
    expect(summarizeInboxItem(row({ status: 'dismissed', kind: 'league_table', error: null })).detail).toBe('Dismissed');
  });
});

describe('pluginVersionFromUserAgent', () => {
  it('reads the plugin version', () => {
    expect(pluginVersionFromUserAgent('FMTrackerBridge/0.7.1')).toBe('0.7.1');
    expect(pluginVersionFromUserAgent('Mozilla/5.0')).toBeNull();
  });
});

describe('pluginGameFromUserAgent', () => {
  it('reads which FM the plugin runs in', () => {
    expect(pluginGameFromUserAgent('FMTrackerBridge/0.9.0 (FM27; 27.0.1)')).toEqual({ game: 'FM27', build: '27.0.1' });
    expect(pluginGameFromUserAgent('FMTrackerBridge/0.9.0 (FM26)')).toEqual({ game: 'FM26', build: null });
    expect(pluginGameFromUserAgent('FMTrackerBridge/0.9.0 (FM27; ?)')).toEqual({ game: 'FM27', build: null });
    expect(pluginVersionFromUserAgent('FMTrackerBridge/0.9.0 (FM27; 27.0.1)')).toBe('0.9.0');
  });
  it('knows nothing from an older plugin or an unreadable game', () => {
    expect(pluginGameFromUserAgent('FMTrackerBridge/0.8.4')).toEqual({ game: null, build: null });
    expect(pluginGameFromUserAgent('FMTrackerBridge/0.9.0 (unknown; ?)').game).toBeNull();
    expect(pluginGameFromUserAgent(undefined).game).toBeNull();
  });
});

describe('gameMismatchWarning', () => {
  it('warns when the save is marked for another FM', () => {
    expect(gameMismatchWarning('FM27', { name: 'Maccabi Haifa', game_version: 'FM26' })).toContain('running in FM27');
    // No version on the save reads as FM26.
    expect(gameMismatchWarning('FM27', { name: 'Maccabi Haifa', game_version: null })).toContain('marked FM26');
  });
  it('stays quiet when they match or either side is unknown', () => {
    expect(gameMismatchWarning('FM27', { name: 'Leeds', game_version: 'FM27' })).toBeNull();
    expect(gameMismatchWarning('FM26', { name: 'Maccabi Haifa', game_version: null })).toBeNull();
    expect(gameMismatchWarning(null, { name: 'Leeds', game_version: 'FM27' })).toBeNull();
    expect(gameMismatchWarning('FM27', null)).toBeNull();
  });
});

describe('pluginOutdatedWarning', () => {
  it('names the running and the newest version, and says to restart FM', () => {
    expect(compareVersions('0.9.4', '0.9.5')).toBe(-1);
    expect(compareVersions('0.10.0', '0.9.5')).toBe(1);
    expect(compareVersions('0.9.5', '0.9.5')).toBe(0);
    const w = pluginOutdatedWarning('0.9.4')!;
    expect(w).toContain(`0.9.4; the newest is ${LATEST_PLUGIN_VERSION}`);
    expect(w).toContain('restart FM');
    expect(pluginOutdatedWarning(LATEST_PLUGIN_VERSION)).toBeNull();
    expect(pluginOutdatedWarning(null)).toBeNull();
    expect(joinWarnings(null, 'a', undefined, 'b')).toBe('a\nb');
    expect(joinWarnings(null)).toBeNull();
  });
  it('LATEST_PLUGIN_VERSION is the version Plugin.cs builds', () => {
    const cs = fs.readFileSync(path.join(__dirname, '../plugin/FMTrackerBridge/Plugin.cs'), 'utf8');
    expect(cs.match(/public const string Version = "([^"]+)"/)?.[1]).toBe(LATEST_PLUGIN_VERSION);
  });
});

describe('summarizeInboxItem · pictures from FM', () => {
  it('names the players and clubs whose pictures came in', () => {
    const item = summarizeInboxItem({ id: 9, kind: 'images', status: 'done', payload: {}, result: { faces: ['Glazer', 'Saba'], crests: ['Maccabi Netanya'] }, error: null, received_at: '2026-12-02' } as any);
    expect(item.title).toBe('Pictures from FM');
    expect(item.detail).toBe('2 player pictures: Glazer, Saba · 1 crest: Maccabi Netanya');
  });
});

describe('a batch of matches from the save file', () => {
  it('names what it completed, added and left alone', () => {
    const done = { matchId: 5, foundBy: 'fm_match_id', matchFieldsFilled: ['attendance'], playersUpdated: 0, playersAdded: [], fmIdsLinked: 0, minutesAdded: 0, goalsAdded: 0, conflicts: [] };
    const quiet = { ...done, matchId: 6, matchFieldsFilled: [] };
    const result = {
      matchesInserted: 1, enriched: [done, quiet],
      inserted: [{ matchId: 9, opponent: 'Hapoel Haifa', date: '2026-08-09', score: '3-1' }],
      skipped: [{ opponent: 'Bnei Sakhnin', date: '2026-08-06', score: '1-3', reason: 'the app has 1-2 on 2026-08-06' }],
    };
    expect(summarizeInboxItem(row({ payload: { source: 'save', matches: [match] }, result })).detail).toBe(
      'From the save file · 1 match completed · added vs Hapoel Haifa 3-1 (2026-08-09) · left alone vs Bnei Sakhnin (2026-08-06): the app has 1-2 on 2026-08-06',
    );
  });

  it('names a sync batch from the in-game Tracker', () => {
    const done = { matchId: 5, foundBy: 'app_match_id', matchFieldsFilled: ['stadium'], playersUpdated: 2, playersAdded: [], fmIdsLinked: 0, minutesAdded: 0, goalsAdded: 0, conflicts: [] };
    expect(summarizeInboxItem(row({ payload: { source: 'tracker', appSaveId: 3, matches: [match] }, result: { matchesInserted: 0, enriched: [done] } })).detail).toBe(
      'From the in-game Tracker (sync) · 1 match completed',
    );
  });
});
