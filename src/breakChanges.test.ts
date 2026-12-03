import { describe, expect, it } from 'vitest';
import { breakChangeFix, pastBreak } from './breakChanges';

describe('breakChangeFix', () => {
  it('moves a half-time change logged on the first half clock back to 45', () => {
    // Hapoel Petah Tikva: stored off 52' (52 min) / on 52' (38 min), the save 45 / 45.
    expect(breakChangeFix({ minutes_played: 52, sub_on_minute: null, sub_off_minute: 52 }, { sub_on_minute: null, sub_off_minute: 45 }))
      .toEqual({ sub_off_minute: 45, minutes_played: 45 });
    expect(breakChangeFix({ minutes_played: 38, sub_on_minute: 52, sub_off_minute: null }, { sub_on_minute: 45, sub_off_minute: null }))
      .toEqual({ sub_on_minute: 45, minutes_played: 45 });
  });

  it('moves a change before extra time back to 90', () => {
    // Ratnik: on at 96' stored (24 of 120), on at 90' in the save.
    expect(breakChangeFix({ minutes_played: 24, sub_on_minute: 96, sub_off_minute: null }, { sub_on_minute: 90, sub_off_minute: null }))
      .toEqual({ sub_on_minute: 90, minutes_played: 30 });
  });

  it('leaves a change during play alone', () => {
    expect(pastBreak(42, 32)).toBeNull();
    expect(pastBreak(70, 68)).toBeNull();
    expect(pastBreak(45, 45)).toBeNull();
    expect(pastBreak(66, 45)).toBeNull(); // too far past the break
    expect(breakChangeFix({ minutes_played: 90, sub_on_minute: null, sub_off_minute: null }, { sub_on_minute: null, sub_off_minute: null })).toBeNull();
  });
});
