import { describe, it, expect } from 'vitest';
import { isTrophyWin, isTrophyRunnerUp, normTrophyResult } from './trophyResult';

describe('trophy results', () => {
  it('counts a win however it is capitalised', () => {
    expect(isTrophyWin('winner')).toBe(true);
    expect(isTrophyWin('Winner')).toBe(true);
    expect(isTrophyWin(' WINNERS ')).toBe(true);
    expect(isTrophyWin('position-1')).toBe(true);
  });
  it('does not count anything else as a win', () => {
    expect(isTrophyWin('runner-up')).toBe(false);
    expect(isTrophyWin('position-2')).toBe(false);
    expect(isTrophyWin(null)).toBe(false);
  });
  it('spots a runner-up', () => {
    expect(isTrophyRunnerUp('Runner-up')).toBe(true);
    expect(isTrophyRunnerUp('position-2')).toBe(true);
    expect(isTrophyRunnerUp('winner')).toBe(false);
  });
  it('normalises for label lookups', () => {
    expect(normTrophyResult('Semi-Final')).toBe('semi-final');
  });
});
