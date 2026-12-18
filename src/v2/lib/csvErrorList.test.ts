import { describe, expect, it } from 'vitest';
import { csvErrorList, CSV_ERRORS_SHOWN } from './csvErrorList';

describe('csvErrorList', () => {
  it('gives one line per bad cell, with the row, field, value and reason', () => {
    const out = csvErrorList([
      { row: 3, field: 'goals_for', value: '', reason: 'is blank' },
      { row: 3, field: 'goals_against', value: '', reason: 'is blank' },
      { row: 5, field: 'goals_for', value: 'x', reason: 'is not a whole number' },
    ]);
    expect(out.message).toBe('Nothing was imported — 2 rows have an invalid score');
    expect(out.items).toEqual([
      'Row 3 · goals_for is blank',
      'Row 3 · goals_against is blank',
      'Row 5 · goals_for "x" is not a whole number',
    ]);
    expect(out.footer).toBe('Fix the file and import it again.');
  });

  it('says "1 row has" for a single row', () => {
    expect(csvErrorList([{ row: 2, field: 'goals_for', value: '-1', reason: 'is negative' }]).message)
      .toBe('Nothing was imported — 1 row has an invalid score');
  });

  it('counts the lines it leaves out', () => {
    const errors = Array.from({ length: CSV_ERRORS_SHOWN + 3 }, (_, i) => ({
      row: i + 2, field: 'goals_for', value: 'x', reason: 'is not a whole number',
    }));
    const out = csvErrorList(errors);
    expect(out.items).toHaveLength(CSV_ERRORS_SHOWN + 1);
    expect(out.items[CSV_ERRORS_SHOWN]).toBe('…and 3 more');
  });
});
