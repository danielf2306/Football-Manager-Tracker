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
  it('offers a button per save, the current one marked, keeping ?season=all', () => {
    const saveOptions = [{ id: 1, name: 'Maccabi Dynasty' }, { id: 7, name: 'Maccabi Haifa Rebulid' }];
    const html = renderCoveragePage([save([])], { allSeasons: true, saveOptions, selectedSaveId: 7 });
    expect(html).toContain('<a class="pick" href="?season=all">All saves</a>');
    expect(html).toContain('<a class="pick" href="?saveId=1&season=all">Maccabi Dynasty</a>');
    expect(html).toContain('<a class="pick on" href="?saveId=7&season=all" aria-current="page">Maccabi Haifa Rebulid</a>');
    expect(renderCoveragePage([save([])], { saveOptions: [saveOptions[0]] })).not.toContain('class="picker"');
  });
  it('says so when a season is complete', () => {
    expect(renderCoveragePage([save([])])).toContain('Every match has its in-game data');
  });
});
