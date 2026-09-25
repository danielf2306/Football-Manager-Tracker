import { describe, expect, it } from 'vitest';
import { nationGroupKey, pickNationDisplay } from './nationNames';

describe('nationGroupKey', () => {
  it('collapses spellings of the same country onto one key', () => {
    const keys = ['Israel', 'israel ', ' ISRAEL', 'Israeli', 'ישראל'].map(nationGroupKey);
    expect(new Set(keys).size).toBe(1);
    expect(keys[0]).toBe('iso:IL');
  });

  it('keeps Israel and Palestine apart', () => {
    expect(nationGroupKey('Israel')).not.toBe(nationGroupKey('Palestine'));
  });

  it('keeps the home nations apart', () => {
    expect(nationGroupKey('England')).not.toBe(nationGroupKey('Scotland'));
  });

  it('merges unknown nations case- and space-insensitively', () => {
    expect(nationGroupKey('Atlantis  Republic')).toBe(nationGroupKey('atlantis republic'));
  });

  it('returns null for blanks', () => {
    expect(nationGroupKey('')).toBeNull();
    expect(nationGroupKey('   ')).toBeNull();
    expect(nationGroupKey(null)).toBeNull();
  });
});

describe('pickNationDisplay', () => {
  it('prefers a spelling the map recognises', () => {
    expect(pickNationDisplay(new Map([['ישראל', 9], ['Israel', 2]]))).toBe('Israel');
  });

  it('then the most used spelling', () => {
    expect(pickNationDisplay(new Map([['Israeli', 1], ['Israel', 5]]))).toBe('Israel');
  });

  it('then the capitalised one', () => {
    expect(pickNationDisplay(new Map([['israel', 3], ['Israel', 3]]))).toBe('Israel');
  });
});

describe('FM spellings', () => {
  it('merges Türkiye with Turkey', () => {
    expect(nationGroupKey('Türkiye')).toBe(nationGroupKey('Turkey'));
  });
});
