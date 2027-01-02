import { describe, it, expect } from 'vitest';
import {
  matchRecordedMessage,
  superSubMessage,
  redCardMessage,
  fmEventMessage,
  needsAttentionMessage,
  matchEnrichedMessage,
  saveFillMessage,
  trackerSyncMessage,
  playerStatsAddedMessage,
  knockoutChangeMessage,
  tableUpdateMessage,
  nextFixtureMessage,
  squadUpdateMessage,
  playerProfileMessage,
  playersRetiredMessage,
  transfersSyncedMessage,
  repeatOppositionScorerMessage,
  type PushMatchContext,
} from './pluginPushes';

const away: PushMatchContext = {
  matchId: 42,
  teamName: 'Maccabi Haifa',
  opponent: 'Maccabi Petach-Tikva',
  competition: "Ligat Ha'Al",
  goalsFor: 8,
  goalsAgainst: 0,
  venue: 'away',
  teamColor: '#16a34a',
};

describe('matchRecordedMessage', () => {
  it('writes the score the way the fixture reads (home team first)', () => {
    const m = matchRecordedMessage(away, [{ name: 'Gabay', goals: 3 }, { name: 'Mora', goals: 2 }, { name: 'Rayan', goals: 1 }]);
    expect(m.title).toBe('📥 Match saved from FM — Maccabi Petach-Tikva 0-8 Maccabi Haifa');
    expect(m.body).toBe("Ligat Ha'Al · Gabay ×3, Mora ×2, Rayan");
    expect(m.category).toBe('plugin_match_recorded');
    expect(m.eventKey).toBe('plugin_match:42');
    expect(m.data).toEqual({ matchId: '42' });
  });
  it('home fixture + no scorers', () => {
    const m = matchRecordedMessage({ ...away, venue: 'home', goalsFor: 0, goalsAgainst: 0, competition: null }, []);
    expect(m.title).toBe('📥 Match saved from FM — Maccabi Haifa 0-0 Maccabi Petach-Tikva');
    expect(m.body).toBe('Recorded in-game, no upload needed.');
  });
});

describe('superSubMessage', () => {
  it('describes what the sub added and when he came on', () => {
    const m = superSubMessage(away, { playerId: 7, name: 'Dappa', subOnMinute: 71, goals: 1, assists: 0 })!;
    expect(m.title).toBe('🔁 Super sub — Dappa');
    expect(m.body).toBe("Came on in the 71' and added a goal vs Maccabi Petach-Tikva.");
    expect(m.data?.playerName).toBe('Dappa');
  });
  it('is null for a sub who did nothing', () => {
    expect(superSubMessage(away, { playerId: 7, name: 'X', subOnMinute: 80, goals: 0, assists: 0 })).toBeNull();
  });
  it('re-keys when the contribution changes (edit after upload)', () => {
    const a = superSubMessage(away, { playerId: 7, name: 'X', subOnMinute: 80, goals: 1, assists: 0 })!;
    const b = superSubMessage(away, { playerId: 7, name: 'X', subOnMinute: 80, goals: 1, assists: 1 })!;
    expect(a.eventKey).not.toBe(b.eventKey);
    expect(b.body).toContain('a goal and an assist');
  });
});

describe('redCardMessage', () => {
  it('names the player and the match', () => {
    const m = redCardMessage(away, { playerId: 3, name: 'Shtaifman' });
    expect(m).toMatchObject({ category: 'red_card', title: '🟥 Shtaifman sent off', eventKey: 'red_card:match:42:player:3' });
  });
});

describe('fmEventMessage', () => {
  const e = (kind: string) => ({ kind, minute: 75, playerId: 9, playerName: 'Cohen' });
  it('maps injuries', () => {
    expect(fmEventMessage(away, e('EventPlayerInjuredForcedOff'))).toMatchObject({
      category: 'player_injury', title: '🩹 Cohen injured', body: "Forced off in the 75' vs Maccabi Petach-Tikva.",
    });
  });
  it('maps FM story moments; the first-goal key is per player, not per match', () => {
    expect(fmEventMessage(away, e('EventFirstEverGoalForClub'))).toMatchObject({
      category: 'player_story', eventKey: 'story:first_goal:player:9', title: '🎉 Cohen — first goal for Maccabi Haifa!',
    });
    expect(fmEventMessage(away, e('EventScoredAgainstFormerClub'))?.category).toBe('player_story');
  });
  it('ignores everything else', () => {
    expect(fmEventMessage(away, e('EventGoalScored'))).toBeNull();
  });
});

