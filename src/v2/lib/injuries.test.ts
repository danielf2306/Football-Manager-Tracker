import { describe, it, expect } from 'vitest';
import { dayLabel, returnLabel, injurySubline, injuryLookup, type Injury } from './injuries';

const inj = (o: Partial<Injury>): Injury => ({ id: 1, fmId: 7, playerId: 3, name: 'Morais', playerName: 'Tiago Morais', description: 'A bruised ankle', since: '2027-04-04', expected: '4 - 6 days', expectedReturn: '2027-04-09', duration: null, severity: 1, recovered: null, ...o });

describe('injuries (Squad tab)', () => {
  it('labels', () => {
    expect(dayLabel('2027-04-09')).toBe('9 Apr');
    expect(returnLabel(inj({}))).toBe('back ~9 Apr');
    expect(returnLabel(inj({ expectedReturn: null }))).toBe('4 - 6 days');
    expect(injurySubline(inj({}))).toBe('A bruised ankle · since 4 Apr');
  });
  it('finds a player by id, else FM id', () => {
    const find = injuryLookup([inj({}), inj({ id: 2, playerId: null, fmId: 99 })]);
    expect(find({ id: 3 })?.id).toBe(1);
    expect(find({ id: 50, fm_id: 99 })?.id).toBe(2);
    expect(find({ id: 50, fm_id: 1 })).toBeNull();
  });
});
