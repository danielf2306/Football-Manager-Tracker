import { describe, it, expect } from 'vitest';
import { seasonArticleContext, HEBREW_PUNDIT_SYSTEM } from './aiWriting';

describe('HEBREW_PUNDIT_SYSTEM', () => {
  it('is the pundit voice the columns share', () => {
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