describe('needsAttentionMessage', () => {
  it('asks for the one name, or counts several', () => {
    expect(needsAttentionMessage(5, 'Beitar', ['Khalaily']).body).toBe('vs Beitar: confirm "Khalaily" to save it.');
    expect(needsAttentionMessage(5, null, ['A', 'B']).body).toBe('confirm 2 player names to save it.');
  });
});

describe('matchEnrichedMessage', () => {
  it('reuses the fixture line and keys per inbox item', () => {
    const m = matchEnrichedMessage(away, 3, 'minutes for 16 · 1 player added');
    expect(m.title).toBe('🧩 Match completed from FM — Maccabi Petach-Tikva 0-8 Maccabi Haifa');
    expect(m.body).toBe('minutes for 16 · 1 player added');
    expect(m.eventKey).toBe('plugin_enrich:42:3');
    expect(m.category).toBe('plugin_match_recorded');
  });
});

describe('playerStatsAddedMessage', () => {
  it('says how many players and numbers, and opens the match', () => {
    const m = playerStatsAddedMessage(away, 7, 15, 48);
    expect(m.title).toBe('📊 Player stats from FM — Maccabi Petach-Tikva 0-8 Maccabi Haifa');
    expect(m.body).toBe('15 players · 48 numbers added — tap for the match');
    expect(m.eventKey).toBe('plugin_player_stats:42:7');
    expect(m.data).toEqual({ matchId: '42' });
    expect(playerStatsAddedMessage(away, 8, 15, 60, 15).body).toBe('15 players · 60 numbers added (15 ratings) — tap for the match');
  });
});

describe('knockoutChangeMessage', () => {
  it('writes the draw, progress, exit and champion lines', () => {
    const m = (c: any) => knockoutChangeMessage(c, 'Champions League', 3, 'Maccabi Haifa', null);
    expect(m({ type: 'draw', round: 'qf', opponent: 'Atalanta' })).toMatchObject({
      category: 'european_knockouts', title: '🎲 Champions League draw — Atalanta',
      body: 'Maccabi Haifa will face Atalanta in the quarter-finals.',
    });
    expect(m({ type: 'advanced', round: 'sf', opponent: 'Arsenal' }).body).toBe('Knocked out Arsenal in the semi-finals.');
    expect(m({ type: 'advanced', round: 'final', opponent: 'Roma' }).title).toBe('🏆 Maccabi Haifa win the Champions League!');
    expect(m({ type: 'eliminated', round: 'r16', opponent: 'PSG' }).body).toBe('PSG knocked Maccabi Haifa out in the Round of 16.');
    expect(m({ type: 'champion', winner: 'Porto', runnerUp: 'Roma', isUs: false })).toMatchObject({
      title: '🏆 Porto win the Champions League', eventKey: 'ko:3:Champions League:champion',
    });
  });
  it('a domestic cup goes under its own category', () => {
    const m = knockoutChangeMessage({ type: 'advanced', round: 'r32', opponent: 'Hapoel Acre' }, 'State Cup', 3, 'Maccabi Haifa', null);
    expect(m).toMatchObject({ category: 'cup_knockouts', title: '✅ Through in the State Cup', body: 'Knocked out Hapoel Acre in the Round of 32.' });
  });
});

