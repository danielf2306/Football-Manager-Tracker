import { describe, it, expect } from 'vitest';
import { managerFillPlan, managerFromMeetings, type ManagerFillRow } from './managerFill';

const key = (n: string | null) => (n ?? '').toLowerCase().replace(/[^a-z]/g, '');
const row = (id: number, opponent: string, match_date: string | null, opponent_manager: string | null, season_id = 1): ManagerFillRow =>
  ({ id, season_id, opponent, match_date, opponent_manager });

describe('managerFillPlan', () => {
  it('fills a match from the other meetings with the club', () => {
    const rows = [
      row(1, 'Hapoel Ramat Gan', '2026-09-01', 'E. Tal'),
      row(2, 'Hapoel Ramat-Gan', '2027-01-23', null),
      row(3, 'Hapoel Ramat Gan', '2027-03-10', 'E. Tal'),
    ];
    expect(managerFillPlan(rows, key)).toEqual([{ id: 2, manager: 'E. Tal' }]);
  });

  it('takes the one meeting there is, before or after', () => {
    expect(managerFromMeetings(row(2, 'X', '2027-01-23', null), [row(1, 'X', '2026-09-01', 'A. One')])).toBe('A. One');
    expect(managerFromMeetings(row(2, 'X', '2027-01-23', null), [row(3, 'X', '2027-03-01', 'B. Two')])).toBe('B. Two');
  });

  it('uses the nearest meetings, not an older manager', () => {
    const meetings = [row(1, 'X', '2026-08-01', 'A. One'), row(3, 'X', '2026-12-01', 'B. Two'), row(4, 'X', '2027-04-01', 'B. Two')];
    expect(managerFromMeetings(row(2, 'X', '2027-01-23', null), meetings)).toBe('B. Two');
  });

  it('leaves it empty when the manager changed between the meetings around it', () => {
    const meetings = [row(1, 'X', '2026-09-01', 'A. One'), row(3, 'X', '2027-03-01', 'B. Two')];
    expect(managerFromMeetings(row(2, 'X', '2027-01-23', null), meetings)).toBeNull();
  });

  it('counts one man spelt two ways as one', () => {
    const meetings = [row(1, 'X', '2026-09-01', 'I. Stimac'), row(3, 'X', '2027-03-01', 'I. Štimac')];
    expect(managerFromMeetings(row(2, 'X', '2027-01-23', null), meetings)).toBe('I. Stimac');
  });

  it('an undated match only when the season names one man', () => {
    expect(managerFromMeetings(row(2, 'X', null, null), [row(1, 'X', '2026-09-01', 'A. One'), row(3, 'X', '2027-03-01', 'A. One')])).toBe('A. One');
    expect(managerFromMeetings(row(2, 'X', null, null), [row(1, 'X', '2026-09-01', 'A. One'), row(3, 'X', '2027-03-01', 'B. Two')])).toBeNull();
  });

  it('never crosses seasons or clubs, and never changes a stored name', () => {
    const rows = [
      row(1, 'X', '2026-09-01', 'A. One', 1),
      row(2, 'X', '2027-09-01', null, 2),
      row(3, 'Y', '2026-10-01', null, 1),
      row(4, 'X', '2026-11-01', 'C. Three', 1),
    ];
    expect(managerFillPlan(rows, key)).toEqual([]);
  });

  it('an inferred name never feeds another match, and follows the meetings around it', () => {
    const inferred = { ...row(2, 'X', '2027-01-23', 'A. One'), manager_inferred: 1 };
    expect(managerFillPlan([inferred, row(3, 'X', '2027-03-01', null)], key)).toEqual([]);
    expect(managerFillPlan([row(1, 'X', '2026-09-01', 'B. Two'), inferred], key)).toEqual([{ id: 2, manager: 'B. Two' }]);
    expect(managerFillPlan([row(1, 'X', '2026-09-01', 'A. One'), inferred], key)).toEqual([]);
  });
});
