import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { gunzipSync } from 'zlib';
import { parseBindingLines } from './pluginScreens';
import { parseScreenInjuries, planInjuries, injuryRecovered, currentInjuries, supersededInjuries, type StoredInjury, type ScreenInjury } from './pluginInjuries';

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
    const readSev = { ...read, severity: 3 };
    const result = planInjuries([open], [readSev], '2027-04-04');
    expect(result.updates).toHaveLength(1);
    expect(result.updates[0].severity).toBe(3);
  });
  it('over when he plays after it began, or a week past the return', () => {
    expect(injuryRecovered(open, ['2027-03-30', '2027-04-07'], '2027-04-07')).toBe('2027-04-07');
    expect(injuryRecovered(open, [], '2027-04-12')).toBeNull();
    expect(injuryRecovered(open, [], '2027-04-16')).toBe('2027-04-08');
  });
  it('a short estimate is over soon after it, not a week later', () => {
    const short: StoredInjury = { ...open, since: '2027-07-02', lastSeen: '2027-07-02', expected: '1 - 2 days', expectedReturn: '2027-07-03' };
    expect(injuryRecovered(short, [], '2027-07-05')).toBeNull();
    expect(injuryRecovered(short, [], '2027-07-06')).toBe('2027-07-03');
  });
  it('with no estimate it is over once two weeks pass without it on a list', () => {
    const bare: StoredInjury = { ...open, expected: null, expectedReturn: null, since: '2027-05-01', lastSeen: '2027-05-10' };
    expect(injuryRecovered(bare, [], '2027-05-24')).toBeNull();
    expect(injuryRecovered(bare, [], '2027-05-25')).toBe('2027-05-10');
    expect(injuryRecovered(bare, [], null)).toBeNull();
  });
  it("a player's newer injury ends his older one", () => {
    const older: StoredInjury = { ...open, id: 1, since: '2027-04-01' };
    const newer: StoredInjury = { ...open, id: 2, description: 'Flu', since: '2027-04-20' };
    const other: StoredInjury = { ...open, id: 3, fmId: 8 };
    expect([...supersededInjuries([older, newer, other])]).toEqual([[1, '2027-04-20']]);
  });
});

describe('currentInjuries — who is out now, not an injury history', () => {
  const row = (fmId: number, description: string, extra: Partial<ScreenInjury> = {}): ScreenInjury =>
    ({ fmId, name: `P${fmId}`, fullName: null, description, duration: null, expected: null, returnDays: null, severity: null, ...extra });
  it('keeps every row of the Medical Centre', () => {
    const list = parseScreenInjuries(dump('fm27-medical-centre'));
    expect(currentInjuries(list)).toHaveLength(4);
    expect(list.every((i) => i.marked)).toBe(true);
  });
  it('a read giving one player several injuries is a history: only rows with an estimate stay', () => {
    const read = [row(1, 'Flu'), row(1, 'A tight calf'), row(2, 'A cold'), row(3, 'A groin strain', { expected: '2 - 3 weeks', returnDays: 16 })];
    expect(currentInjuries(read).map((i) => i.fmId)).toEqual([3]);
  });
  it('a time missed that FM does not mark current is an injury that is over', () => {
    expect(currentInjuries([row(1, 'A sports hernia', { duration: '5 weeks' })])).toEqual([]);
    expect(currentInjuries([row(1, 'A sports hernia', { duration: '5 weeks', marked: true })])).toHaveLength(1);
  });
  it('a bare row is kept when nothing says it is a history', () => {
    expect(currentInjuries([row(1, 'A thigh strain'), row(2, 'Flu')])).toHaveLength(2);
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

import { normalizeSaveInjuries, planSaveInjuries, SAVE_INJURY_IN_MATCH } from './pluginInjuries';
describe('injuries from the save (FM Match Data 0.36.0, as the C# Injuries.ApplySave)', () => {
  const wire = {
    date: '2027-09-12', known: [42058059, 2000188095, 42029692],
    rows: [
      { fm_id: 42058059, name: 'Omri Glazer', since: '2027-08-12', back_from: '2027-09-18', back_by: '2027-10-04', in_match: false, severity: 3 },
      { fm_id: 2000188095, name: 'Idan Toklomati', since: '2027-09-05', back_from: '2027-09-22', back_by: '2027-10-04', in_match: true, severity: 3 },
      { fm_id: 0, name: 'Bad', back_from: '2027-09-22' },
    ],
  };
  const open = (o: Partial<StoredInjury>): StoredInjury => ({ id: 1, fmId: 0, description: '', since: null, expected: null, expectedReturn: null, duration: null, severity: null, ...o });

  it('keeps a screen-named injury, adds the rest under a placeholder, closes who the save names fit', () => {
    const got = normalizeSaveInjuries(wire)!;
    expect(got.rows.map((r) => r.fmId)).toEqual([42058059, 2000188095]);
    const plan = planSaveInjuries([
      open({ id: 1, fmId: 42058059, description: 'Shin splints', since: '2027-08-17' }),
      open({ id: 2, fmId: 42029692, description: 'A twisted ankle', since: '2027-09-01' }),
    ], got.rows, got.known);
    expect(plan.updates).toEqual([{ id: 1, expectedReturn: '2027-09-18', severity: 3 }]);
    expect(plan.adds.map((a) => [a.fmId, a.description, a.since, a.backFrom])).toEqual([[2000188095, SAVE_INJURY_IN_MATCH, '2027-09-05', '2027-09-22']]);
    expect(plan.recovered).toEqual([2]);
  });

  it('a screen then names the placeholder injury instead of opening a second', () => {
    const p = planInjuries([open({ id: 5, fmId: 2000188095, description: SAVE_INJURY_IN_MATCH, since: '2027-09-05', expectedReturn: '2027-09-22' })],
      [{ fmId: 2000188095, name: 'Toklomati', fullName: null, description: 'Moderately sprained ankle ligaments', duration: null, expected: '12 days - 4 weeks', returnDays: 10, severity: 3 }], '2027-09-13');
    expect(p.adds).toEqual([]);
    expect(p.updates[0]).toMatchObject({ id: 5, description: 'Moderately sprained ankle ligaments', expectedReturn: '2027-09-23' });
  });
});
