import { describe, it, expect } from 'vitest';
import { seasonPlayerFinances } from './transferFinances';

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
