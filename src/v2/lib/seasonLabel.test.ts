import { describe, it, expect } from 'vitest';
import { shortSeason } from './seasonLabel';

describe('shortSeason', () => {
  it('drops a trailing "Season"', () => {
    expect(shortSeason('2029/30 Season')).toBe('2029/30');
    expect(shortSeason('27/28 Season')).toBe('27/28');
  });

  it('is case-insensitive and handles the plural', () => {
    expect(shortSeason('2029/30 season')).toBe('2029/30');
    expect(shortSeason('2029/30 SEASONS')).toBe('2029/30');
  });

  it('tolerates extra spacing', () => {
    expect(shortSeason('  2029/30   Season  ')).toBe('2029/30');
  });

  it('leaves a name that never said "Season" alone', () => {
    expect(shortSeason('2029/30')).toBe('2029/30');
    expect(shortSeason('Invincibles')).toBe('Invincibles');
  });

  it('only strips a TRAILING occurrence', () => {
    expect(shortSeason('Season of the Comeback')).toBe('Season of the Comeback');
  });

  it('never returns empty, so a row cannot go blank', () => {
    // A season genuinely named "Season" keeps its name rather than vanishing.
    expect(shortSeason('Season')).toBe('Season');
    expect(shortSeason('Seasons')).toBe('Seasons');
  });

  it('handles null and undefined', () => {
    expect(shortSeason(null)).toBe('');
    expect(shortSeason(undefined)).toBe('');
  });
});
