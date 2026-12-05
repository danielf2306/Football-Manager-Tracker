import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { gunzipSync } from 'zlib';
import { parseBindingLines } from './pluginScreens';
import { parseScreenInjuries, planInjuries, injuryRecovered, type StoredInjury } from './pluginInjuries';

const dump = (name: string) => parseBindingLines(gunzipSync(readFileSync(`plugin/FMMatchData.Tests/fixtures/${name}.txt.gz`)).toString('utf8'));

describe('parseScreenInjuries — the Medical Centre (as the C# ProfileParser)', () => {
  it('reads every injured row', () => {
    const list = parseScreenInjuries(dump('fm27-medical-centre'));
    expect(list).toHaveLength(4);
    const k = list.find((i) => i.fmId === 42083315)!;
    expect([k.name, k.description, k.duration, k.expected, k.returnDays]).toEqual(['Shareef Kayouf', 'A ruptured Achilles tendon', '5 months', '6 - 8 months', 187]);
    expect(list.some((i) => i.description === 'A torn PCL')).toBe(true);
  });
  it('finds none on a profile', () => {
    expect(parseScreenInjuries(dump('fm27-player-profile-dasa'))).toEqual([]);
  });
});

describe('planInjuries / injuryRecovered', () => {
  const open: StoredInjury = { id: 1, fmId: 7, description: 'A bruised ankle', since: '2027-04-01', expected: '1 week', expectedReturn: '2027-04-08', duration: null, severity: 1 };
  const read = { fmId: 7, name: 'Morais', fullName: null, description: 'A bruised ankle', duration: '3 days', expected: '4 - 6 days', returnDays: 5, severity: 1 };
  it('an open injury is updated, a new one added with its return date', () => {
    expect(planInjuries([open], [read], '2027-04-04').updates).toEqual([{ id: 1, expected: '4 - 6 days', expectedReturn: '2027-04-09', duration: '3 days', severity: 1 }]);
    expect(planInjuries([], [read], '2027-04-04').adds[0]).toMatchObject({ since: '2027-04-04', expectedReturn: '2027-04-09' });
  });
  it('a severity-only change triggers an update', () => {
    const readSevere = { ...read, severity: 5 };
    const plan = planInjuries([open], [readSevere], '2027-04-04');
    expect(plan.updates).toHaveLength(1);
    expect(plan.updates[0].severity).toBe(5);
  });
  it('no update when nothing changed', () => {
    const same = { ...read, duration: null, expected: '1 week', returnDays: null };
    expect(planInjuries([open], [same], null).updates).toHaveLength(0);
  });
  it('over when he plays after it began, or a week past the return', () => {
    expect(injuryRecovered(open, ['2027-03-30', '2027-04-07'], '2027-04-07')).toBe('2027-04-07');
    expect(injuryRecovered(open, [], '2027-04-12')).toBeNull();
    expect(injuryRecovered(open, [], '2027-04-16')).toBe('2027-04-08');
  });
});

import { injuryMessages } from './pluginInjuries';
describe('injuryMessages', () => {
  it('one push each for a few, one summary for many', () => {
    const one = injuryMessages(9, [{ name: 'Morais', description: 'A bruised ankle', expected: '4 - 6 days', playerName: 'Tiago Morais' }], null);
    expect(one[0]).toMatchObject({ category: 'injury', title: '🩹 Injured: Morais', body: 'A bruised ankle · out 4 - 6 days.', data: { playerName: 'Tiago Morais' } });
    const many = injuryMessages(9, ['A', 'B', 'C', 'D'].map((n) => ({ name: n, description: 'x', expected: null })), null);
    expect(many).toHaveLength(1);
    expect(many[0].body).toBe('A, B, C +1.');
  });
});
