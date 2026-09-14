import { describe, expect, it } from 'vitest';
import { findDuplicateTeamGroups, teamCompareKey } from './teamNames';

describe('teamCompareKey', () => {
  it('collapses apostrophe and hyphen variants', () => {
    expect(teamCompareKey("Hapoel Be'er Sheva")).toBe('hapoel be er sheva');
    expect(teamCompareKey('Hapoel Be’er Sheva')).toBe('hapoel be er sheva');
    expect(teamCompareKey("Hapoel Be'er-Sheva")).toBe('hapoel be er sheva');
  });

  it('folds abbreviations that lose an "h"', () => {
    // Both "Nottingham Forest" and "Nott'm Forest" collide only after
    // punctuation is stripped. Real fix for the two is via an alias
    // during a merge, not the compare key — but this documents the
    // non-obvious edge.
    expect(teamCompareKey("Nott'm Forest")).toBe('nott m forest');
    expect(teamCompareKey('Nottingham Forest')).toBe('nottingham forest');
  });

  it('is diacritic- and case-insensitive', () => {
    expect(teamCompareKey('Fiorentina')).toBe(teamCompareKey('fiorentina'));
    expect(teamCompareKey('Málaga')).toBe('malaga');
  });

  it('returns empty for empty input', () => {
    expect(teamCompareKey('')).toBe('');
    expect(teamCompareKey('   ')).toBe('');
  });
});

describe('findDuplicateTeamGroups', () => {
  it('groups spelling variants together', () => {
    const groups = findDuplicateTeamGroups([
      "Hapoel Be'er Sheva",
      'Hapoel Be’er Sheva',
      "Hapoel Be'er-Sheva",
      'Maccabi Haifa',
      'Kiryat-Shmona',
      'Kiryat Shmona',
    ]);
    expect(groups).toHaveLength(2);
    const beer = groups.find((g) => g.key.startsWith('hapoel'))!;
    expect(beer.names).toHaveLength(3);
    const kiryat = groups.find((g) => g.key.startsWith('kiryat'))!;
    expect(kiryat.names).toEqual(['Kiryat Shmona', 'Kiryat-Shmona']);
  });

  it('ignores singletons', () => {
    const groups = findDuplicateTeamGroups(['Maccabi Haifa', 'Juventus', 'Roma']);
    expect(groups).toEqual([]);
  });

  it('deduplicates identical strings before deciding', () => {
    const groups = findDuplicateTeamGroups(['Maccabi Haifa', 'Maccabi Haifa']);
    expect(groups).toEqual([]);
  });
});
