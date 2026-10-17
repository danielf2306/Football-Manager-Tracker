import { describe, it, expect } from 'vitest';
import { renderCoveragePage, type CoverageSave } from './coveragePage';

const save = (matches: CoverageSave['seasons'][number]['matches'], total = 3): CoverageSave => ({
  saveId: 7, saveName: 'Rebuild', teamName: 'Maccabi Haifa',
  seasons: [{ season: { id: 1, name: '2026/27' }, total, complete: total - matches.length, playerStatsInUse: false, matches }],
});

describe('renderCoveragePage', () => {
  it('lists each match with what it lacks and where to get it', () => {
    const html = renderCoveragePage([save([{
      id: 2, date: '2026-07-21', opponent: '<Vardar>', competition: 'Champions League', venue: 'away',
      goalsFor: 10, goalsAgainst: 0, gaps: ['minutes', 'advanced'], screens: ['Full-Time Report', 'Advanced Stats tab'],
    }])]);
    expect(html).toContain('1 of 3 matches to complete');
    expect(html).toContain('@ &lt;Vardar&gt;');
    expect(html).toContain('<span class="chip">Minutes</span><span class="chip">Advanced stats</span>');
    expect(html).toContain('In FM: Full-Time Report → Advanced Stats tab');
    expect(html).toContain('2/3 complete · 67%');
  });
  it('says so when a season is complete', () => {
    expect(renderCoveragePage([save([])])).toContain('Every match has its in-game data');
  });
});
