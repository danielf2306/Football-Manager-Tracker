import { describe, it, expect } from 'vitest';
import {
  parseBands,
  isValidFormation,
  buildFormation,
  slotsFor,
  pickXI,
  avgOf,
  swapRank,
  APP_GATE,
  type XIPlayer,
} from './bestXI';

/* small factory so tests read clearly */
let seq = 0;
const P = (over: Partial<XIPlayer> & { name: string }): XIPlayer => ({
  pos: null,
  pos2: [],
  apps: 0,
  rating: 7,
  shirt: ++seq,
  goals: 0,
  assists: 0,
  youth: false,
  ...over,
});

describe('parseBands', () => {
  it('splits a custom string into outfield bands', () => {
    expect(parseBands('3-4-1-2')).toEqual([3, 4, 1, 2]);
  });
  it('tolerates other separators and drops zeros/junk', () => {
    expect(parseBands('4 / 3 / 3')).toEqual([4, 3, 3]);
    expect(parseBands('abc')).toEqual([]);
  });
});

describe('isValidFormation', () => {
  it('accepts ≥2 bands summing to 10 (GK excluded)', () => {
    expect(isValidFormation('4-3-3')).toBe(true);
    expect(isValidFormation('4-2-3-1')).toBe(true);
    expect(isValidFormation('3-4-1-2')).toBe(true);
  });
  it('rejects wrong totals or a single band', () => {
    expect(isValidFormation('4-4-3')).toBe(false); // sums to 11
    expect(isValidFormation('4-3-2')).toBe(false); // sums to 9
    expect(isValidFormation('10')).toBe(false); // single band
    expect(isValidFormation('')).toBe(false);
  });
});

describe('buildFormation', () => {
  it('adds GK automatically and seats 11 slots', () => {
    const slots = buildFormation(parseBands('3-4-1-2'));
    expect(slots).toHaveLength(11);
    expect(slots[0]).toMatchObject({ role: 'GK', line: 'GK' });
    expect(slots.filter((s) => s.line === 'DEF')).toHaveLength(3);
    expect(slots.filter((s) => s.line === 'ATT')).toHaveLength(2);
    // every band between first and last is midfield → 4 + 1 = 5
    expect(slots.filter((s) => s.line === 'MID')).toHaveLength(5);
  });
  it('gives contiguous indices', () => {
    const slots = buildFormation(parseBands('4-4-2'));
    expect(slots.map((s) => s.idx)).toEqual([...Array(11).keys()]);
  });
});

describe('slotsFor presets', () => {
  it('maps preset roles to the right lines', () => {
    const slots = slotsFor('4-3-3');
    expect(slots).toHaveLength(11);
    expect(slots.filter((s) => s.line === 'GK')).toHaveLength(1);
    expect(slots.filter((s) => s.line === 'DEF')).toHaveLength(4);
    expect(slots.filter((s) => s.line === 'MID')).toHaveLength(3);
    expect(slots.filter((s) => s.line === 'ATT')).toHaveLength(3);
  });
});

