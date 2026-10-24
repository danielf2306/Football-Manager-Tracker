import { describe, it, expect } from 'vitest';
import { alignFeeders } from './bracketFeeders';

const tie = (home: string | null, away: string | null, winner: string | null = null) => ({ home_team: home, away_team: away, winner_team: winner });

describe('alignFeeders', () => {
  const playoff = [
    tie('Juventus', 'SL Benfica', 'SL Benfica'),
    tie('Lille', 'Olympiacos', 'Lille'),
    tie('Chelsea', 'Atlético', 'Atlético'),
    tie('Real Madrid', 'Manchester City', 'Manchester City'),
  ];
  const r16 = [
    tie('Lille', 'Bayern Munich'),
    tie('Barcelona', 'Liverpool'),
    tie('Manchester City', 'Arsenal'),
    tie('Atlético', 'Inter'),
    tie('Benfica', 'Napoli'),
  ];

  it('puts each playoff tie beside the R16 tie its winner reached', () => {
    const { slots, linked } = alignFeeders(playoff, r16, 5);
    expect(slots.map((s) => s?.winner_team ?? null)).toEqual(['Lille', 'SL Benfica', 'Manchester City', 'Atlético', null]);
    // Benfica's name differs ("SL Benfica" vs "Benfica") → no link, parked in a free row.
    expect(linked).toEqual([true, false, true, true, false]);
  });

  it('follows either club while the playoff is unplayed', () => {
    const { slots, linked } = alignFeeders([tie('Chelsea', 'Atlético')], r16, 5);
    expect(slots[3]?.home_team).toBe('Chelsea');
    expect(linked[3]).toBe(true);
  });

  it('keeps the order and links every row before the R16 draw', () => {
    const { slots, linked } = alignFeeders(playoff, [], 8);
    expect(slots.slice(0, 4).map((s) => s?.home_team)).toEqual(['Juventus', 'Lille', 'Chelsea', 'Real Madrid']);
    expect(linked.slice(0, 4)).toEqual([true, true, true, true]);
  });
});
