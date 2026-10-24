import { describe, expect, it } from 'vitest';
import { seasonForDate, seasonNameSpan, type SeasonSpan } from './seasonForDate';

const seasons: SeasonSpan[] = [
  { id: 3, name: '2026/27', firstDate: '2026-07-09', lastDate: '2026-10-18' },
  { id: 2, name: '2025/26', firstDate: '2025-07-10', lastDate: '2026-05-23' },
  { id: 1, name: '2024/25', firstDate: '2024-08-24', lastDate: '2025-03-01' },
];

describe('seasonNameSpan', () => {
  it('reads split-year names', () => {
    expect(seasonNameSpan('2025/26')).toEqual({ from: '2025-07-01', to: '2026-06-30' });
    expect(seasonNameSpan('25/26 Season')).toEqual({ from: '2025-07-01', to: '2026-06-30' });
    expect(seasonNameSpan('2025-2026')).toEqual({ from: '2025-07-01', to: '2026-06-30' });
    expect(seasonNameSpan('99/00')).toEqual({ from: '1999-07-01', to: '2000-06-30' });
  });
  it('reads a single year as the calendar year', () => {
    expect(seasonNameSpan('Season 2027')).toEqual({ from: '2027-01-01', to: '2027-12-31' });
  });
  it('gives nothing for names without years', () => {
    expect(seasonNameSpan('First season')).toBeNull();
    expect(seasonNameSpan('2025/28')).toBeNull();
  });
});

describe('seasonForDate', () => {
  it('keeps the active season when the match has no date', () => {
    expect(seasonForDate(null, seasons, 3)).toEqual({ seasonId: 3, by: 'no_date' });
  });
  it("picks the season whose matches span the date", () => {
    expect(seasonForDate('2025-11-02', seasons, 3)).toEqual({ seasonId: 2, by: 'matches' });
    expect(seasonForDate('2024-08-24', seasons, 3)).toEqual({ seasonId: 1, by: 'matches' });
  });
  it('falls back to the season name outside the recorded matches', () => {
    // 2024/25's matches stop in March — an April match is still 2024/25.
    expect(seasonForDate('2025-04-12', seasons, 3)).toEqual({ seasonId: 1, by: 'name' });
    expect(seasonForDate('2026-11-01', seasons, 3)).toEqual({ seasonId: 3, by: 'name' });
  });
  it('a date after every match goes to the active season', () => {
    const unnamed = seasons.map((s) => ({ ...s, name: `Season ${s.id}` }));
    expect(seasonForDate('2026-12-01', unnamed, 3)).toEqual({ seasonId: 3, by: 'latest' });
    expect(seasonForDate('2026-07-01', [], 7)).toEqual({ seasonId: 7, by: 'latest' });
  });
  it('refuses a date it cannot place instead of using the active season', () => {
    const unnamed = seasons.map((s) => ({ ...s, name: `Season ${s.id}` }));
    expect(seasonForDate('2025-04-12', unnamed, 3).seasonId).toBeNull();
    expect(seasonForDate('2023-09-01', seasons, 3).seasonId).toBeNull();
  });
  it('lets the name settle overlapping match spans', () => {
    const overlap: SeasonSpan[] = [
      { id: 2, name: '2025/26', firstDate: '2025-07-10', lastDate: '2026-07-20' },
      { id: 3, name: '2026/27', firstDate: '2026-07-08', lastDate: '2026-09-01' },
    ];
    expect(seasonForDate('2026-07-15', overlap, 3)).toEqual({ seasonId: 3, by: 'name' });
    expect(seasonForDate('2026-07-15', overlap.map((s) => ({ ...s, name: 'x' })), 3).seasonId).toBeNull();
  });
});