describe('tableUpdateMessage', () => {
  it('says where we are and how we moved', () => {
    const base = { seasonId: 3, competition: "Ligat Ha'Al", played: 24, position: 1, points: 70, previousPosition: 2, teamColor: null };
    expect(tableUpdateMessage(base)).toMatchObject({
      category: 'league_table_update', title: "📊 Ligat Ha'Al — 1st (up from 2nd)", body: '70 pts after 24 games.', eventKey: "table:3:Ligat Ha'Al:24:70",
    });
    expect(tableUpdateMessage({ ...base, competition: 'Champions League', position: 4, previousPosition: 4, points: 16, played: 8 }).title).toBe('📊 Champions League — 4th');
    expect(tableUpdateMessage({ ...base, position: 13, previousPosition: 11 }).title).toBe("📊 Ligat Ha'Al — 13th (down from 11th)");
  });
});

describe('nextFixtureMessage', () => {
  it('names the opponent, venue, competition and kick-off', () => {
    const f = { seasonId: 3, date: '2027-02-24', opponent: 'Kiryat-Shmona', venue: 'home' as const, competition: 'Gvia HaMedina', kickoff: '20:30' };
    expect(nextFixtureMessage(f, null)).toMatchObject({
      category: 'upcoming_fixtures', title: '📅 Next up: Kiryat-Shmona (H)', body: 'Gvia HaMedina · Wed 24 Feb, 20:30', eventKey: 'next_fixture:3:2027-02-24:Kiryat-Shmona',
    });
    expect(nextFixtureMessage({ ...f, venue: 'away', competition: null, kickoff: null }, null)).toMatchObject({ title: '📅 Next up: Kiryat-Shmona (A)', body: 'Wed 24 Feb' });
  });
});

describe('playerProfileMessage', () => {
  it('says what the profile filled in, and opens the player', () => {
    expect(playerProfileMessage({ saveId: 7, name: 'Eli Dasa', changes: ['born 1992-12-03', 'Israel'] }, '#179244')).toMatchObject({
      category: 'player_profile', title: '🪪 Eli Dasa — details updated', body: 'born 1992-12-03 · Israel.',
      data: { saveId: '7', playerName: 'Eli Dasa' }, eventKey: 'profile:7:Eli Dasa:born 1992-12-03|Israel',
    });
  });
  it('is silent when nothing changed', () => {
    expect(playerProfileMessage({ saveId: 7, name: 'Eli Dasa', changes: [] }, null)).toBeNull();
  });
});

describe('squadUpdateMessage', () => {
  it('names new players and changed shirt numbers', () => {
    expect(squadUpdateMessage({ saveId: 7, added: ['Rayan'], shirtChanges: [] }, null)).toMatchObject({
      category: 'squad_update', title: '👕 Rayan joins the squad', body: 'New in the squad: Rayan.', data: { saveId: '7', playerName: 'Rayan' },
    });
    expect(squadUpdateMessage({ saveId: 7, added: [], shirtChanges: [{ name: 'Daðason', from: 19, to: 9 }] }, null)).toMatchObject({
      title: '👕 Squad updated', body: 'Shirt numbers: Daðason #9 (was #19).', eventKey: 'squad:7:Daðason#9',
    });
    expect(squadUpdateMessage({ saveId: 7, added: [], shirtChanges: [] }, null)).toBeNull();
  });
});

describe('transfersSyncedMessage', () => {
  it('sums up a season read at once', () => {
    const m = transfersSyncedMessage({ saveId: 7, season: '2026/27', arrivals: ['Summerville', 'Rayan', 'Mora', 'Abada'], departures: ['Morcillo'] }, null);
    expect(m).toMatchObject({ category: 'transfer', title: '🔁 2026/27 transfers synced from the game', body: 'In (4): Summerville, Rayan, Mora +1 · Out (1): Morcillo.' });
  });
});

describe('missingBirthDateMessage', () => {
  it('is one sticky alert for the whole squad, opening the first player', async () => {
    const { missingBirthDateMessage } = await import('./pushTriggers');
    const { isStickyCategory } = await import('./push');
    const players = [{ id: 9, name: 'Rayan' }, { id: 4, name: 'Lemkin' }, { id: 12, name: 'Eliasi' }, { id: 30, name: 'Jebara' }, { id: 31, name: 'Abergel' }];
    const m = missingBirthDateMessage({ saveId: 7, players });
    expect(m).toMatchObject({
      eventKey: 'missing_birth_date:save:7:4,9,12,30,31', category: 'missing_birth_date',
      title: '⚠️ 5 players missing a birth date', body: 'Rayan, Lemkin, Eliasi and 2 more — add them to clear this.',
      data: { saveId: '7', playerName: 'Rayan', playerIds: '4,9,12,30,31' },
    });
    expect(missingBirthDateMessage({ saveId: 7, players: [players[0]] })).toMatchObject({
      title: '⚠️ Missing birth date: Rayan', body: 'Rayan — add it to clear this.',
    });
    expect(isStickyCategory(m.category)).toBe(true);
  });
});

