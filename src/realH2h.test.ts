import { describe, it, expect } from 'vitest';
import { planRealH2hSeed, combineRealAndFm, validateRealH2h, h2hKey, pct3, sourceName, asOfLabel, realWorldCard, type RealH2h } from './realH2h';
import { REAL_H2H_SEED } from './realH2hSeed';

const key = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '');
const row = (o: Partial<RealH2h>): RealH2h => ({
  team_name: 'Maccabi Haifa', opponent: 'Hapoel Tel Aviv', played: 10, wins: 5, draws: 3, losses: 2,
  goals_for: 15, goals_against: 9, scope: 'all competitions', as_of: '2025-01', source_url: 'https://example.com', source_note: null, confidence: 'medium', ...o,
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
    expect(h2hKey(ck, 'Bnei Reineh')).toBe(h2hKey(ck, 'Maccabi Bnei Reineh'));
    expect(h2hKey(ck, 'Hapoel Ramat Gan Givatayim')).toBe(h2hKey(ck, 'Hapoel Ramat Gan'));
    expect(h2hKey(ck, 'Hapoel Nazareth Illit')).toBe(h2hKey(ck, 'Hapoel Nof HaGalil'));
  });
});

describe('the card', () => {
  it('pct3 always adds up to 100', () => {
    expect(pct3(75, 30, 41)).toEqual([51, 21, 28]);
    expect(pct3(84, 44, 46)).toEqual([48, 25, 27]);
    expect(pct3(1, 1, 1)).toEqual([34, 33, 33]);
    expect(pct3(0, 0, 0)).toEqual([0, 0, 0]);
  });
  it('names the source and the date', () => {
    expect(sourceName('https://sports.walla.co.il/item/3875156')).toBe('Walla');
    expect(sourceName('https://en.wikipedia.org/wiki/Haifa_derby')).toBe('Wikipedia');
    expect(sourceName('https://www.example.org/x')).toBe('example.org');
    expect(sourceName('not a url')).toBeNull();
    expect(asOfLabel('2026-11-06')).toBe('6 Nov 2026');
    expect(asOfLabel('2026-05')).toBe('May 2026');
    expect(asOfLabel('2022')).toBe('2022');
    expect(asOfLabel(null)).toBeNull();
  });
  it('builds the Netanya card from the mock-up', () => {
    const card = realWorldCard(
      row({ opponent: 'Maccabi Netanya', played: 146, wins: 75, draws: 30, losses: 41, goals_for: null, goals_against: null, scope: 'league only (top flight)', as_of: '2026-11-06', source_url: 'https://sports.walla.co.il/item/3875156' }),
      { played: 1, wins: 1, draws: 0, losses: 0, goalsFor: 3, goalsAgainst: 0 },
    );
    expect(card).toMatchObject({
      played: 146, pct: { w: 51, d: 21, l: 28 }, goals: null, scope: 'League only (top flight)', asOf: '6 Nov 2026', source: 'Walla',
      confidence: 'medium', delta: '+1 W', realWinPct: 51, fmWinPct: 100,
      combined: { played: 147, wins: 76, draws: 30, losses: 41, goals: null },
    });
  });
  it('marks the user\'s own figures, and has no FM part before any meeting', () => {
    const card = realWorldCard({ ...row({}), is_user_edited: 1 }, { played: 0, wins: 0, draws: 0, losses: 0, goalsFor: 0, goalsAgainst: 0 });
    expect(card?.confidence).toBe('user');
    expect(card?.fm).toBeNull();
    expect(card?.combined).toBeNull();
    expect(card?.fmWinPct).toBeNull();
    expect(realWorldCard(row({ wins: null }), null)).toBeNull();
  });
});
