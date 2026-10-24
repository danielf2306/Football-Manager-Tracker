import { describe, it, expect } from 'vitest';
import { alignFeeders, alignCupRound } from './bracketFeeders';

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

describe('alignCupRound', () => {
  const r32 = [
    tie('Bnei Reineh', 'Maccabi Jaffa', 'Bnei Reineh'),
    tie('Hapoel Acre', 'Maccabi Haifa', 'Maccabi Haifa'),
    tie('Kiryat-Shmona', 'Hapoel Nof HaGalil', 'Kiryat-Shmona'),
    tie('FC Sderot', 'Hapoel Haifa', 'Hapoel Haifa'),
  ];
  it('puts both feeders of a next-round tie in its two rows, home club first', () => {
    const r16 = [tie('Kiryat-Shmona', 'Maccabi Haifa'), tie('Hapoel Haifa', 'Bnei Reineh')];
    const { slots, linked } = alignCupRound(r32, r16, 4);
    expect(slots.map((s) => s?.winner_team)).toEqual(['Kiryat-Shmona', 'Maccabi Haifa', 'Hapoel Haifa', 'Bnei Reineh']);
    expect(linked).toEqual([true, true, true, true]);
  });
  it('leaves a tie with no next-round match unlinked in a free row', () => {
    const { slots, linked } = alignCupRound(r32, [tie('Maccabi Haifa', 'Hapoel Haifa')], 4);
    expect(slots.slice(0, 2).map((s) => s?.winner_team)).toEqual(['Maccabi Haifa', 'Hapoel Haifa']);
    expect(linked).toEqual([true, true, false, false]);
    expect(slots.slice(2).map((s) => s?.winner_team)).toEqual(['Bnei Reineh', 'Kiryat-Shmona']);
  });
  it('keeps the screen order before the next draw', () => {
    const { slots, linked } = alignCupRound(r32, [], 16);
    expect(slots.slice(0, 4)).toEqual(r32);
    expect(linked.slice(0, 4)).toEqual([true, true, true, true]);
  });
});