describe('repeatOppositionScorerMessage', () => {
  const c = { ...away, opponent: 'Ferencvaros', competition: 'CL Qualifiers' };
  it('fires when he already scored against us in another match', () => {
    const m = repeatOppositionScorerMessage(c, { name: 'Birmančević', earlier: 2, minutes: [85], penalties: 0 })!;
    expect(m.title).toBe('🎯 Birmančević scores against us again');
    expect(m.body).toBe("3 goals against you for Ferencvaros · 85' · CL Qualifiers.");
    expect(m.category).toBe('opposition_repeat_scorer');
    expect(m.eventKey).toBe('opp_repeat_scorer:match:42:birmančević');
    expect(m.data).toEqual({ matchId: '42' });
  });
  it('marks penalties and lists every minute', () => {
    const m = repeatOppositionScorerMessage({ ...c, competition: null }, { name: 'Varga', earlier: 1, minutes: [12, 70], penalties: 1 })!;
    expect(m.body).toBe("3 goals against you for Ferencvaros · 12', 70' · pen.");
  });
  it('stays quiet on a first meeting, even after a brace', () => {
    expect(repeatOppositionScorerMessage(c, { name: 'Varga', earlier: 0, minutes: [12, 70], penalties: 0 })).toBeNull();
  });
});

describe('saveFillMessage', () => {
  it('sums up a read of the save in one push', () => {
    const m = saveFillMessage(7, [{ opponent: 'Maccabi Netanya' }, { opponent: 'Hapoel Hadera' }, { opponent: 'Beitar Jerusalem' }, { opponent: 'Bnei Sakhnin' }], 1, '#00a650')!;
    expect(m.title).toBe('📂 From the save: 4 matches completed · 1 added');
    expect(m.body).toContain('vs Maccabi Netanya, Hapoel Hadera, Beitar Jerusalem +1');
    expect(m.data).toEqual({ inboxId: '7' });
    expect(m.eventKey).toBe('plugin_save_fill:7');
  });
  it('stays quiet when the read changed nothing', () => {
    expect(saveFillMessage(7, [], 0, null)).toBeNull();
  });
});

describe('trackerSyncMessage', () => {
  it('says only that data came in and the two are in sync', () => {
    const m = trackerSyncMessage(9, [{ opponent: 'Hapoel Haifa' }, { opponent: 'Bnei Sakhnin' }], 2, '#00a650')!;
    expect(m.title).toBe('🔄 Synced with the in-game Tracker');
    expect(m.body).toBe('New data was uploaded to the app.');
    expect(m.eventKey).toBe('plugin_tracker_sync:9');
    expect(m.data).toEqual({ inboxId: '9' });
  });
  it('stays quiet when nothing changed', () => {
    expect(trackerSyncMessage(1, [], 0, null)).toBeNull();
  });
});

describe('playersRetiredMessage', () => {
  it('names one retired player and opens him', () => {
    const m = playersRetiredMessage({ saveId: 9, names: ['Dasa'] });
    expect(m.title).toBe('👋 Dasa has retired');
    expect(m.category).toBe('player_retired');
    expect(m.data).toEqual({ saveId: '9', playerName: 'Dasa' });
    expect(m.eventKey).toBe('retired:9:Dasa');
  });
  it('sums up several, in a stable key', () => {
    const m = playersRetiredMessage({ saveId: 9, names: ['B', 'A'] });
    expect(m.title).toBe('👋 2 former players have retired');
    expect(m.body).toBe('A, B — from the save.');
    expect(m.eventKey).toBe('retired:9:A|B');
  });
});
