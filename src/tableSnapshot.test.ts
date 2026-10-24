import { describe, it, expect } from 'vitest';
import { sameTableContent } from './tableSnapshot';

const stored = [
  { team_name: 'Maccabi Haifa', position: 1, matches_played: 27, points: 77, goals_for: 103, goals_against: 16 },
  { team_name: 'Hapoel Tel-Aviv', position: '2', matches_played: '27', points: '54', goals_for: 70, goals_against: 38 },
];
const incoming = [
  { team: 'Hapoel Tel-Aviv', position: 2, played: 27, points: 54, goalsFor: 70, goalsAgainst: 38 },
  { team: 'maccabi haifa', position: 1, played: 27, points: 77, goalsFor: 103, goalsAgainst: 16 },
];

describe('sameTableContent', () => {
  it('matches the same table in any order (and the DB\'s string numbers)', () => {
    expect(sameTableContent(stored, incoming)).toBe(true);
  });
  it('differs when a team is missing — a read without us must not count as unchanged', () => {
    expect(sameTableContent(stored.slice(1), incoming)).toBe(false);
  });
  it('differs when any number moved', () => {
    expect(sameTableContent(stored, [incoming[0], { ...incoming[1], points: 78 }])).toBe(false);
  });
});
