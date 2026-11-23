import { describe, it, expect } from 'vitest';
import { buildCrossSaveHistory, type CrossSaveMeeting } from './crossSaveHistory';
import { crossSavePanel } from './gamePanel';

const saves = [
  { id: 1, name: 'Maccabi Dynasty', gameVersion: 'FM26' },
  { id: 8, name: 'Maccabi Rebulid', gameVersion: 'FM27' },
  { id: 5, name: 'Bring Back Leicester', gameVersion: 'FM26' },
];

const m = (o: Partial<CrossSaveMeeting>): CrossSaveMeeting => ({
  id: 1, saveId: 1, season_name: '2026/27', competition: "Ligat Ha'Al", venue: 'home', match_date: '2026-09-01',
  goals_for: 0, goals_against: 0, created_at: '2026-01-01 10:00:00', ...o,
});

const meetings = [
  m({ id: 1, saveId: 1, goals_for: 4, goals_against: 0, created_at: '2026-02-01 10:00:00' }),
  m({ id: 2, saveId: 1, goals_for: 1, goals_against: 2, created_at: '2026-03-01 10:00:00', competition: 'State Cup' }),
  m({ id: 3, saveId: 8, goals_for: 1, goals_against: 0, created_at: '2026-11-01 10:00:00', competition: 'Toto Cup', venue: 'away' }),
  m({ id: 4, saveId: 99, goals_for: 9, goals_against: 0 }), // a save not in the list (another club) — ignored
];

const history = buildCrossSaveHistory({
  saves,
  meetings,
  players: [
    { match_id: 1, name: 'Ratner', goals: 2, assists: 0 },
    { match_id: 3, name: 'Ratner', goals: 1, assists: 0 },
    { match_id: 2, name: 'Glazer', goals: 1, assists: 1 },
    { match_id: 4, name: 'Nobody', goals: 5, assists: 0 },
  ],
  theirGoals: [
    { opponentKey: 'hapoel haifa', scorer: 'Hugi' },
    { opponentKey: 'hapoel haifa', scorer: 'Hugi' },
    { opponentKey: 'someone else', scorer: 'Other' },
  ],
  opponentKey: 'hapoel haifa',
});

describe('buildCrossSaveHistory', () => {
  it('adds every save of this club together', () => {
    expect(history.record).toEqual({ played: 3, wins: 2, draws: 0, losses: 1, goalsFor: 6, goalsAgainst: 2 });
    expect(history.bySave.map((s) => [s.name, s.played, s.wins])).toEqual([['Maccabi Dynasty', 2, 1], ['Maccabi Rebulid', 1, 1]]);
    expect(history.byVersion.map((v) => [v.gameVersion, v.played])).toEqual([['FM26', 2], ['FM27', 1]]);
  });

  it('finds the extremes, the scorers and the latest meetings', () => {
    expect(history.biggestWin?.id).toBe(1);
    expect(history.biggestWin?.saveName).toBe('Maccabi Dynasty');
    expect(history.heaviestDefeat?.id).toBe(2);
    expect(history.ourScorers).toEqual([
      { name: 'Ratner', goals: 3, assists: 0, saves: 2 },
      { name: 'Glazer', goals: 1, assists: 1, saves: 1 },
    ]);
    expect(history.theirScorers).toEqual([{ name: 'Hugi', goals: 2 }]);
    expect(history.lastMeetings.map((x) => [x.id, x.result, x.gameVersion])).toEqual([[3, 'W', 'FM27'], [2, 'L', 'FM26'], [1, 'W', 'FM26']]);
  });

  it('has no version split when every meeting is in one FM', () => {
    const one = buildCrossSaveHistory({ saves, meetings: meetings.slice(0, 2), players: [], theirGoals: [], opponentKey: 'x' });
    expect(one.byVersion).toEqual([]);
  });
});

describe('crossSavePanel', () => {
  it('lays the history out for the game', () => {
    const panel = crossSavePanel({ ourTeam: 'Maccabi Haifa', opponent: 'Hapoel Haifa', history });
    expect(panel.forecast).toBeNull();
    expect(panel.subtitle).toBe('Maccabi Haifa across 2 saves · FM Stats Tracker');
    expect(panel.sections.map((s) => s.title)).toEqual([
      'All saves', 'Save by save', 'Best and worst', 'Your scorers vs Hapoel Haifa', 'Their scorers vs you', 'Latest meetings',
    ]);
    expect(panel.sections[0].rows[0]).toEqual({ text: 'Played 3 · W2 D0 L1', value: '6-2' });
    expect(panel.sections[1].rows[0]).toEqual({ text: 'Maccabi Dynasty (FM26) · W1 D0 L1', value: '5-2', tone: 'muted' });
    expect(panel.sections[3].rows[0]).toEqual({ text: 'Ratner · in 2 saves', value: '3G 0A', tone: 'pos' });
  });

  it('says so when the club never met them', () => {
    const empty = buildCrossSaveHistory({ saves, meetings: [], players: [], theirGoals: [], opponentKey: 'x' });
    const panel = crossSavePanel({ ourTeam: 'Maccabi Haifa', opponent: 'Bnei Sakhnin', history: empty });
    expect(panel.sections).toEqual([{ title: 'All saves', rows: [{ text: 'Maccabi Haifa has never played Bnei Sakhnin in any save', tone: 'muted' }] }]);
  });
});
