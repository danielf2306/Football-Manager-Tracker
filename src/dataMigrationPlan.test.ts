import { describe, it, expect } from 'vitest';
import { planStadiumResync, pairsToRun } from './dataMigrationPlan';

const seed = [
  { name: 'Sammy Ofer Stadium', city: 'Haifa', country: 'Israel', capacity: 30858, team_name: 'Maccabi Haifa' },
  { name: 'Doha Stadium', city: 'Sakhnin', country: 'Israel', capacity: 8500, team_name: 'Bnei Sakhnin' },
  { name: 'Green Stadium', city: 'Nof HaGalil', country: 'Israel', capacity: 5200, team_name: null },
];
const row = (o: Partial<Record<string, unknown>>) => ({ name: '', city: null, country: null, capacity: null, team_name: null, is_user_edited: 0, ...o }) as any;

describe('planStadiumResync', () => {
  it('does nothing when every row already matches the seed', () => {
    const rows = seed.map((s) => row({ ...s, capacity: String(s.capacity) }));
    expect(planStadiumResync(rows, seed)).toEqual({ deletes: [], updates: [] });
  });
  it('finds a wrong-city twin to delete and stale metadata to update', () => {
    const rows = [
      row({ ...seed[0] }),
      row({ name: 'Doha Stadium', city: 'Haifa', country: 'Israel', capacity: 8500, team_name: 'Bnei Sakhnin' }),
      row({ ...seed[1], capacity: 5000 }),
      row({ ...seed[2], team_name: 'Hapoel Hadera' }),
    ];
    const plan = planStadiumResync(rows, seed);
    expect(plan.deletes.map((s) => s.name)).toEqual(['Doha Stadium']);
    expect(plan.updates.map((s) => s.name)).toEqual(['Doha Stadium', 'Green Stadium']);
  });
  it('leaves hand-edited rows alone', () => {
    const rows = [row({ ...seed[1], city: 'Haifa', is_user_edited: 1 }), row({ ...seed[2], capacity: 1, is_user_edited: '1' })];
    expect(planStadiumResync(rows, seed)).toEqual({ deletes: [], updates: [] });
  });
});

describe('pairsToRun', () => {
  const pairs = [['Liverpool (England)', 'Liverpool'], ['מכבי חיפה', 'Maccabi Haifa'], ['Same', 'Same']] as const;
  it('keeps only pairs whose old name is still stored', () => {
    expect(pairsToRun(pairs, new Set(['מכבי חיפה']))).toEqual([['מכבי חיפה', 'Maccabi Haifa']]);
    expect(pairsToRun(pairs, new Set())).toEqual([]);
  });
  it('runs every real pair when the lookup failed', () => {
    expect(pairsToRun(pairs, null)).toHaveLength(2);
  });
});
