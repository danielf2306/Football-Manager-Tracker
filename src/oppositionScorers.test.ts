import { describe, it, expect } from 'vitest';
import { scorersAgainst, topScorersAgainst, goalsAgainstUs } from './oppositionScorers';

const rows = [
  { opponentKey: 'ferencvaros', scorer: 'Birmančević' },
  { opponentKey: 'ferencvaros', scorer: 'Birmancevic' },
  { opponentKey: 'ferencvaros', scorer: 'Birmančević' },
  { opponentKey: 'ferencvaros', scorer: 'Varga' },
  { opponentKey: 'ferencvaros', scorer: 'Abu Fani' },
  { opponentKey: 'ferencvaros', scorer: 'Zachariassen' },
  { opponentKey: 'ferencvaros', scorer: 'Zachariassen' },
  { opponentKey: 'vardar', scorer: 'Varga' },
  { opponentKey: 'ferencvaros', scorer: '  ' },
];

describe('scorersAgainst', () => {
  it('groups spellings that differ only by accents, shown as the commonest', () => {
    expect(scorersAgainst(rows, 'ferencvaros')).toEqual([
      { name: 'Birmančević', goals: 3 },
      { name: 'Zachariassen', goals: 2 },
      { name: 'Abu Fani', goals: 1 },
      { name: 'Varga', goals: 1 },
    ]);
  });
  it('top N for one club only', () => {
    expect(topScorersAgainst(rows, 'ferencvaros', 2).map((s) => s.name)).toEqual(['Birmančević', 'Zachariassen']);
    expect(topScorersAgainst(rows, 'vardar')).toEqual([{ name: 'Varga', goals: 1 }]);
    expect(topScorersAgainst(rows, 'nobody')).toEqual([]);
  });
});

describe('goalsAgainstUs', () => {
  it('counts one scorer for one club', () => {
    expect(goalsAgainstUs(rows, 'ferencvaros', 'BIRMANCEVIC')).toBe(3);
    expect(goalsAgainstUs(rows, 'vardar', 'Birmančević')).toBe(0);
  });
});
