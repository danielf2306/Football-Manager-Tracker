import { describe, it, expect } from 'vitest';
import { seasonPlayerFinances, transferBelongsToSave, type SaveScope } from './transferFinances';

describe('seasonPlayerFinances', () => {
  it('counts only the season\'s own rows', () => {
    const f = seasonPlayerFinances([
      { playerId: 1, type: 'Sold', fee: 730_000 },        // Bataille → Partizan
      { playerId: 2, type: 'Loan Out', fee: 0 },          // Arazi, out on loan for nothing
      { playerId: 3, type: 'Bought', fee: 500_000 },
      { playerId: 4, type: 'Free', fee: 0 },
      { playerId: 5, type: 'Released', fee: 0 },
    ]);
    expect(f[1]).toEqual({ spent: 0, received: 730_000, net: 730_000 });
    expect(f[3]).toEqual({ spent: 500_000, received: 0, net: -500_000 });
    // No fee this season → no badge, whatever he cost or fetched in another save.
    expect(f[2]).toBeUndefined();
    expect(f[4]).toBeUndefined();
    expect(f[5]).toBeUndefined();
  });

  it('adds up a player bought and sold in the same season', () => {
    expect(seasonPlayerFinances([
      { playerId: 9, type: 'Bought', fee: 1_000_000 },
      { playerId: 9, type: 'Sold', fee: 2_500_000 },
    ])[9]).toEqual({ spent: 1_000_000, received: 2_500_000, net: 1_500_000 });
  });
});

describe('transferBelongsToSave', () => {
  const here: SaveScope = { saveId: 9, seasonIds: new Set([40, 41]), elsewhere: true };
  it('keeps the save\'s own rows and drops another save\'s', () => {
    expect(transferBelongsToSave({ save_id: 9, season_id: 40 }, here)).toBe(true);
    expect(transferBelongsToSave({ save_id: 1, season_id: 7 }, here)).toBe(false);   // Arazi's €35M sale in the other career
    expect(transferBelongsToSave({ save_id: 9 }, here)).toBe(true);
  });
  it('places a save-less row by its season', () => {
    expect(transferBelongsToSave({ save_id: null, season_id: 41 }, here)).toBe(true);
    expect(transferBelongsToSave({ save_id: null, season_id: 7 }, here)).toBe(false);
  });
  it('shows a row with neither only for a player of this save alone', () => {
    expect(transferBelongsToSave({ save_id: null, season_id: null }, here)).toBe(false);
    expect(transferBelongsToSave({}, { ...here, elsewhere: false })).toBe(true);
  });
});
