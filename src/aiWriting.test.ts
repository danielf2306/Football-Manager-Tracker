import { describe, it, expect } from 'vitest';
import { scoutingContext, parseScouting, seasonArticleContext, SCOUTING_TOOL, HEBREW_PUNDIT_SYSTEM } from './aiWriting';
import { buildPreMatchReport, type Meeting } from './preMatchReport';
import { predictMatch } from './matchPrediction';

const m = (o: Partial<Meeting>): Meeting => ({
  id: 1, match_date: null, competition: "Ligat Ha'Al", venue: 'home', goals_for: 0, goals_against: 0,
  opponent_manager: null, opponent_formation: null, season_name: '2026/27', ...o,
});

describe('scoutingContext', () => {
  it('puts every known fact in, and says so on a first meeting', () => {
    const meetings = [m({ id: 1, match_date: '2026-08-20', goals_for: 2, goals_against: 1, opponent_manager: 'R. Kozuch', opponent_formation: '4-4-2' })];
    const report = buildPreMatchReport({ meetings, players: [], theirScorers: [{ name: 'Hugi', goals: 1 }], venue: 'away', theirRow: null, ourRow: null });
    const prediction = predictMatch({ ours: meetings, theirRow: null, leagueRows: [], meetings, venue: 'away' });
    const text = scoutingContext({
      ourTeam: 'Maccabi Haifa', opponent: "Hapoel Be'er-Sheva", venue: 'away', report, prediction,
      theirTable: { position: 3, played: 10, wins: 6, draws: 2, losses: 2, goalsFor: 18, goalsAgainst: 9, points: 20 },
      ourTable: null,
      ourForm: [{ opponent: 'Bnei Sakhnin', goals_for: 3, goals_against: 0, venue: 'home' }],
      milestones: [{ name: 'Ratner', type: 'goals', target: 100, current: 99, needed: 1 }],
    });
    expect(text).toContain("Maccabi Haifa vs Hapoel Be'er-Sheva (away)");
    expect(text).toContain('W1 D0 L0, goals 2-1');
    expect(text).toContain('Hugi (1)');
    expect(text).toContain('R. Kozuch');
    expect(text).toContain('3rd — 20 pts from 10');
    expect(text).toContain('W 3-0 vs Bnei Sakhnin (home)');
    expect(text).toContain('Ratner — 1 goal from 100');
    expect(text).toMatch(/Model forecast: win \d+%/);

    const empty = buildPreMatchReport({ meetings: [], players: [], theirScorers: [], venue: null, theirRow: null, ourRow: null });
    const first = scoutingContext({ ourTeam: 'A', opponent: 'B', venue: null, report: empty, prediction, theirTable: null, ourTable: null, ourForm: [], milestones: [] });
    expect(first).toContain('First meeting with B');
  });
});

describe('parseScouting', () => {
  it('takes the Hebrew report and up to five English points', () => {
    expect(parseScouting({ report_he: ' **Who they are** טקסט ', key_points_en: ['a', '', 'b', 3, 'c', 'd', 'e', 'f'] }))
      .toEqual({ he: '**Who they are** טקסט', pointsEn: ['a', 'b', 'c', 'd', 'e'] });
    expect(parseScouting({ report_he: '', key_points_en: ['a'] })).toBeNull();
    expect(parseScouting(null)).toBeNull();
  });
  it('the tool asks for both fields', () => {
    expect(SCOUTING_TOOL.input_schema.required).toEqual(['report_he', 'key_points_en']);
    expect(HEBREW_PUNDIT_SYSTEM).toContain('אורי קופר');
  });
});

describe('seasonArticleContext', () => {
  it('sums the season and picks out the moments', () => {
    const text = seasonArticleContext({
      team: 'Maccabi Haifa', season: '2026/27', league: "Ligat Ha'Al", isEnded: false,
      matches: [
        { opponent: 'A', goals_for: 5, goals_against: 0, venue: 'home', competition: "Ligat Ha'Al" },
        { opponent: 'B', goals_for: 0, goals_against: 2, venue: 'away', competition: 'State Cup' },
        { opponent: 'C', goals_for: 1, goals_against: 1, venue: 'home', competition: "Ligat Ha'Al" },
      ],
      table: { position: 1, played: 2, wins: 1, draws: 1, losses: 0, goalsFor: 6, goalsAgainst: 1, points: 4 },
      players: [
        { name: 'Ratner', apps: 3, goals: 4, assists: 1, avgRating: 7.9 },
        { name: 'Glazer', apps: 3, goals: 1, assists: 3, avgRating: 7.2 },
      ],
      trophies: ['State Cup — Runner-up'],
    });
    expect(text).toContain('still running');
    expect(text).toContain('played 3, W1 D1 L1, goals 6-3');
    expect(text).toContain("Ligat Ha'Al 2 (W1 D1 L0); State Cup 1 (W0 D0 L1)");
    expect(text).toContain('Biggest win: 5-0 vs A');
    expect(text).toContain('Heaviest defeat: 0-2 vs B');
    expect(text).toContain('Top scorers: Ratner 4, Glazer 1');
    expect(text).toContain('Top assisters: Glazer 3, Ratner 1');
    expect(text).toContain('State Cup — Runner-up');
  });
});
