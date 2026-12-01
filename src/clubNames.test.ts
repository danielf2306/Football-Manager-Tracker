import { describe, it, expect, beforeAll } from 'vitest';
import { normalizeClubKey, canonicalClubName, setCanonicalClubs } from './clubNames';

// A small canonical fixture covering the leagues we assert on.
const CANON = [
  'Manchester City', 'Manchester United', 'Tottenham', 'Wolverhampton', 'Newcastle United',
  'Nottingham Forest', 'West Ham', 'Brighton', 'Bournemouth', 'Leicester City',
  'Queens Park Rangers', 'West Bromwich Albion', 'Sheffield United', 'Sheffield Wednesday',
  'Maccabi Haifa', 'Maccabi Tel Aviv', 'Hapoel Beer Sheva', 'Beitar Jerusalem', 'FC Ashdod',
  'Ironi Kiryat Shmona', 'Bnei Sakhnin', 'Atletico Madrid', 'Barcelona', 'Real Sociedad', 'Maccabi Petah Tikva',
];

beforeAll(() => setCanonicalClubs(CANON));

describe('normalizeClubKey', () => {
  it('folds case, accents, punctuation and whitespace', () => {
    expect(normalizeClubKey('  Atlético   de  Madrid ')).toBe('atletico de madrid');
    expect(normalizeClubKey("F.C. Ashdod")).toBe('fc ashdod');
    expect(normalizeClubKey('Brighton & Hove Albion')).toBe('brighton and hove albion');
    expect(normalizeClubKey("Hapoel Be'er Sheva")).toBe('hapoel beer sheva');
  });
});

describe('canonicalClubName — normalised exact match', () => {
  it('snaps punctuation / spacing / case variants to the canonical name', () => {
    expect(canonicalClubName('manchester city')).toBe('Manchester City');
    expect(canonicalClubName('Manchester  City.')).toBe('Manchester City');
    expect(canonicalClubName('F.C. Ashdod')).toBe('FC Ashdod');
  });
});

describe('canonicalClubName — aliases', () => {
  it('maps English abbreviations', () => {
    expect(canonicalClubName('Man City')).toBe('Manchester City');
    expect(canonicalClubName('Man Utd')).toBe('Manchester United');
    expect(canonicalClubName('Spurs')).toBe('Tottenham');
    expect(canonicalClubName('Wolves')).toBe('Wolverhampton');
    expect(canonicalClubName('Newcastle')).toBe('Newcastle United');
    expect(canonicalClubName("Nott'm Forest")).toBe('Nottingham Forest');
    expect(canonicalClubName('West Ham United')).toBe('West Ham');
    expect(canonicalClubName('AFC Bournemouth')).toBe('Bournemouth');
    expect(canonicalClubName('QPR')).toBe('Queens Park Rangers');
  });

  it('maps Israeli M./H./B. abbreviations and Ashdod', () => {
    expect(canonicalClubName('M. Haifa')).toBe('Maccabi Haifa');
    expect(canonicalClubName('H. Beer Sheva')).toBe('Hapoel Beer Sheva');
    expect(canonicalClubName('B. Jerusalem')).toBe('Beitar Jerusalem');
    expect(canonicalClubName('Ashdod')).toBe('FC Ashdod');
    expect(canonicalClubName('Kiryat Shmona')).toBe('Ironi Kiryat Shmona');
  });

  it('maps Spanish nicknames', () => {
    expect(canonicalClubName('Atlético')).toBe('Atletico Madrid');
    expect(canonicalClubName('Barça')).toBe('Barcelona');
  });
});

describe('canonicalClubName — safety', () => {
  it('leaves genuinely unknown clubs unchanged', () => {
    expect(canonicalClubName('Some Random Town FC')).toBe('Some Random Town FC');
    expect(canonicalClubName('')).toBe('');
    expect(canonicalClubName(null)).toBe('');
  });

  it('ignores an alias whose target is not a canonical club (no invented split)', () => {
    // 'juve' → 'Juventus', but Juventus isn't in this fixture, so it stays raw.
    expect(canonicalClubName('Juve')).toBe('Juve');
  });

  it('is idempotent', () => {
    for (const raw of ['Man Utd', 'F.C. Ashdod', 'Spurs', 'Some Random Town FC']) {
      const once = canonicalClubName(raw);
      expect(canonicalClubName(once)).toBe(once);
    }
  });
});

describe("FM27's full name for Maccabi Petah Tikva", () => {
  it('reads as the club', () => {
    expect(canonicalClubName('Maccabi Ironi Petach-Tikva')).toBe('Maccabi Petah Tikva');
    expect(canonicalClubName('M. Petach Tikva')).toBe('Maccabi Petah Tikva');
  });
});