describe('pickXI', () => {
  it('seats every player in his primary role when possible', () => {
    const squad: XIPlayer[] = [
      P({ name: 'Keeper', pos: 'GK', apps: 30 }),
      P({ name: 'LeftBack', pos: 'LB', apps: 30 }),
      P({ name: 'CB1', pos: 'CB', apps: 30 }),
      P({ name: 'CB2', pos: 'CB', apps: 30 }),
      P({ name: 'RightBack', pos: 'RB', apps: 30 }),
      P({ name: 'Holder', pos: 'CDM', apps: 30 }),
      P({ name: 'Mid', pos: 'CM', apps: 30 }),
      P({ name: 'Ten', pos: 'CAM', apps: 30 }),
      P({ name: 'LeftW', pos: 'LW', apps: 30 }),
      P({ name: 'Striker', pos: 'ST', apps: 30 }),
      P({ name: 'RightW', pos: 'RW', apps: 30 }),
    ];
    const xi = pickXI('4-3-3', squad);
    expect(xi.every((s) => s.player)).toBe(true);
    for (const s of xi) expect(s.player!.pos).toBe(s.role);
  });

  it('uses a secondary position to fill a role the formation lacks', () => {
    // 4-2-3-1 has no RW slot; the RW should be seated at RM via his secondary.
    const squad: XIPlayer[] = [
      P({ name: 'GK', pos: 'GK', apps: 30 }),
      P({ name: 'LB', pos: 'LB', apps: 30 }),
      P({ name: 'CBa', pos: 'CB', apps: 30 }),
      P({ name: 'CBb', pos: 'CB', apps: 30 }),
      P({ name: 'RB', pos: 'RB', apps: 30 }),
      P({ name: 'DM1', pos: 'CDM', apps: 30 }),
      P({ name: 'DM2', pos: 'CDM', apps: 30 }),
      P({ name: 'LM', pos: 'LM', apps: 30 }),
      P({ name: 'CAM', pos: 'CAM', apps: 30 }),
      P({ name: 'WingerR', pos: 'RW', pos2: ['RM'], apps: 30, rating: 7.8 }),
      P({ name: 'ST', pos: 'ST', apps: 30 }),
    ];
    const xi = pickXI('4-2-3-1', squad);
    const rm = xi.find((s) => s.role === 'RM');
    expect(rm?.player?.name).toBe('WingerR');
  });

  it('prefers a proven regular in his secondary role over a low-apps youth in his primary', () => {
    // Two candidates for the lone RM slot: a regular CM (secondary RM) and a
    // youth RM (primary) with few apps. The regular must win.
    const squad: XIPlayer[] = [
      P({ name: 'GK', pos: 'GK', apps: 30 }),
      P({ name: 'LB', pos: 'LB', apps: 30 }),
      P({ name: 'CBa', pos: 'CB', apps: 30 }),
      P({ name: 'CBb', pos: 'CB', apps: 30 }),
      P({ name: 'RB', pos: 'RB', apps: 30 }),
      P({ name: 'DM1', pos: 'CDM', apps: 30 }),
      P({ name: 'DM2', pos: 'CDM', apps: 30 }),
      P({ name: 'LM', pos: 'LM', apps: 30 }),
      P({ name: 'CAM', pos: 'CAM', apps: 30 }),
      P({ name: 'ST', pos: 'ST', apps: 30 }),
      P({ name: 'RegularCM', pos: 'CM', pos2: ['RM'], apps: 28, rating: 7.1 }),
      P({ name: 'YouthRM', pos: 'RM', apps: 2, rating: 7.9, youth: true }),
    ];
    const xi = pickXI('4-2-3-1', squad);
    const rm = xi.find((s) => s.role === 'RM');
    expect(rm?.player?.name).toBe('RegularCM');
    expect(xi.some((s) => s.player?.name === 'YouthRM')).toBe(false);
  });

  it('fills any leftover slot with the best remaining player', () => {
    // Only 11 players, but several share a position — gaps must still be filled.
    const squad: XIPlayer[] = [
      P({ name: 'GK', pos: 'GK', apps: 30 }),
      ...Array.from({ length: 10 }, (_, i) => P({ name: `Mid${i}`, pos: 'CM', apps: 30, rating: 6.5 + i * 0.1 })),
    ];
    const xi = pickXI('4-3-3', squad);
    expect(xi.filter((s) => s.player)).toHaveLength(11);
  });

  it('returns a stable seated eleven for the bundled-style squad shape', () => {
    const squad: XIPlayer[] = [
      P({ name: 'GK', pos: 'GK', apps: 27, rating: 6.95 }),
      P({ name: 'LB', pos: 'LB', apps: 29, rating: 7.21 }),
      P({ name: 'CB1', pos: 'CB', apps: 32, rating: 7.02 }),
      P({ name: 'CB2', pos: 'CB', apps: 27, rating: 7.17 }),
      P({ name: 'RB', pos: 'RB', apps: 31, rating: 7.53 }),
      P({ name: 'DM', pos: 'CDM', apps: 27, rating: 6.94 }),
      P({ name: 'CM', pos: 'CM', apps: 24, rating: 6.99 }),
      P({ name: 'CAM', pos: 'CAM', apps: 31, rating: 7.47 }),
      P({ name: 'LW', pos: 'LW', apps: 29, rating: 7.5 }),
      P({ name: 'ST', pos: 'ST', apps: 28, rating: 7.12 }),
      P({ name: 'RW', pos: 'RW', apps: 30, rating: 7.69 }),
    ];
    const xi = pickXI('4-3-3', squad);
    expect(xi.filter((s) => s.player)).toHaveLength(11);
    expect(avgOf(xi)).toBe('7.24'); // mean of the eleven ratings
  });
});

describe('avgOf', () => {
  it('averages seated players to 2 dp', () => {
    const slots = slotsFor('4-3-3');
    slots[0].player = P({ name: 'a', rating: 7 });
    slots[1].player = P({ name: 'b', rating: 8 });
    expect(avgOf(slots)).toBe('7.50');
  });
  it('returns an em-dash when nobody is seated', () => {
    expect(avgOf(slotsFor('4-3-3'))).toBe('—');
  });
});

describe('swapRank', () => {
  const slot = { role: 'RM', line: 'MID' as const };
  it('ranks natural < secondary < cover < excluded', () => {
    expect(swapRank(P({ name: 'n', pos: 'RM' }), slot)).toBe(0);
    expect(swapRank(P({ name: 's', pos: 'CM', pos2: ['RM'] }), slot)).toBe(1);
    expect(swapRank(P({ name: 'c', pos: 'CDM' }), slot)).toBe(2); // same line, different role
    expect(swapRank(P({ name: 'x', pos: 'ST' }), slot)).toBe(3); // attacker, can't cover
  });
  it('treats APP_GATE as the regular boundary', () => {
    expect(APP_GATE).toBe(10);
  });
});
