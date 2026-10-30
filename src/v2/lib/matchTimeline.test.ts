import { describe, it, expect } from 'vitest';
import { matchTimeline } from './matchTimeline';

describe('matchTimeline', () => {
  const ours = [{ id: 1, minute: 22 }, { id: 2, minute: 16 }];
  const theirs = [{ id: 7, scorer_name: 'Birmančević', minute: 85, is_penalty: false }, { id: 8, scorer_name: 'Varga', minute: 16, is_penalty: true }];
  it('merges both sides by minute, ours first on a tie', () => {
    expect(matchTimeline(ours, theirs).map((x) => x.key)).toEqual(['us-2', 'them-8', 'us-1', 'them-7']);
  });
  it('puts a goal with no minute last, minute 0 sorts first, and copes with missing lists', () => {
    expect(matchTimeline([{ id: 3, minute: 0 }, { id: 4, minute: 50 }], null).map((x) => x.key)).toEqual(['us-3', 'us-4']);
    expect(matchTimeline([{ id: 5, minute: null }, { id: 6, minute: 10 }], null).map((x) => x.key)).toEqual(['us-6', 'us-5']);
    expect(matchTimeline(null, undefined)).toEqual([]);
  });
});
