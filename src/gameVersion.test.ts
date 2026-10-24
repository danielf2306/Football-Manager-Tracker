import { describe, it, expect } from 'vitest';
import { normalizeGameVersion, gameVersionOf, gameVersionTabs, DEFAULT_GAME_VERSION } from './gameVersion';

describe('game version', () => {
  it('normalises the usual spellings', () => {
    expect(normalizeGameVersion('FM26')).toBe('FM26');
    expect(normalizeGameVersion('fm 27')).toBe('FM27');
    expect(normalizeGameVersion('FM2027')).toBe('FM27');
    expect(normalizeGameVersion('25')).toBe('FM25');
  });
  it('rejects anything else', () => {
    expect(normalizeGameVersion('')).toBeNull();
    expect(normalizeGameVersion('Football Manager')).toBeNull();
    expect(normalizeGameVersion('FM2')).toBeNull();
    expect(normalizeGameVersion(null)).toBeNull();
  });
  it('reads an untagged save as the default', () => {
    expect(gameVersionOf({ game_version: null })).toBe(DEFAULT_GAME_VERSION);
    expect(gameVersionOf({})).toBe(DEFAULT_GAME_VERSION);
    expect(gameVersionOf({ game_version: 'FM27' })).toBe('FM27');
  });
  it('builds newest-first tabs with counts and All last', () => {
    const tabs = gameVersionTabs([{ game_version: 'FM26' }, { game_version: null }, { game_version: 'FM27' }]);
    expect(tabs).toEqual([
      { key: 'FM27', label: 'FM27', count: 1 },
      { key: 'FM26', label: 'FM26', count: 2 },
      { key: 'all', label: 'All', count: 3 },
    ]);
  });
});
