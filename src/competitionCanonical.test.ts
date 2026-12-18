import { describe, it, expect } from 'vitest';
import { canonicalCompetition } from './competitionNames';

describe('canonicalCompetition', () => {
  it('files a name spelt with another case under the app\'s', () => {
    expect(canonicalCompetition("Ligat ha'Al")).toBe("Ligat Ha'Al");
    expect(canonicalCompetition("LIGAT HA'AL")).toBe("Ligat Ha'Al");
    expect(canonicalCompetition('state cup')).toBe('State Cup');
    expect(canonicalCompetition('gvia hamedina')).toBe('State Cup');
  });
  it('uses the known names, and leaves anything else alone', () => {
    expect(canonicalCompetition('premier league', ['Premier League'])).toBe('Premier League');
    expect(canonicalCompetition('Ligat TOTO Winner')).toBe("Ligat Ha'Al");
    expect(canonicalCompetition('Friendly')).toBe('Friendly');
    expect(canonicalCompetition("Ligat Ha'Al")).toBe("Ligat Ha'Al");
  });
});
