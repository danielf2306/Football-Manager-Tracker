import { describe, it, expect } from 'vitest';
import { matchGaps, screensFor } from './matchCoverage';

const full = {
  fm_team_stats: JSON.stringify({ us: { shots: 10, passesAttempted: 480 }, them: { shots: 2 } }),
  players: 16, rated: 16, with_minutes: 16, with_fm_stats: 16,
};

describe('matchGaps', () => {
  it('a match the plugin completed has none', () => {
    expect(matchGaps(full, { playerStatsInUse: true })).toEqual([]);
  });
  it('a screenshot upload lacks everything the report adds', () => {
    const ocr = { fm_team_stats: null, players: 14, rated: 14, with_minutes: 0, with_fm_stats: 0 };
    expect(matchGaps(ocr, { playerStatsInUse: false })).toEqual(['minutes', 'team_stats', 'advanced']);
    expect(screensFor(matchGaps(ocr, { playerStatsInUse: false }))).toEqual(['Player Stats (FM27) / Full-Time Report (FM26)', 'Full-Time Report', 'Advanced Stats tab']);
  });
  it('the Full-Time Report alone still lacks the Advanced Stats tab', () => {
    const ft = { ...full, fm_team_stats: { us: { shots: 10, passesCompleted: 400 }, them: {} } };
    expect(matchGaps(ft, { playerStatsInUse: false })).toEqual(['advanced']);
  });
  it('player stats count only once the season has some', () => {
    const noPs = { ...full, with_fm_stats: 0 };
    expect(matchGaps(noPs, { playerStatsInUse: false })).toEqual([]);
    expect(matchGaps(noPs, { playerStatsInUse: true })).toEqual(['player_stats']);
  });
  it('no ratings at all', () => {
    expect(matchGaps({ ...full, rated: 0 }, { playerStatsInUse: false })).toEqual(['ratings']);
  });
});
