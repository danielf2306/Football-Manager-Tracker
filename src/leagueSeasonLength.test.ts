import { describe, it, expect } from 'vitest';
import { leagueSeasonLength } from './leagues';

describe('leagueSeasonLength', () => {
  it("uses the known format, not a double round-robin (Ligat Ha'Al = 36)", () => {
    expect(leagueSeasonLength("Ligat Ha'Al", 14)).toBe(36);
    expect(leagueSeasonLength('Premier League', 20)).toBe(38);
  });
  it('a team in the bottom group after the split plays fewer', () => {
    expect(leagueSeasonLength("Ligat Ha'Al", 14, { position: 9, played: 27 })).toBe(33);
    expect(leagueSeasonLength("Ligat Ha'Al", 14, { position: 3, played: 27 })).toBe(36);
    // Before the split, a low position says nothing about the group yet.
    expect(leagueSeasonLength("Ligat Ha'Al", 14, { position: 9, played: 20 })).toBe(36);
  });
  it('falls back to a double round-robin of the table for unknown leagues', () => {
    expect(leagueSeasonLength('Some League', 10)).toBe(18);
    expect(leagueSeasonLength(null, 1)).toBeNull();
  });
});
