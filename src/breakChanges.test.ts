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

  it('gives a player who left with nobody coming on the save\'s off minute (Morais, Tiberias 4-2)', () => {
    expect(breakChangeFix(
      { minutes_played: 45, sub_on_minute: 45, sub_off_minute: null, red_cards: 0 },
      { sub_on_minute: 45, sub_off_minute: 77, minutes_played: 32 },
    )).toEqual({ sub_off_minute: 77, minutes_played: 32 });
    // A starter too.
    expect(breakChangeFix(
      { minutes_played: 90, sub_on_minute: null, sub_off_minute: null },
      { sub_on_minute: null, sub_off_minute: 80, minutes_played: 80 },
    )).toEqual({ sub_off_minute: 80, minutes_played: 80 });
    // A red, another on minute, or no save minutes: left alone.
    expect(breakChangeFix({ minutes_played: 45, sub_on_minute: 45, sub_off_minute: null, red_cards: 1 }, { sub_on_minute: 45, sub_off_minute: 77, minutes_played: 32 })).toBeNull();
    expect(breakChangeFix({ minutes_played: 20, sub_on_minute: 70, sub_off_minute: null }, { sub_on_minute: 45, sub_off_minute: 77, minutes_played: 32 })).toBeNull();
    expect(breakChangeFix({ minutes_played: 45, sub_on_minute: 45, sub_off_minute: null }, { sub_on_minute: 45, sub_off_minute: 77 })).toBeNull();
  });
});
