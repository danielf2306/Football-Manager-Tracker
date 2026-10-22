import { describe, it, expect } from 'vitest';
import {
  normalizeGameVersion,
  gameVersionOf,
  defaultGameVersionTab,
  countByGameVersion,
  matchesGameVersion,
} from './gameVersion';

describe('normalizeGameVersion', () => {
  it('accepts the known versions in any case / spacing', () => {
    expect(normalizeGameVersion('FM26')).toBe('FM26');
    expect(normalizeGameVersion('fm27')).toBe('FM27');
    expect(normalizeGameVersion(' FM 27 ')).toBe('FM27');
  });
  it('rejects anything else', () => {
    expect(normalizeGameVersion('FM24')).toBeNull();
    expect(normalizeGameVersion('')).toBeNull();
    expect(normalizeGameVersion(null)).toBeNull();
    expect(normalizeGameVersion(27)).toBeNull();
  });
});

describe('gameVersionOf', () => {
  it('falls back to FM26 for saves without a value', () => {
    expect(gameVersionOf({})).toBe('FM26');
    expect(gameVersionOf({ game_version: null })).toBe('FM26');
    expect(gameVersionOf({ game_version: 'weird' })).toBe('FM26');
    expect(gameVersionOf({ game_version: 'FM27' })).toBe('FM27');
  });
});

describe('defaultGameVersionTab', () => {
  it('is FM26 with no saves', () => {
    expect(defaultGameVersionTab([])).toBe('FM26');
  });
  it('picks the version of the most recently played save', () => {
    expect(defaultGameVersionTab([
      { game_version: 'FM26', last_match_at: '2026-10-01T10:00:00Z', created_at: '2026-01-01' },
      { game_version: 'FM27', last_match_at: '2026-10-20T10:00:00Z', created_at: '2025-01-01' },
    ])).toBe('FM27');
  });
  it('breaks ties (no matches yet) on the newest save', () => {
    expect(defaultGameVersionTab([
      { game_version: 'FM26', last_match_at: null, created_at: '2026-01-01' },
      { game_version: 'FM27', last_match_at: null, created_at: '2026-09-01' },
    ])).toBe('FM27');
  });
  it('a save with matches beats a newer empty one', () => {
    expect(defaultGameVersionTab([
      { game_version: 'FM26', last_match_at: '2026-05-01T00:00:00Z', created_at: '2026-01-01' },
      { game_version: 'FM27', last_match_at: null, created_at: '2026-09-01' },
    ])).toBe('FM26');
  });
});

describe('countByGameVersion / matchesGameVersion', () => {
  const saves = [{ game_version: 'FM26' }, { game_version: null }, { game_version: 'FM27' }];
  it('counts legacy saves as FM26', () => {
    expect(countByGameVersion(saves)).toEqual({ FM26: 2, FM27: 1 });
  });
  it('filters by version, "all" keeps everything', () => {
    expect(saves.filter((s) => matchesGameVersion(s, 'FM27'))).toHaveLength(1);
    expect(saves.filter((s) => matchesGameVersion(s, 'FM26'))).toHaveLength(2);
    expect(saves.filter((s) => matchesGameVersion(s, 'all'))).toHaveLength(3);
  });
});
