import { describe, it, expect } from 'vitest';
import { matchMotm } from './matchMotm';

const xi = (best = 7.9) => [
  { name: 'Tzur', rating: best }, ...Array.from({ length: 10 }, (_, i) => ({ name: `P${i}`, rating: 6.5 + i / 20 })),
];

describe('matchMotm', () => {
  it("takes FM's own Player of the Match when he is ours", () => {
    expect(matchMotm({ has_advanced_stats: 0, fm_potm: 'P. Saba', fm_potm_rating: 8.1 }, [...xi(), { name: 'Saba', rating: 7.4 }]))
      .toEqual({ name: 'Saba', rating: 8.1 });
  });
  it('a whistle-recorded match with the XI rated later still gets a star', () => {
    expect(matchMotm({ has_advanced_stats: 0 }, xi())).toEqual({ name: 'Tzur', rating: 7.9 });
  });
  it('a basic upload (scorers at a flat 7) gets none', () => {
    expect(matchMotm({ has_advanced_stats: 0 }, [{ name: 'A', rating: 7 }, { name: 'B', rating: 7 }])).toBeNull();
  });
  it("FM's choice from the other side falls back to our best", () => {
    expect(matchMotm({ has_advanced_stats: 1, fm_potm: 'J. Opponent', fm_potm_rating: 8.5 }, xi(7.6))).toEqual({ name: 'Tzur', rating: 7.6 });
  });
});
