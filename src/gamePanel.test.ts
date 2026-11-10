import { describe, it, expect } from 'vitest';
import { preMatchPanel, gameToasts, stripEmoji, realWorldRows } from './gamePanel';
import { buildPreMatchReport, type Meeting } from './preMatchReport';
import { predictMatch } from './matchPrediction';

const m = (o: Partial<Meeting>): Meeting => ({
  id: 1, match_date: null, competition: "Ligat Ha'Al", venue: 'home', goals_for: 0, goals_against: 0,
  opponent_manager: null, opponent_formation: null, season_name: '2026/27', ...o,
});

const meetings = [
  m({ id: 1, match_date: '2026-08-20', venue: 'home', goals_for: 3, goals_against: 0, opponent_manager: 'Y. Abuksis', opponent_formation: '4-3-3' }),
  m({ id: 2, match_date: '2026-11-02', venue: 'away', goals_for: 1, goals_against: 2, opponent_formation: '4-4-2' }),
];

const report = buildPreMatchReport({
  meetings,
  players: [{ match_id: 1, name: 'Ratner', goals: 2, assists: 0, rating: 8.1 }],
  theirScorers: [{ name: 'Hugi', goals: 2 }],
  venue: 'home',
  theirRow: { position: 4, points: 30, played: 18 },
  ourRow: { position: 2, points: 36, played: 18 },
});
const prediction = predictMatch({ ours: [], theirRow: null, leagueRows: [], meetings, venue: 'home' });

describe('preMatchPanel', () => {
  it('lays out the forecast and every section the data has', () => {
    const panel = preMatchPanel({
      opponent: "Hapoel Be'er-Sheva", ourTeam: 'Maccabi Haifa', venue: 'home', report, prediction,
      milestones: [{ name: 'Ratner', text: '1 goal from 100' }],
    });
    expect(panel.title).toBe("Maccabi Haifa vs Hapoel Be'er-Sheva");
    expect(panel.forecast.win + panel.forecast.draw + panel.forecast.loss).toBe(100);
    expect(panel.sections.map((s) => s.title)).toEqual([
      'Head to head',
      'Their scorers vs you',
      'League table',
      'How they line up vs you',
      "Your best vs Hapoel Be'er-Sheva",
      'Milestones within reach',
    ]);
    const h2h = panel.sections[0].rows;
    expect(h2h[0]).toEqual({ text: 'Played 2 · W1 D0 L1', value: '4-2' });
    expect(h2h.find((r) => r.value === 'L 1-2')?.tone).toBe('neg');
    const table = panel.sections[2].rows;
    expect(table[1]).toEqual({ text: 'Maccabi Haifa: 2nd · 6 pts ahead', value: '36 pts', tone: 'pos' });
  });

  it('says so on a first meeting and skips what it has no data for', () => {
    const empty = buildPreMatchReport({ meetings: [], players: [], theirScorers: [], venue: 'away', theirRow: null, ourRow: null });
    const panel = preMatchPanel({ opponent: 'Bnei Sakhnin', ourTeam: 'Maccabi Haifa', venue: 'away', report: empty, prediction, milestones: [] });
    expect(panel.sections).toEqual([{ title: 'Head to head', rows: [{ text: 'First meeting with Bnei Sakhnin in this club spell', tone: 'muted' }] }]);
    expect(panel.subtitle).toBe('Away · FM Stats Tracker');
  });
});

describe('gameToasts', () => {
  it('keeps the moments, drops the bookkeeping, strips emoji and dedupes', () => {
    const out = gameToasts([
      { category: 'league_table_update', title: 'Table updated', body: 'You are 2nd' },
      { category: 'player_milestone', title: '🎯 Ratner — 100 goals!', body: 'His 100th for the club' },
      { category: 'player_milestone', title: '🎯 Ratner — 100 goals!', body: 'His 100th for the club' },
      { category: 'losing_streak', title: 'Three defeats in a row', body: '' },
      { category: 'win_streak', title: '', body: '5 wins in a row' },
    ]);
    expect(out).toEqual([
      { title: 'Ratner — 100 goals!', body: 'His 100th for the club', tone: 'gold' },
      { title: 'Three defeats in a row', body: '', tone: 'neg' },
      { title: '5 wins in a row', body: '', tone: 'pos' },
    ]);
  });

  it('caps the number of pop-ups', () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ category: 'hattrick', title: `Hat-trick ${i}`, body: '' }));
    expect(gameToasts(many)).toHaveLength(4);
  });

  it('stripEmoji leaves text alone', () => {
    expect(stripEmoji('🔥🔥 5 wins 👏🏽 in a row')).toBe('5 wins in a row');
    expect(stripEmoji("Be'er-Sheva 2-1")).toBe("Be'er-Sheva 2-1");
  });
});

describe('realWorldRows', () => {
  const real = {
    team_name: 'Maccabi Haifa', opponent: 'Hapoel Tel Aviv', played: 100, wins: 50, draws: 25, losses: 25,
    goals_for: 160, goals_against: 110, scope: 'all competitions', as_of: '2025-03', source_url: 'https://x.org', source_note: null,
  };
  it('shows the real record, its scope and real + FM', () => {
    expect(realWorldRows(real, { played: 3, wins: 2, draws: 0, losses: 1, goalsFor: 6, goalsAgainst: 2 })).toEqual([
      { text: 'Played 100 · W50 D25 L25', value: '160-110' },
      { text: 'all competitions · as of 2025-03', tone: 'muted' },
      { text: 'With your FM saves · Played 103 · W52 D25 L26', value: '166-112', tone: 'gold' },
    ]);
  });
  it('is empty without a record, and skips the total before any FM meeting', () => {
    expect(realWorldRows(null, null)).toEqual([]);
    expect(realWorldRows({ ...real, goals_for: null, scope: null, as_of: null }, { played: 0, wins: 0, draws: 0, losses: 0, goalsFor: 0, goalsAgainst: 0 }))
      .toEqual([{ text: 'Played 100 · W50 D25 L25', value: undefined }]);
  });
  it('comes first in the panel', () => {
    const panel = preMatchPanel({ opponent: 'Hapoel Tel Aviv', ourTeam: 'Maccabi Haifa', venue: 'home', report, prediction, milestones: [], realWorld: real, allSavesRecord: null });
    expect(panel.sections[0].title).toBe('Real world');
  });
});
