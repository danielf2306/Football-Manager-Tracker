import { describe, it, expect } from 'vitest';
import { planRealH2hSeed, combineRealAndFm, validateRealH2h, h2hKey, type RealH2h } from './realH2h';
import { REAL_H2H_SEED } from './realH2hSeed';

const key = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '');
const row = (o: Partial<RealH2h>): RealH2h => ({
  team_name: 'Maccabi Haifa', opponent: 'Hapoel Tel Aviv', played: 10, wins: 5, draws: 3, losses: 2,
  goals_for: 15, goals_against: 9, scope: 'all competitions', as_of: '2025-01', source_url: 'https://example.com', source_note: null, ...o,
});

describe('planRealH2hSeed', () => {
  it('inserts new pairs, refreshes changed seeded rows, never touches user edits', () => {
    const plan = planRealH2hSeed(
      [
        { ...row({ opponent: "Hapoel Be'er-Sheva", wins: 1 }), is_user_edited: 0 },
        { ...row({ opponent: 'Bnei Sakhnin' }), is_user_edited: 1 },
        { ...row({ opponent: 'Hapoel Haifa' }), is_user_edited: '0' },
      ],
      [
        row({ opponent: 'Hapoel Beer Sheva', wins: 2 }),
        row({ opponent: 'Bnei Sakhnin', wins: 9 }),
        row({ opponent: 'Hapoel Haifa' }),
        row({ opponent: 'Maccabi Netanya' }),
      ],
      key,
    );
    expect(plan.inserts.map((r) => r.opponent)).toEqual(['Maccabi Netanya']);
    expect(plan.updates.map((r) => r.opponent)).toEqual(['Hapoel Beer Sheva']);
  });

  it('compares numbers stored as strings (Postgres) as numbers', () => {
    const stored = { ...row({}), wins: '5' as unknown as number, is_user_edited: 0 };
    expect(planRealH2hSeed([stored], [row({})], key)).toEqual({ inserts: [], updates: [] });
  });
});

describe('combineRealAndFm', () => {
  const fm = { played: 3, wins: 2, draws: 0, losses: 1, goalsFor: 6, goalsAgainst: 2 };
  it('adds the FM meetings on top', () => {
    expect(combineRealAndFm(row({}), fm)).toEqual({ played: 13, wins: 7, draws: 3, losses: 3, goalsFor: 21, goalsAgainst: 11 });
  });
  it('drops goals the source never gave, and needs W/D/L', () => {
    expect(combineRealAndFm(row({ goals_for: null }), fm)?.goalsFor).toBeNull();
    expect(combineRealAndFm(row({ wins: null }), fm)).toBeNull();
  });
});

describe('validateRealH2h', () => {
  it('cleans an edit and works out played', () => {
    const v = validateRealH2h({ team_name: ' Maccabi Haifa ', opponent: 'Hapoel Tel Aviv', wins: '40', draws: 20, losses: 30, goals_for: '', source_url: 'https://x.org/a' });
    expect(v).toEqual({ ok: true, row: expect.objectContaining({ team_name: 'Maccabi Haifa', played: 90, wins: 40, goals_for: null, source_url: 'https://x.org/a' }) });
  });
  it('refuses what does not add up', () => {
    expect(validateRealH2h({ team_name: 'A', opponent: 'B', wins: 1, draws: 1, losses: 1, played: 4 })).toEqual({ ok: false, error: 'played (4) ≠ wins + draws + losses (3)' });
    expect(validateRealH2h({ team_name: 'A', opponent: 'B', wins: 1.5, draws: 1, losses: 1 }).ok).toBe(false);
    expect(validateRealH2h({ team_name: 'A', opponent: 'B', wins: 1, draws: 1, losses: 1, source_url: 'javascript:x' }).ok).toBe(false);
    expect(validateRealH2h({ opponent: 'B', wins: 1, draws: 1, losses: 1 }).ok).toBe(false);
  });
});

describe('REAL_H2H_SEED', () => {
  it('every row adds up and names its source', () => {
    for (const r of REAL_H2H_SEED) {
      expect(r.team_name).toBeTruthy();
      expect(r.source_url, r.opponent).toMatch(/^https?:\/\//);
      if (r.wins != null && r.draws != null && r.losses != null && r.played != null) {
        expect(r.wins + r.draws + r.losses, r.opponent).toBe(r.played);
      }
    }
  });
});

describe('h2hKey', () => {
  const ck = (s: string) => s.toLowerCase().replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim();
  it('drops a club prefix so FM and the web meet', () => {
    expect(h2hKey(ck, 'S.C. Ashdod')).toBe('ashdod');
    expect(h2hKey(ck, 'FC Ashdod')).toBe('ashdod');
    expect(h2hKey(ck, 'Hapoel Tel Aviv')).toBe('hapoel tel aviv');
    expect(h2hKey(ck, 'Maccabi Petach Tikva')).toBe(h2hKey(ck, 'Maccabi Petah Tikva'));
    expect(h2hKey(ck, 'Bnei Yehuda Tel Aviv')).toBe('bnei yehuda');
    expect(h2hKey(ck, 'Ironi Rishon LeZion')).toBe('hapoel rishon lezion');
  });
});
