import { describe, expect, it } from 'vitest';
import { normalizeSaveContracts, contractChanges, contractExpiringSoon, contractMessages, contractDate } from './saveContracts';

describe('save contracts', () => {
  const read = (date: string, rows: any[]) => normalizeSaveContracts({ date, rows })!;

  it('keeps only rows with an FM id and an end date', () => {
    const c = normalizeSaveContracts({ date: '2027-09-19', rows: [
      { fmId: 42058059, start: '2026-06-08', end: '2029-05-31', weeklyPounds: 12017, wage: '€727K p/a' },
      { fmId: 0, end: '2029-05-31' }, { fmId: 5, end: 'soon' }, { fmId: 42058059, end: '2030-05-31' },
    ] })!;
    expect(c.rows).toEqual([{ fmId: 42058059, start: '2026-06-08', end: '2029-05-31', weeklyPounds: 12017, wage: '€727K p/a' }]);
    expect(normalizeSaveContracts({ rows: [] })).toBeNull();
  });

  it('finds renewals and contracts entering their last six months, never on a first read', () => {
    const a = read('2027-09-19', [{ fmId: 1, end: '2029-05-31' }, { fmId: 2, end: '2028-06-30' }]);
    expect(contractChanges(null, a)).toEqual({ renewed: [], expiring: [] });
    const b = read('2028-01-10', [{ fmId: 1, end: '2031-05-31', wage: '€1M p/a' }, { fmId: 2, end: '2028-06-30' }]);
    const ch = contractChanges(a, b);
    expect(ch.renewed.map((r) => r.fmId)).toEqual([1]);
    expect(ch.expiring.map((r) => r.fmId)).toEqual([2]);
    expect(contractChanges(b, read('2028-02-10', [{ fmId: 2, end: '2028-06-30' }])).expiring).toEqual([]);
  });

  it('words the pushes', () => {
    expect(contractExpiringSoon('2028-06-30', '2028-01-10')).toBe(true);
    expect(contractExpiringSoon('2029-05-31', '2028-01-10')).toBe(false);
    expect(contractDate('2029-05-31')).toBe('31 May 2029');
    const m = contractMessages(9, { renewed: [{ fmId: 1, start: null, end: '2031-05-31', weeklyPounds: null, wage: '€1M p/a' }], expiring: [] }, () => 'Glazer', null);
    expect(m[0].title).toBe('✍️ Glazer signs a new contract');
    expect(m[0].body).toBe('Until 31 May 2031 · €1M p/a.');
    expect(m[0].category).toBe('contract');
  });
});
