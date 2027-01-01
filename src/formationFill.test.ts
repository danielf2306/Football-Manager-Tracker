import { describe, it, expect } from 'vitest';
import { formationFillPlan } from './formationFill';

const row = (id: number, manager: string | null, formation: string | null, date = '2027-01-01', inferred = 0) =>
  ({ id, match_date: date, opponent_manager: manager, opponent_formation: formation, manager_inferred: inferred });

describe('formationFillPlan', () => {
  it('gives a match the formation its manager used most', () => {
    const plan = formationFillPlan([
      row(1, 'R. Prosinečki', '4-3-3', '2027-01-01'),
      row(2, 'R. Prosinecki', '4-3-3', '2027-03-01'),
      row(3, 'R. Prosinečki', '4-2-3-1', '2027-05-01'),
      row(4, 'R. Prosinečki', null, '2027-09-12'),
    ]);
    expect(plan).toEqual([{ id: 4, formation: '4-3-3' }]);
  });

  it('takes the latest on a tie, never changes a stored one, and learns nothing from an inferred manager', () => {
    expect(formationFillPlan([
      row(1, 'A. B', '4-4-2', '2027-01-01'),
      row(2, 'A. B', '3-5-2', '2027-02-01'),
      row(3, 'A. B', '', '2027-03-01'),
    ])).toEqual([{ id: 3, formation: '3-5-2' }]);
    expect(formationFillPlan([row(1, 'C. D', '4-4-2', '2027-01-01', 1), row(2, 'C. D', null)])).toEqual([]);
    expect(formationFillPlan([row(1, null, '4-4-2'), row(2, null, null), row(3, 'E. F', null)])).toEqual([]);
  });
});
