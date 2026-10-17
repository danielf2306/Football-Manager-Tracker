import { describe, it, expect } from 'vitest';
import { per90, summarizeMinutes } from './minutesStats';

describe('per90', () => {
  it('scales a count to 90 minutes', () => {
    expect(per90(3, 270)).toBe(1);
    expect(per90(2, 135)).toBe(1.33);
  });
  it('is null below one full match of minutes', () => {
    expect(per90(1, 19)).toBeNull();
    expect(per90(0, 0)).toBeNull();
  });
});

describe('summarizeMinutes', () => {
  it('is null when no match carries minutes (screenshot-only player)', () => {
    expect(summarizeMinutes([{ goals: 2, minutes_played: null }, { goals: 1 }])).toBeNull();
  });

  it('counts starts, sub apps and rates over plugin matches only', () => {
    const s = summarizeMinutes([
      { minutes_played: 90, started: 1, goals: 2, assists: 0 },
      { minutes_played: 28, started: 0, goals: 1, assists: 1 },
      { minutes_played: 62, started: true, goals: 0, assists: 1 },
      // OCR match: its goal must not be divided by plugin minutes.
      { minutes_played: null, goals: 3, assists: 0 },
    ])!;
    expect(s.minutes).toBe(180);
    expect(s.matchesWithMinutes).toBe(3);
    expect(s.starts).toBe(2);
    expect(s.subApps).toBe(1);
    expect(s.goalsPer90).toBe(1.5);
    expect(s.assistsPer90).toBe(1);
    expect(s.contributionsPer90).toBe(2.5);
    expect(s.minutesPerGoal).toBe(60);
  });

  it('withholds rates for a cameo', () => {
    const s = summarizeMinutes([{ minutes_played: 12, started: 0, goals: 1 }])!;
    expect(s.minutes).toBe(12);
    expect(s.goalsPer90).toBeNull();
    expect(s.minutesPerGoal).toBeNull();
  });
});
