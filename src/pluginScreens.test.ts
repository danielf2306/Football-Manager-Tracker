import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { gunzipSync } from 'zlib';
import { join } from 'path';
import { isFriendlyCompetition } from './competitionNames';
import {
  parseBindingLines,
  parseScreen,
  parseMatchReport,
  parseLeagueTables,
  parseKnockoutRound,
  cupRoundKey,
  parseSchedule,
  parseSquad,
  parseTransferHistory,
  fmPositions,
  formatScreenFee,
  SCREEN_LINE_FILTER,
  decodeLinkText,
  decodeGameDate,
  filterScreenLines,
  knockoutRoundKey,
  reportToMatch,
  reportShootout,
  mergeReportIntoMatch,
  reportMinutes,
  reportPlayers,
  reportMatchLength,
  reportGoals,
  reportOppositionGoals,
  eventMinute,
  unknownEventCodes,
  appName,
  initialSurname,
  parsePlayerMatchStats,
  pickStatsMatch,
  statsScreenMinutes,
} from './pluginScreens';

// Real FM26 screens (Scroll Lock / INS dumps), already cut down by the
// plugin's line filter.
const fixture = (name: string) =>
  parseBindingLines(gunzipSync(readFileSync(join(__dirname, '__fixtures__/plugin-screens', `${name}.txt.gz`))).toString('utf8'));

describe('decodeLinkText', () => {
  it('splits FM\'s link blob from the shown name and reads the tooltip', () => {
    const v = '\u0001BAAAACAxMTEBIgMgMDExHAAAAGRpdUdWrzIAZmVyZB1GAwFmdjFiAQMAWWNPTwEDAXRuaWgBGikAAABDbGljayB0byB2aWV3IE5pdiBNaWNoYWVsIEdhYmF5J3MgcHJvZmlsZQ==\u0002Gabay\u0001';
    expect(decodeLinkText(v)).toEqual({ display: 'Gabay', full: 'Niv Michael Gabay', refIndex: 214557 });
  });
  it('passes plain text through', () => {
    expect(decodeLinkText('Haifa International Stadium')).toEqual({ display: 'Haifa International Stadium', full: null, refIndex: null });
  });
});

describe('decodeGameDate', () => {
  it('unpacks FM dates', () => {
    expect(decodeGameDate('GameDate { Data1 = 265696317, Type = FmdateSiDate }')).toBe('2027-02-21');
    expect(decodeGameDate('GameDate { Data1 = 265603641, Type = FmdateSiDate }')).toBe('2026-07-21');
    expect(decodeGameDate('nonsense')).toBeNull();
  });
});

describe('parseMatchReport — Maccabi Haifa 3-0 Hapoel Jerusalem (Full-Time Report)', () => {
  const r = parseMatchReport(fixture('report-hapoel-jerusalem'))!;

  it('reads the fixture', () => {
    expect(r).toMatchObject({
      date: '2027-02-21', homeTeam: 'Maccabi Haifa', awayTeam: 'Hapoel Jerusalem', homeGoals: 3, awayGoals: 0,
      competition: "Ligat Ha'Al", stadium: 'Haifa International Stadium', weather: 'Strong Wind',
    });
    expect(r.playerOfTheMatch?.fullName).toBe('Niv Michael Gabay');
    expect(r).toMatchObject({ homeManager: 'D. Fisher', awayManager: 'N. Klinger' });
  });

  it('reads every rating, with FM ids for the starters', () => {
    const p = (name: string, side = 'home') => r.players.find((x) => x.name === name && x.side === side)!;
    expect(r.players.filter((x) => x.side === 'home')).toHaveLength(20);
    expect(p('Gabay')).toMatchObject({ rating: 9.32, goals: 0, assists: 2, fmId: 2000526346 });
    expect(p('Daðason')).toMatchObject({ rating: 7.93, goals: 1, yellow: true, subbedOff: true });
    expect(p('Shtaifman')).toMatchObject({ rating: 6.14, red: true });
    expect(p('Gallo')).toMatchObject({ rating: 7.52, goals: 1, subbedOn: true, fmId: null });
    expect(p('Gandelman').rating).toBeNull(); // unused sub
    // Two "Dappa"s, one per side.
    expect(p('Dappa').fullName).toBe('Daniel Dappa');
    expect(p('Dappa', 'away').fullName).toBe('Israel Kwameh Dapaah');
  });

  it('reads both teams\' stats', () => {
    expect(r.home).toMatchObject({ possession: 62, shots: 36, shotsOnTarget: 12, clearCutChances: 3, corners: 10, fouls: 8, passAccuracy: 87, distance: 113 });
    expect(r.home.xg).toBeCloseTo(4.05, 2);
    expect(r.home.oppda).toBeCloseTo(8.97, 2);
    expect(r.away).toMatchObject({ possession: 38, shots: 2, corners: 3, fouls: 17 });
  });

  it('Advanced Stats adds the deeper numbers', () => {
    const a = parseMatchReport(fixture('advanced-stats-hapoel-jerusalem'))!;
    expect(a.home).toMatchObject({ passesCompleted: 421, passesAttempted: 480, finalThirdPasses: 138, progressivePasses: 70, longShots: 15, woodwork: 3, shotsBlocked: 10, offsides: 2, crossesAttempted: 27 });
    expect(a.away).toMatchObject({ passesCompleted: 260, passesAttempted: 324, ballShare: 39 });
  });
});

describe('reportMinutes — sub minutes are on the report, so old matches get minutes too', () => {
  const r = parseMatchReport(fixture('report-hapoel-jerusalem'))!;
  const p = (name: string) => r.players.find((x) => x.name === name && x.side === 'home')!;
  it('starters, subs on and off, a red card, an unused sub', () => {
    expect(reportMatchLength(r)).toBe(90);
    expect(reportMinutes(p('Gabay'))).toEqual({ started: true, minutes_played: 90, sub_on_minute: null, sub_off_minute: null });
    expect(reportMinutes(p('Daðason'))).toEqual({ started: true, minutes_played: 78, sub_on_minute: null, sub_off_minute: 78 });
    expect(reportMinutes(p('Gallo'))).toEqual({ started: false, minutes_played: 15, sub_on_minute: 75, sub_off_minute: null });
    expect(reportMinutes(p('Shtaifman'))).toEqual({ started: true, minutes_played: null, sub_on_minute: null, sub_off_minute: null });
    expect(reportMinutes(p('Gandelman'))).toBeNull();
  });
  it('ride along when a report back-fills an old match', () => {
    const m = reportToMatch(parseMatchReport(fixture('report-vardar-old'))!, 'away');
    expect((m.players as any[]).find((x) => x.name === 'Gallo')).toMatchObject({ started: false, minutes_played: 45, sub_on_minute: 45 });
    expect((m.players as any[]).find((x) => x.name === 'Ramsay')).toMatchObject({ started: true, minutes_played: 45, sub_off_minute: 45 });
  });
});

describe("the report's Player Stats screen (PlayerStatsExpanded)", () => {
  const r = parseMatchReport(fixture('player-stats-vardar'))!;
  const p = (name: string) => r.players.find((x) => x.side === 'away' && x.name === name)!;
  it('adds xG, xA, pass completion and distance to every player who played', () => {
    expect(p('Gabay').stats).toMatchObject({ PassCompletionPercentage: 81 });
    expect(p('Gabay').stats.ExpectedGoals).toBeCloseTo(2.188, 2);
    expect(p('Abada').stats.ExpectedAssists).toBeCloseTo(0.914, 2);
    expect(p('Mora').stats.DistanceRan).toBeCloseTo(12.2, 1);
  });
  it('gives the subs their FM id too', () => {
    expect(p('Gallo')).toMatchObject({ fmId: 43297394, subMinute: 45 });
    expect(p('Hosoya').fmId).toBe(45114005);
  });
  it('the filter keeps every line the screen needs', () => {
    const lines = fixture('player-stats-vardar');
    expect(filterScreenLines(lines)).toHaveLength(lines.length);
  });
});

describe('Player Stats screen — a match with cards (Maccabi Tel-Aviv 0-1)', () => {
  const r = parseMatchReport(fixture('player-stats-mta-cards'))!;
  const p = (name: string) => reportPlayers(r, 'away').find((x: any) => x.name === name) as any;
  it("reads a yellow's minute and a red's (FM: Shtaifman 49', Abada 8')", () => {
    expect(p('Shtaifman')).toMatchObject({ yellow_cards: 1, yellow_card_minute: 49 });
    expect(p('Abada')).toMatchObject({ red_cards: 1, red_card_minute: 8, minutes_played: 8, started: true });
  });
  it('a booked player who was also substituted keeps the card without a minute', () => {
    expect(p('Dappa')).toMatchObject({ yellow_cards: 1, minutes_played: 71 });
    expect(p('Dappa').yellow_card_minute).toBeUndefined();
  });
  it("keeps the opponent's manager as FM shows him — initial + surname", () => {
    expect(reportToMatch(r, 'away').opponent_manager).toBe('R. Kozuch');
  });
});

describe("the report's Match Events tile — a missing match from INS alone", () => {
  const vardar = parseMatchReport(fixture('report-events-vardar'))!;
  const mta = parseMatchReport(fixture('report-events-mta'))!;
  it('reads every goal with its minute, scorer and assister', () => {
    expect(vardar.events).toHaveLength(10);
    expect(vardar.events[0]).toMatchObject({ minute: 10, side: 'away', incident: 0 });
    expect(vardar.events[0].player?.full).toBe('Niv Michael Gabay');
    expect(vardar.events[0].assist?.full).toBe('Idan Toklomati-Gorno');
  });
  it('turns them into the pipeline\'s goal events, by the names the player rows use', () => {
    const g = reportGoals(vardar, 'away')!;
    expect(g.goal_events).toHaveLength(10);
    expect(g.goal_events[0]).toEqual({ player_name: 'Gabay', assist_player_name: 'Toklomati', minute: 10, is_own_goal: false, is_penalty: false });
    expect(g.goal_events[8]).toMatchObject({ player_name: 'Gabay', assist_player_name: null, minute: 84 });
    // Every scorer's tally matches his row's Goals.
    for (const p of vardar.players.filter((x) => x.side === 'away' && x.goals > 0)) {
      expect(g.goal_events.filter((e) => e.player_name === p.name)).toHaveLength(p.goals);
    }
    expect(g.opposition_goal_events).toEqual([]);
  });
  it('skips the red cards the tile also lists', () => {
    expect(mta.events.map((e) => e.incident)).toEqual([3, 0]);
    expect(reportGoals(mta, 'away')!.goal_events).toEqual([{ player_name: 'Rayan', assist_player_name: null, minute: 81, is_own_goal: false, is_penalty: false }]);
  });
  it('makes no goals when the tile does not add up to the score', () => {
    expect(reportGoals({ ...vardar, events: vardar.events.slice(1) }, 'away')).toBeNull();
    expect(reportToMatch({ ...vardar, events: [] }, 'away')).not.toHaveProperty('goal_events');
    expect(reportToMatch(vardar, 'away').goal_events).toHaveLength(10);
  });
  it("credits a goal on our side by one of their players as an own goal; theirs go to the opposition", () => {
    const opp = vardar.players.find((p) => p.side === 'home')!;
    const lt = (full: string) => ({ display: full, full, refIndex: null });
    const g = reportGoals({ ...vardar, homeGoals: 1, awayGoals: 1, events: [
      { minute: 5, side: 'away', incident: 0, player: lt(opp.fullName!), assist: null },
      { minute: 60, side: 'home', incident: 0, player: lt(opp.fullName!), assist: null },
    ] }, 'away')!;
    expect(g.goal_events).toEqual([{ player_name: opp.name, assist_player_name: null, minute: 5, is_own_goal: true, is_penalty: false }]);
    expect(g.opposition_goal_events).toEqual([{ scorer_name: opp.name, minute: 60, is_penalty: false }]);
  });
  it('never saves an unknown kind of goal as a plain one: an unknown event code makes no goals', () => {
    const events = vardar.events.map((e, i) => (i === 8 ? { ...e, incident: 9 } : e));
    expect(unknownEventCodes({ ...vardar, events })).toEqual([9]);
    expect(reportGoals({ ...vardar, events }, 'away')).toBeNull();
  });
  it('nor when penalty xG shows a penalty the tile does not mark', () => {
    expect(reportGoals({ ...vardar, away: { ...vardar.away, npxg: vardar.away.xg! - 0.76 } }, 'away')).toBeNull();
    expect(reportGoals({ ...vardar, away: { ...vardar.away, npxg: vardar.away.xg } }, 'away')).not.toBeNull();
  });
  it('reads stoppage time', () => {
    expect(eventMinute("45+2'")).toBe(47);
    expect(eventMinute("90'")).toBe(90);
    expect(eventMinute('')).toBeNull();
  });
  it('the filter keeps the tile', () => {
    const lines = fixture('report-events-vardar');
    expect(filterScreenLines(lines)).toHaveLength(lines.length);
  });
});

describe('a scored penalty — incident 2 (Maccabi Haifa 5-2 Celtic, Høgh 30\')', () => {
  const r = parseMatchReport(fixture('report-ucl-celtic-penalty'))!;
  it('is a known code, a goal with no assister', () => {
    expect(r.events.find((e) => e.minute === 30)).toMatchObject({ side: 'away', incident: 2, assist: null });
    expect(unknownEventCodes(r)).toEqual([]);
  });
  it('lands as their penalty; our five (with Baur\'s own goal) add up', () => {
    const g = reportGoals(r, 'home')!;
    expect(g.opposition_goal_events).toEqual([
      { scorer_name: 'Høgh', minute: 30, is_penalty: true },
      { scorer_name: 'Høgh', minute: 36, is_penalty: false },
    ]);
    expect(g.goal_events.map((e) => [e.minute, e.player_name, e.is_own_goal, e.is_penalty])).toEqual([
      [5, 'Ehud', false, false], [14, 'Gandelman', false, false], [40, 'Baur', true, false], [48, 'Rayan', false, false], [53, 'Mora', false, false],
    ]);
    expect(reportOppositionGoals(r, 'home')).toEqual(g.opposition_goal_events);
  });
  it('an assister the player rows leave out still gets the assist (Bruninho 48\')', () => {
    expect(r.players.some((p) => p.name === 'Bruninho')).toBe(false);
    expect(reportGoals(r, 'home')!.goal_events.find((e) => e.minute === 48)).toMatchObject({ player_name: 'Rayan', assist_player_name: 'Bruninho' });
    const extra = reportPlayers(r, 'home').filter((p) => p.rating == null);
    expect(extra).toEqual([{ name: 'Bruninho', goals: 0, assists: 1 }]);
  });
  it('but nobody is added from a capped tile', () => {
    const capped = { ...r, homeGoals: 6 };
    expect(reportPlayers(capped, 'home').filter((p) => p.rating == null)).toEqual([]);
  });
  it('from their side it is our scorer\'s penalty', () => {
    expect(reportGoals(r, 'away')!.goal_events.filter((e) => e.is_penalty).map((e) => [e.minute, e.player_name])).toEqual([[30, 'Høgh']]);
  });
  it('penalty xG is fine when the tile marks the penalty, not when it does not', () => {
    const withNpxg = { ...r, away: { ...r.away, npxg: r.away.xg! - 0.76 } };
    expect(reportGoals(withNpxg, 'home')).not.toBeNull();
    const unmarked = { ...withNpxg, events: withNpxg.events.map((e) => (e.incident === 2 ? { ...e, incident: 0 } : e)) };
    expect(reportGoals(unmarked, 'home')).toBeNull();
    expect(reportOppositionGoals(unmarked, 'home')).toBeNull();
  });
});

describe('a draw settled on penalties — "1 - 1 p" (Maccabi Haifa v Maccabi Tel-Aviv, Toto Cup)', () => {
  const r = parseMatchReport(fixture('report-toto-shootout'))!;
  it('keeps the 1-1 and marks the shootout', () => {
    expect([r.homeGoals, r.awayGoals, r.shootout]).toEqual([1, 1, true]);
  });
  it('reads every row of the tile — FM numbers them in hex (A–F, then 10)', () => {
    expect(r.events).toHaveLength(24);
    expect(r.events.map((e) => e.player?.display).slice(10, 16)).toEqual(['I. Ehud', 'R. Shlomo', 'R. Nishio', 'N. Ben-Harush', 'I. Toklomati', 'I. Sissokho']);
    expect(r.events.filter((e) => e.incident === 5).map((e) => e.side)).toEqual(['home', 'away']);
  });
  it('the kicks (4 scored, 5 missed) are known, and never goals', () => {
    expect(unknownEventCodes(r)).toEqual([]);
    const g = reportGoals(r, 'home')!;
    expect(g.goal_events.map((e) => [e.minute, e.player_name, e.assist_player_name])).toEqual([[78, 'Pedro Brazão', 'Mohamed']]);
    expect(g.opposition_goal_events.map((e) => [e.minute, e.is_penalty])).toEqual([[85, false]]);
    const m = reportToMatch(r, 'home');
    expect([m.goals_for, m.goals_against, m.opponent]).toEqual([1, 1, 'Maccabi Tel-Aviv']);
  });
  it('codes 4 / 5 stay unknown on a report without the "p"', () => {
    expect(unknownEventCodes({ ...r, shootout: false })).toEqual([4, 5]);
  });
  it('gives no shootout score from a tile that stops before the end (10–10 after 11 rounds)', () => {
    expect(reportShootout(r, 'home')).toBeNull();
    expect(reportToMatch(r, 'home').pens_for).toBeUndefined();
  });
  const kick = (side: 'home' | 'away', scored: boolean) => ({ minute: 120, side, incident: scored ? 4 : 5, player: null, assist: null });
  const goals = r.events.filter((e) => e.incident === 0);
  it('scores a shootout that ends on its last kick — ours first', () => {
    // 5 each: home 4/5, away 3/5 → 4–3, decided on the 10th kick.
    const kicks = [true, true, true, false, true].flatMap((h, i) => [kick('home', h), kick('away', [true, true, false, true, false][i])]);
    const done = { ...r, events: [...goals, ...kicks] };
    expect(reportShootout(done, 'home')).toEqual({ pens_for: 4, pens_against: 3 });
    expect(reportShootout(done, 'away')).toEqual({ pens_for: 3, pens_against: 4 });
    expect(reportToMatch(done, 'away')).toMatchObject({ pens_for: 3, pens_against: 4 });
    // Decided early: home 3/3, away 0/3 → over after the 6th kick.
    const early = [kick('home', true), kick('away', false), kick('home', true), kick('away', false), kick('home', true), kick('away', false)];
    expect(reportShootout({ ...r, events: early }, 'home')).toEqual({ pens_for: 3, pens_against: 0 });
    // Sudden death: 5–5, then 6th round home scores, away misses.
    const sd = [...Array.from({ length: 5 }, () => [kick('home', true), kick('away', true)]).flat(), kick('home', true), kick('away', false)];
    expect(reportShootout({ ...r, events: sd }, 'home')).toEqual({ pens_for: 6, pens_against: 5 });
  });
  it('gives nothing when kicks run on past the end, or without the "p"', () => {
    const over = [kick('home', true), kick('away', false), kick('home', true), kick('away', false), kick('home', true), kick('away', false), kick('home', true)];
    expect(reportShootout({ ...r, events: over }, 'home')).toBeNull();
    expect(reportShootout({ ...r, shootout: false }, 'home')).toBeNull();
  });
  it('the report fills a recorded match its shootout, never over one it has', () => {
    const kicks = [kick('home', true), kick('away', false), kick('home', true), kick('away', false), kick('home', true), kick('away', false)];
    const done = { ...r, events: [...goals, ...kicks] };
    expect(mergeReportIntoMatch({ goals_for: 1, goals_against: 1, players: [] }, done, 'home')).toMatchObject({ pens_for: 3, pens_against: 0 });
    expect(mergeReportIntoMatch({ goals_for: 1, goals_against: 1, players: [], pens_for: 5, pens_against: 4 }, done, 'home')).toMatchObject({ pens_for: 5, pens_against: 4 });
  });
});

describe('a tile cut at 10 events by the old line filter (Bnei Ein Mahil 1-14 Maccabi Haifa)', () => {
  const r = parseMatchReport(fixture('report-cup-ein-mahil-14-1'))!;
  // Plugins before 0.8.4 matched the tile's rows with \d+, so rows A–F
  // (the 11th–16th event) never arrived — this payload came from one.
  it('lists only the first 10 of 15 goals, so ours never add up', () => {
    expect(r.events).toHaveLength(10);
    expect(reportGoals(r, 'away')).toBeNull();
  });
  it('their side does add up, so their scorer still lands', () => {
    expect(reportOppositionGoals(r, 'away')).toEqual([{ scorer_name: 'Khalifa', minute: 47, is_penalty: false }]);
    const m = reportToMatch(r, 'away');
    expect(m.opposition_goal_events).toEqual([{ scorer_name: 'Khalifa', minute: 47, is_penalty: false }]);
    // …but never our goals, so an incomplete tile still creates no match.
    expect(m).not.toHaveProperty('goal_events');
  });
  it('and gives nothing when their goals are missing from the tile', () => {
    expect(reportOppositionGoals({ ...r, homeGoals: 2 }, 'away')).toBeNull();
    expect(reportOppositionGoals({ ...r, events: r.events.map((e) => ({ ...e, incident: 9 })) }, 'away')).toBeNull();
  });
});

describe('an own goal in the tile — incident 1 (Nice 1-4 Maccabi Haifa)', () => {
  const r = parseMatchReport(fixture('report-ucl-nice-own-goal'))!;
  it('sits on the side it counts for, with the other team\'s player', () => {
    const og = r.events.find((e) => e.incident === 1)!;
    expect(og).toMatchObject({ minute: 81, side: 'away' });
    expect(r.players.find((p) => p.fullName === og.player?.full)?.side).toBe('home');
    expect(unknownEventCodes(r)).toEqual([]);
  });
  it('counts toward our score as an own goal, and Nice\'s scorer still lands', () => {
    const g = reportGoals(r, 'away')!;
    expect(g.goal_events.map((e) => [e.minute, e.player_name, e.is_own_goal])).toEqual([
      [4, 'Summerville', false], [70, 'Daðason', false], [81, 'Youssouf', true], [92, 'Summerville', false],
    ]);
    expect(g.opposition_goal_events).toEqual([{ scorer_name: 'Diop', minute: 33, is_penalty: false }]);
  });
  it('from their side, our goals are not their scorers', () => {
    const g = reportGoals(r, 'home')!;
    expect(g.goal_events.map((e) => e.player_name)).toEqual(['Diop']);
    expect(g.opposition_goal_events.map((e) => e.scorer_name)).toEqual(['Summerville', 'Daðason', 'Summerville']);
  });
});

describe('a UEFA report — the team blocks sit elsewhere (Maccabi Haifa 2-1 Ferencváros)', () => {
  const r = parseMatchReport(fixture('report-ucl-ferencvaros'))!;
  it('finds home and away by their managers, not by position', () => {
    expect(r).toMatchObject({
      homeTeam: 'Maccabi Haifa', awayTeam: 'Ferencváros', homeGoals: 2, awayGoals: 1,
      homeManager: 'D. Fisher', awayManager: 'B. Borbély', date: '2026-08-04',
    });
  });
  it('and its goals add up', () => {
    const g = reportGoals(r, 'home')!;
    expect(g.goal_events.map((e) => [e.minute, e.player_name, e.assist_player_name])).toEqual([[16, 'Mora', 'Gandelman'], [22, 'Abada', 'Gabay']]);
    expect(g.opposition_goal_events).toEqual([{ scorer_name: 'Birmančević', minute: 85, is_penalty: false }]);
  });
});

describe('card minutes from the Player Stats Time column', () => {
  const base = 'x/MatchResult1/0';
  const row = (k: string) => `x/TeamFormationHomeCarousel1/y/AllPlayerStats2/TileVariables3/0/items0/${k}`;
  const ps = (k: string) => `x/PlayerStatsExpanded1/0/BindingRemapper2/StreamedTable5/Items/${k}`;
  const lines = parseBindingLines([
    `${base}/Fixture/Result = 1 - 1`,
    `${row('1')}/2/row/Player/ShirtName = Shtaifman`, `${row('1')}/row/TotalRating = 7.0`, `${row('1')}/row/YellowCardedInMatch = True`, `${row('1')}/row/IncidentType = 3`,
    `${row('2')}/2/row/Player/ShirtName = Abada`, `${row('2')}/row/TotalRating = 6.7`, `${row('2')}/row/RedCardedInMatch = True`, `${row('2')}/row/IncidentType = 4`,
    `${row('3')}/2/row/Player/ShirtName = Daðason`, `${row('3')}/row/TotalRating = 6.7`, `${row('3')}/row/YellowCardedInMatch = True`, `${row('3')}/2/WasSubbedOn = True`, `${row('3')}/row/MatchTime = 71`, `${row('3')}/row/IncidentType = 1`,
    `${ps('1')}/2/binding/Name = Shtaifman`, `${ps('1')}/2/3/Person/UniqueId = 2000515602`, `${ps('1')}/binding/IncidentType = 3`, `${ps('1')}/binding/MatchTime = 49`,
    `${ps('2')}/2/binding/Name = Abada`, `${ps('2')}/2/3/Person/UniqueId = 42102601`, `${ps('2')}/binding/IncidentType = 4`, `${ps('2')}/binding/MatchTime = 8`, `${ps('2')}/binding/DistanceRan = 1.2`,
    `${ps('3')}/2/binding/Name = Daðason`, `${ps('3')}/binding/IncidentType = 1`, `${ps('3')}/binding/MatchTime = 71`,
  ]);
  const report = parseMatchReport(lines)!;
  const q = (n: string) => report.players.find((x) => x.name === n)!;
  it('a red gives its minute — and so his minutes', () => {
    expect(q('Abada')).toMatchObject({ redMinute: 8, fmId: 42102601 });
    expect(reportMinutes(q('Abada'))).toMatchObject({ started: true, minutes_played: 8 });
    expect(reportPlayers(report, 'home').find((x: any) => x.name === 'Abada')).toMatchObject({ red_card_minute: 8, minutes_played: 8 });
  });
  it("a booked player's row shows the yellow's minute", () => {
    expect(q('Shtaifman')).toMatchObject({ yellowMinute: 49 });
    expect(reportPlayers(report, 'home').find((x: any) => x.name === 'Shtaifman')).toMatchObject({ yellow_card_minute: 49 });
  });
  it('a substitution hides the booking — no yellow minute then', () => {
    expect(q('Daðason')).toMatchObject({ yellowMinute: null, subMinute: 71 });
  });
});

describe('parseMatchReport — an old match (Vardar 0-10, July)', () => {
  const r = parseMatchReport(fixture('report-vardar-old'))!;
  it('still carries ratings and stats', () => {
    expect(r).toMatchObject({ date: '2026-07-21', homeTeam: 'Vardar', awayTeam: 'Maccabi Haifa', homeGoals: 0, awayGoals: 10, competition: 'UEFA Champions League' });
    const abada = r.players.find((x) => x.side === 'away' && x.name === 'Abada')!;
    expect(abada.rating).toBe(10);
    expect(r.away.passesCompleted).toBe(463);
    expect(r.players.find((x) => x.name === 'Cuestas')!.fullName).toBe('Manuel Cuestas');
  });
});

describe('FM27 — the report laid out anew (Maccabi Haifa 2-2 Ironi Tiberias, Toto Cup)', () => {
  // FM27 drops the MatchResult level: the card's own Fixture, a header
  // block, one team's player table, the stats tile and the events tile.
  const r = parseMatchReport(fixture('fm27-report-toto-tiberias'))!;

  it('reads the fixture and the header', () => {
    expect(r).toMatchObject({
      date: '2026-07-25', homeTeam: 'Maccabi Haifa', awayTeam: 'Ironi Tiberias', homeGoals: 2, awayGoals: 2,
      shootout: false, competition: 'Gvia HaToto Al', stadium: 'Haifa International Stadium', weather: 'Breezy',
      // Named in full on FM27's report, kept the FM26 way.
      homeManager: 'D. Fisher', awayManager: 'A. Ziv',
    });
    expect(r.playerOfTheMatch?.fullName).toBe('Samir Farhud-Yakubyan');
  });

  it("reads our table — names as the recorder keys them, no cards / subs", () => {
    const ours = r.players.filter((x) => x.side === 'home');
    expect(ours).toHaveLength(13);
    expect(ours.every((p) => p.keyStatsOnly && !p.lineupOnly && p.fmId == null)).toBe(true);
    const p = (name: string) => ours.find((x) => x.name === name)!;
    expect(p('Glazer')).toMatchObject({ fullName: 'Omri Glazer', rating: 6.35 });
    expect(p('Dasa')).toMatchObject({ rating: 7.51, goals: 1 });
    expect(p('Mohamed')).toMatchObject({ assists: 1, fullName: 'Ali Mohamed Mohamed El Fazaz' });
    expect(p('Neta Lavi').rating).toBe(6.95);
    expect(p('Silva Kani').rating).toBeNull(); // unused sub
    // Cards and substitutions aren't on the row: no minutes, no card counts.
    expect(reportMinutes(p('Dasa'))).toBeNull();
    expect(reportPlayers(r, 'home').find((x) => x.name === 'Dasa')).not.toHaveProperty('yellow_cards');
  });

  it('reads both teams from the stats tile', () => {
    expect(r.home).toMatchObject({ possession: 55, shots: 14, shotsOnTarget: 4, corners: 9, yellowCards: 3, passesCompleted: 560 });
    expect(r.away).toMatchObject({ possession: 45, shots: 7, shotsOnTarget: 3, clearCutChances: 2 });
    expect(r.home.xg).toBeCloseTo(0.98, 2);
  });

  it('reads the events tile (items1, no MatchEvents level) into every goal', () => {
    expect(r.events.map((e) => [e.minute, e.side, e.incident])).toEqual([[17, 'home', 0], [24, 'home', 0], [27, 'away', 0], [94, 'away', 0]]);
    expect(reportGoals(r, 'home')).toEqual({
      goal_events: [
        { player_name: 'Dasa', assist_player_name: 'Mohamed', minute: 17, is_own_goal: false, is_penalty: false },
        { player_name: 'Toklomati', assist_player_name: 'Bruninho', minute: 24, is_own_goal: false, is_penalty: false },
      ],
      // Their rows aren't on our table — the tile's name, as the recorder keys it.
      opposition_goal_events: [
        { scorer_name: 'Miranyan', minute: 27, is_penalty: false },
        { scorer_name: 'Farhud', minute: 94, is_penalty: false },
      ],
    });
  });

  it("fills the recorded match's ratings by name", () => {
    const merged = mergeReportIntoMatch({ players: [{ name: 'Glazer', fm_id: 42058059, minutes_played: 90 }, { name: 'Dasa', fm_id: 42017841, minutes_played: 90 }] }, r, 'home');
    expect(merged.players).toEqual([
      { name: 'Glazer', fm_id: 42058059, minutes_played: 90, rating: 6.35 },
      { name: 'Dasa', fm_id: 42017841, minutes_played: 90, rating: 7.51 },
    ]);
    expect(merged.opponent_manager).toBe('A. Ziv');
  });

  it('the View Stats window adds the advanced stats (the report stays underneath)', () => {
    const a = parseMatchReport(fixture('fm27-advanced-stats-tiberias'))!;
    expect(a.players.filter((x) => x.side === 'home')).toHaveLength(13);
    expect(a.home).toMatchObject({ passesAttempted: 615, offsides: 4, longShots: 7, woodwork: 1, finalThirdPasses: 105, ballShare: 57 });
    expect(a.away).toMatchObject({ passesAttempted: 521, offsides: 2, crossesAttempted: 25 });
    expect(a.home.npxg).toBeCloseTo(0.98, 2);
  });

  it("rates their XI from the formation tile, and the shot map splits each side's shots", () => {
    const them = r.players.filter((x) => x.side === 'away');
    expect(them).toHaveLength(11);
    expect(them.find((x) => x.name === 'Ghanem')).toMatchObject({ rating: 7.92, shirt: 10, lineupOnly: true });
    expect(them.find((x) => x.name === 'Miranyan')).toMatchObject({ goals: 1 });
    expect(r.home).toMatchObject({ shotsOnTarget: 4, shotsOffTarget: 4, shotsSaved: 2, shotsBlocked: 6 });
    expect(r.away).toMatchObject({ shotsOnTarget: 3, shotsOffTarget: 1, shotsSaved: 1, shotsBlocked: 3 });
    const m = reportToMatch(r, 'home');
    expect(m.fm_info).toEqual({ weather: 'Breezy', potm: 'Samir Farhud', potm_rating: 7.94 });
    expect((m.fm_opposition_players as any[])[0]).toEqual({ name: 'Sharon', full_name: 'Ido Sharon', shirt: 22, rating: 6.22, goals: 0, assists: 0, red: false, sub: false });
  });

  it('is recognised as a report', () => {
    expect(parseScreen(fixture('fm27-report-toto-tiberias')).map((s) => s.kind)).toEqual(['match_report']);
  });
});

describe("FM 27.2.1's report (Maccabi Haifa 3-2 Hapoel Be'er-Sheva, State Cup, after extra time)", () => {
  // 27.2.1 moved the card's fixture under its variables:
  // ./<card>/2/SpeakToVariables7/BindingVariables5/8/Fixture/Result.
  const lines = fixture('fm27-report-state-cup-beer-sheva');
  const r = parseMatchReport(lines)!;

  it('reads the score, date and header', () => {
    expect(r).toMatchObject({
      date: '2027-05-19', homeTeam: 'Maccabi Haifa', awayTeam: "Hapoel Be'er-Sheva", homeGoals: 3, awayGoals: 2,
      competition: 'Gvia HaMedina', stadium: 'Ramat-Gan', homeManager: 'D. Fisher', awayManager: 'R. Prosinečki',
    });
    expect(r.playerOfTheMatch).toMatchObject({ name: 'Pedro Brazão' });
    expect(r.home).toMatchObject({ possession: 55, shots: 21, shotsOnTarget: 12 });
  });

  it('reads both formation tiles and the five goals', () => {
    expect(r.players.filter((p) => p.side === 'home')).toHaveLength(11);
    expect(r.players.filter((p) => p.side === 'away')).toHaveLength(11);
    expect(r.players.find((p) => p.name === 'Pedro Brazão')?.rating).toBe(8.06);
    expect(r.events.map((e) => [e.minute, e.side, e.incident])).toEqual([[41, 'home', 2], [67, 'away', 0], [78, 'away', 0], [90, 'home', 0], [96, 'home', 0]]);
  });

  it('is kept by the line filter and read as a report', () => {
    // The home screen's calendar stays bound underneath: the schedule too.
    expect(parseScreen(lines.filter((l) => SCREEN_LINE_FILTER.test(l.path))).map((s) => s.kind)).toEqual(['match_report', 'schedule']);
  });
});

describe('FM 27.2.1 moved the competition and the schedule', () => {
  it("names a table's competition from the card's new place", () => {
    const t = parseLeagueTables(fixture('fm27-2721-table-ligat-haal'));
    expect(t[0]).toMatchObject({ competition: "Ligat Ha'Al", stage: 'League Table' });
    expect(t[0].rows[0]).toMatchObject({ team: 'Maccabi Haifa', played: 35, points: 82 });
  });

  it("names a cup round's competition from the card's new place", () => {
    expect(parseKnockoutRound(fixture('fm27-2721-knockout-state-cup-semis'))).toMatchObject({ competition: 'Gvia HaMedina', stage: 'Semi Final' });
  });

  it("reads the Player Stats screen beside the report card bound under it", () => {
    const kinds = parseScreen(fixture('fm27-2721-player-stats-beer-sheva').filter((l) => SCREEN_LINE_FILTER.test(l.path))).map((s) => s.kind);
    expect(kinds).toContain('match_report');
    expect(kinds).toContain('player_match_stats');
  });

  it("reads the home screen's week calendar as the schedule", () => {
    const s = parseSchedule(fixture('fm27-2721-home-calendar').filter((l) => SCREEN_LINE_FILTER.test(l.path)))!;
    expect(s.fixtures).toEqual([
      { date: '2027-05-19', opponent: "Hapoel Be'er-Sheva", venue: 'neutral', competition: 'Gvia HaMedina Winner', kickoff: null, played: true, result: null },
      { date: '2027-05-22', opponent: 'Beitar Jerusalem', venue: 'home', competition: 'Ligat TOTO Winner', kickoff: null, played: false, result: null },
    ]);
  });
});

describe("FM27's Player Stats screen (Ironi Kiryat Shmona 1-1 Maccabi Haifa, Toto Cup)", () => {
  // The last of six tab presses — each tab loads more columns.
  const st = parsePlayerMatchStats(fixture('fm27-player-stats-kiryat-shmona'))!;

  it('reads every player with his FM id, shirt, rating and ~50 numbers', () => {
    expect(st).toMatchObject({ kind: 'player_match_stats', home: false });
    expect(st.players).toHaveLength(20);
    const p = (name: string) => st.players.find((x) => x.name === name)!;
    expect(p('Omri Glazer')).toMatchObject({ fmId: 42058059, shirt: 55, rating: 6.87 });
    expect(p('Omri Glazer').stats).toMatchObject({ TotalSaves: 8, ShotsFaced: 7, SavesParried: 4, SavesHeld: 4, Conceded: 1, ShortPassesCompleted: 24 });
    expect(p('Silva Kani')).toMatchObject({ fmId: 2000015129, goals: 1, rating: 7.87 });
    expect(p('Idan Toklomati')).toMatchObject({ assists: 1, fullName: 'Idan Toklomati-Gorno' });
    expect(p('Pedro Brazão').fmId).toBe(83261936);
    expect(Object.keys(p('Neta Lavi').stats).length).toBeGreaterThanOrEqual(45);
    // Rating, goals and assists have their own columns.
    expect(p('Neta Lavi').stats).not.toHaveProperty('TotalRating');
    expect(p('Tsunami').rating).toBeNull(); // didn't come on
  });

  it('is recognised as its own screen', () => {
    expect(parseScreen(fixture('fm27-player-stats-kiryat-shmona')).map((s) => s.kind)).toEqual(['player_match_stats']);
  });

  it('finds its match by the ratings — by FM id, else by name — and never guesses', () => {
    const row = (match_id: number, name: string, rating: number, fm_id: number | null = null, goals = 0, assists = 0) => ({ match_id, name, rating, fm_id, goals, assists });
    const ours = [
      row(7, 'Glazer', 6.87, 42058059), row(7, 'Silva Kani', 7.87, null, 1), row(7, 'Toklomati', 7.06, null, 0, 1),
      row(7, 'Neta Lavi', 6.98), row(7, 'Goldberg', 7.13),
      row(8, 'Glazer', 6.5, 42058059), row(8, 'Neta Lavi', 7.2), row(8, 'Goldberg', 7.13),
    ];
    expect(pickStatsMatch(st, ours)).toBe(7);
    // Too few agreeing ratings: no answer.
    expect(pickStatsMatch(st, ours.filter((r) => r.match_id === 8))).toBeNull();
  });

  it('finds a match made from its report — surnames, no FM ids — by the screen\'s full names', () => {
    const played = st.players.filter((p) => p.rating != null);
    const fromReport = played.map((p) => ({
      match_id: 21, name: appName(initialSurname(p.name) ?? p.name), fm_id: null, rating: p.rating, goals: p.goals, assists: p.assists,
    }));
    expect(fromReport.some((r) => r.name === 'Jehezkel')).toBe(true);
    expect(pickStatsMatch(st, fromReport)).toBe(21);
  });

  it('finds a match saved without ratings by who played and their goals / assists', () => {
    // The screen's rated players, stored at the whistle with rating 0.
    const played = st.players.filter((p) => p.rating != null);
    const unrated = (match_id: number, tweak?: (p: typeof played[number]) => Partial<{ goals: number }>) =>
      played.map((p) => ({ match_id, name: p.name, fm_id: p.fmId, rating: 0, goals: p.goals, assists: p.assists, ...(tweak ? tweak(p) : {}) }));
    expect(pickStatsMatch(st, unrated(11))).toBe(11);
    // Someone's goals differ: not this match.
    expect(pickStatsMatch(st, unrated(12, (p) => (p.goals ? { goals: 0 } : {})))).toBeNull();
    // Two unrated matches that fit equally: no guess.
    expect(pickStatsMatch(st, [...unrated(11), ...unrated(13)])).toBeNull();
    // A rated match that fits wins over an unrated one.
    const rated = played.map((p) => ({ match_id: 14, name: p.name, fm_id: p.fmId, rating: p.rating, goals: p.goals, assists: p.assists }));
    expect(pickStatsMatch(st, [...unrated(11), ...rated])).toBe(14);
    // Too few of the screen's players in the match: no answer.
    expect(pickStatsMatch(st, unrated(15).slice(0, 5))).toBeNull();
  });
});

describe("statsScreenMinutes — FM27's Player Stats Time column", () => {
  const P = (fmId: number, rating: number | null, incident: number | null, matchTime: number | null) =>
    ({ fmId, name: `P${fmId}`, fullName: null, shirt: null, rating, goals: 0, assists: 0, stats: {}, incident, matchTime });
  // Maccabi Haifa 4-1 (31 Oct): five changes, one player on at 45 and off at 65.
  const screen = { kind: 'player_match_stats' as const, home: true, players: [
    P(1, 6.78, 0, null),   // keeper, 90
    P(2, 8.02, 2, 65),     // off 65
    P(3, 7.01, 3, 30),     // booked, 90
    P(4, 6.45, 2, 45),     // off 45
    P(5, 6.75, 1, 65),     // on 65
    P(6, 7.19, 1, 65),
    P(7, 6.84, 1, 74),     // on 74
    P(8, 6.77, 2, 74),     // off 74
    P(9, 7.41, 2, 65),
    P(10, 6.83, 1, 65),
    P(11, 6.76, 6, 65),    // on 45 (for P4), off 65
    P(12, null, 0, null),  // unused
  ] };
  const m = statsScreenMinutes(screen);
  it('reads starters, subs and bookings', () => {
    expect(m.get(1)).toEqual({ started: true, minutes_played: 90, sub_on_minute: null, sub_off_minute: null });
    expect(m.get(2)).toMatchObject({ started: true, minutes_played: 65, sub_off_minute: 65 });
    expect(m.get(3)).toMatchObject({ started: true, minutes_played: 90 });
    expect(m.get(7)).toMatchObject({ started: false, minutes_played: 16, sub_on_minute: 74 });
    expect(m.has(12)).toBe(false);
  });
  it('works out when an on-and-off player came on', () => {
    expect(m.get(11)).toEqual({ started: false, minutes_played: 20, sub_on_minute: 45, sub_off_minute: 65 });
  });
  it('leaves him unknown when it can\'t be told', () => {
    const unsure = statsScreenMinutes({ ...screen, players: screen.players.filter((p) => p.fmId !== 4) });
    expect(unsure.has(11)).toBe(false);
  });
});

describe('appName / initialSurname', () => {
  it('drops the initial the way the recorder does', () => {
    expect(appName('O. Glazer')).toBe('Glazer');
    expect(appName('Neta Lavi')).toBe('Neta Lavi');
    expect(appName('Bruninho')).toBe('Bruninho');
  });
  it("shortens a manager's full name", () => {
    expect(initialSurname('Daniel Fisher')).toBe('D. Fisher');
    expect(initialSurname('D. Fisher')).toBe('D. Fisher');
    expect(initialSurname('Pep')).toBe('Pep');
  });
});

describe('parseLeagueTables', () => {
  it("reads all 14 rows of Ligat Ha'Al", () => {
    const [t] = parseLeagueTables(fixture('table-ligat-haal'));
    expect(t.competition).toBe("Ligat Ha'Al");
    expect(t.rows).toHaveLength(14);
    expect(t.rows[0]).toEqual({ position: 1, team: 'Maccabi Haifa', played: 24, won: 23, drawn: 1, lost: 0, goalsFor: 99, goalsAgainst: 14, goalDifference: 85, points: 70 });
    expect(t.rows[13]).toMatchObject({ position: 14, team: 'Hapoel Jerusalem', points: 9 });
  });
  it('reads all 36 rows of the UCL league phase, even off-screen ones', () => {
    const [t] = parseLeagueTables(fixture('table-ucl-league-phase'));
    expect(t).toMatchObject({ competition: 'UEFA Champions League', stage: 'League Phase' });
    expect(t.rows).toHaveLength(36);
    expect(t.rows[3]).toMatchObject({ position: 4, team: 'Maccabi Haifa', points: 16, goalsFor: 22 });
  });
});

describe('parseKnockoutRound', () => {
  it('reads played ties with aggregates and the shoot-out', () => {
    const k = parseKnockoutRound(fixture('ko-ucl-playoff'))!;
    expect(k.stage).toBe('Knock Out Play Off Round');
    expect(k.ties).toHaveLength(8);
    expect(k.ties.find((t) => t.away === 'Roma')).toEqual({
      home: 'Club Brugge', away: 'Roma', homeScore: 0, awayScore: 2, aggregateHome: 1, aggregateAway: 4, decidedOnPenalties: false, winner: 'away',
    });
    expect(k.ties.find((t) => t.home === 'Chelsea')).toMatchObject({ aggregateHome: 3, aggregateAway: 3, decidedOnPenalties: true, winner: 'away' });
  });
  it('reads an unplayed draw the right way round', () => {
    const k = parseKnockoutRound(fixture('ko-ucl-r16-draw'))!;
    expect(k.stage).toBe('Round of 16');
    expect(k.ties.find((t) => t.away === 'Maccabi Haifa')).toEqual({
      home: 'Roma', away: 'Maccabi Haifa', homeScore: null, awayScore: null, aggregateHome: null, aggregateAway: null, decidedOnPenalties: false, winner: null,
    });
  });
});

describe('a domestic cup round — the State Cup\'s Fourth Round (32 teams)', () => {
  const k = parseKnockoutRound(fixture('ko-state-cup-fourth-round'))!;
  it('reads all 16 one-match ties, extra time included', () => {
    expect(k).toMatchObject({ competition: 'Gvia HaMedina', stage: 'Fourth Round' });
    expect(k.ties).toHaveLength(16);
    expect(k.ties.find((t) => t.away === 'Maccabi Haifa')).toMatchObject({ home: 'Hapoel Acre', homeScore: 0, awayScore: 4, winner: 'away' });
    expect(k.ties.find((t) => t.home === 'Hapoel Afula')).toMatchObject({ homeScore: 2, awayScore: 3, winner: 'away' });
  });
  it('is the 32-team bracket round by its size; bigger rounds come before the bracket', () => {
    expect(cupRoundKey(k.stage, k.ties.length)).toBe('r32');
    expect(cupRoundKey('Fifth Round', 8)).toBe('r16');
    expect(cupRoundKey('Quarter Finals', 4)).toBe('qf');
    expect(cupRoundKey('Final', 1)).toBe('final');
    expect(cupRoundKey('Third Round', 32)).toBeNull();
  });
});

describe('a cup\'s group stage — the Toto Cup\'s groups screen', () => {
  const tables = parseLeagueTables(fixture('table-toto-cup-groups'));
  it('reads every group as its own table, named and in order', () => {
    expect(tables.map((t) => [t.competition, t.stage, t.group, t.rows.length])).toEqual([
      ['Gvia HaToto Al', 'Group Stage', 'Group A', 5],
      ['Gvia HaToto Al', 'Group Stage', 'Group B', 5],
    ]);
    expect(tables[0].rows[0]).toMatchObject({ position: 1, team: 'Maccabi Netanya', played: 4, won: 3, drawn: 1, lost: 0, goalsFor: 8, goalsAgainst: 3, points: 10 });
    expect(tables[1].rows[4]).toMatchObject({ position: 5, team: 'S.C. Ashdod', points: 1 });
  });
  it('the league table has no group', () => {
    expect(parseLeagueTables(fixture('table-ligat-haal'))[0].group).toBeUndefined();
  });
});

describe("FM27's cup knockout round — the ties hang off the screen card", () => {
  it('reads the Toto Cup semi-finals, home side first, unplayed', () => {
    const ko = parseKnockoutRound(fixture('fm27-knockout-toto-semis'))!;
    expect(ko).toMatchObject({ competition: 'Gvia HaToto Al', stage: 'Semi Final' });
    expect(ko.ties.map((t) => [t.home, t.away, t.homeScore, t.winner])).toEqual([
      ['Hapoel Tel-Aviv', 'Maccabi Haifa', null, null],
      ["Hapoel Be'er-Sheva", 'Maccabi Petach-Tikva', null, null],
    ]);
    expect(parseScreen(fixture('fm27-knockout-toto-semis')).map((x) => x.kind)).toEqual(['knockout']);
  });
});

describe("FM27's tables — no Stages level, the competition on the screen card", () => {
  it('reads the Toto Cup group stage, both groups', () => {
    const tables = parseLeagueTables(fixture('fm27-table-toto-groups'));
    expect(tables.map((t) => [t.competition, t.stage, t.group, t.rows.length])).toEqual([
      ['Gvia HaToto Al', 'Group Stage', 'Group A', 5],
      ['Gvia HaToto Al', 'Group Stage', 'Group B', 5],
    ]);
    expect(tables[0].rows[0]).toMatchObject({ position: 1, team: 'Maccabi Haifa', played: 3, won: 1, drawn: 2, lost: 0, goalsFor: 7, goalsAgainst: 5, points: 5 });
    expect(tables[1].rows[4]).toMatchObject({ position: 5, team: 'Maccabi Petach-Tikva', points: 2 });
  });
  it('reads the league table (names from LeagueTableName, a points deduction kept)', () => {
    const [t] = parseLeagueTables(fixture('fm27-table-ligat-haal'));
    expect(t).toMatchObject({ competition: "Ligat Ha'Al", stage: 'League Table' });
    expect(t.group).toBeUndefined();
    expect(t.rows).toHaveLength(14);
    expect(t.rows[0]).toMatchObject({ position: 1, team: 'Beitar Jerusalem', played: 0 });
    expect(t.rows[13]).toMatchObject({ team: 'Ironi Tiberias', points: -6 });
    expect(parseScreen(fixture('fm27-table-ligat-haal')).map((x) => x.kind)).toEqual(['league_table']);
  });
});

describe('parseSchedule', () => {
  it("reads the home screen's fixture tile: last results and the next matches", () => {
    const s = parseSchedule(fixture('report-hapoel-jerusalem'))!;
    expect(s.gameDate).toBe('2027-02-21');
    const next = s.fixtures.filter((f) => !f.played);
    expect(next.map((f) => [f.date, f.opponent, f.venue])).toEqual([
      ['2027-02-24', 'Kiryat-Shmona', 'home'],
      ['2027-02-27', 'Maccabi Tel-Aviv', 'away'],
      ['2027-03-03', 'Roma', 'away'],
      ['2027-03-06', 'Hapoel Haifa', 'home'],
      ['2027-03-09', 'Roma', 'home'],
    ]);
    expect(next[0]).toMatchObject({ kickoff: '20:30', result: null });
    expect(next[0].competition).toMatch(/Gvia HaMedina/);
    expect(next[2].competition).toMatch(/Champions League/);
    expect(s.fixtures.filter((f) => f.played).every((f) => f.result && f.date <= '2027-02-21')).toBe(true);
  });
  it("FM27: reads the screen's side tile (no FixtureSchedule) — results and the next matches", () => {
    const s = parseSchedule(fixture('fm27-schedule-tile'))!;
    expect(s.gameDate).toBe('2026-08-29');
    expect(s.fixtures).toHaveLength(20);
    const next = s.fixtures.filter((f) => !f.played);
    expect(next).toHaveLength(12);
    expect(next[0]).toMatchObject({ date: '2026-08-29', opponent: 'Beitar Jerusalem', venue: 'home', competition: 'Ligat TOTO Winner', result: null });
    expect(next[next.length - 1]).toMatchObject({ date: '2026-12-01', opponent: "Hapoel Be'er-Sheva", venue: 'neutral', competition: 'Toto Cup Al' });
    // The first row carries an extra column — still read by what it binds.
    expect(s.fixtures[0]).toMatchObject({ date: '2026-07-22', opponent: 'Portimonense', competition: 'Friendly', played: true, result: '3 - 0' });
    expect(s.fixtures.find((f) => f.date === '2026-08-16')).toMatchObject({ opponent: 'Hapoel Tel-Aviv', venue: 'away', result: '0 - 1' });
  });
  it('FM27 after its 2026-11-28 update: the tile moved one level (…/4/3/A/… → …/4/3/B/…)', () => {
    const s = parseSchedule(fixture('fm27-schedule-tile-moved'))!;
    expect(s.gameDate).toBe('2026-12-29');
    expect(s.fixtures).toHaveLength(19);
    const next = s.fixtures.filter((f) => !f.played);
    expect(next.slice(0, 3).map((f) => [f.date, f.opponent, f.venue])).toEqual([
      ['2027-01-04', "Hapoel Be'er-Sheva", 'home'],
      ['2027-01-09', 'Hapoel Haifa', 'home'],
      ['2027-01-13', 'Hapoel Jerusalem', 'away'],
    ]);
    expect(s.fixtures[0]).toMatchObject({ date: '2026-11-04', opponent: 'Tseirey Kfar Kana', played: true, result: '2 - 0' });
  });
});

describe('parseSquad — Squad → First Team', () => {
  const s = parseSquad(fixture('squad-first-team'))!;
  it('reads all 25 players with FM id, shirt and positions', () => {
    expect(s.players).toHaveLength(25);
    expect(s.players.find((p) => p.fmId === 42058059)).toMatchObject({ name: 'Omri Glazer', shirtNumber: 55, positions: ['GK'] });
    expect(s.players.find((p) => p.name === 'Rayan')).toMatchObject({ fullName: 'Rayan Vitor Simplício Rocha', shirtNumber: 24, fmId: 2000218544 });
    expect(s.players.find((p) => p.name === 'Laurent Abergel')).toMatchObject({ fmPositions: 'D/WB (R), DM, M (C)', positions: ['RB', 'RWB', 'CDM', 'CM'] });
  });
  it("ignores another club's squad", () => {
    const lines = fixture('squad-first-team').map((l) => (l.path.endsWith('Team/IsHuman') ? { ...l, value: 'False' } : l));
    expect(parseSquad(lines)).toBeNull();
  });
});

describe('fmPositions', () => {
  it("maps FM's position strings to the app's codes", () => {
    expect(fmPositions('GK')).toEqual(['GK']);
    expect(fmPositions('D (LC), DM')).toEqual(['LB', 'CB', 'CDM']);
    expect(fmPositions('DM, M (C), AM (RLC)')).toEqual(['CDM', 'CM', 'RW', 'LW', 'CAM']);
    expect(fmPositions('M/AM (R), ST (C)')).toEqual(['RM', 'RW', 'ST']);
    expect(fmPositions('')).toEqual([]);
  });
});

describe('parseTransferHistory — Transfers → Transfer History, 2026/27', () => {
  const h = parseTransferHistory(fixture('transfer-history'))!;
  it('reads the season and both lists', () => {
    expect(h).toMatchObject({ season: '2026/27', year: 2026 });
    expect(h.transfers.filter((t) => t.direction === 'in')).toHaveLength(9);
    expect(h.transfers.filter((t) => t.direction === 'out')).toHaveLength(9);
  });
  it('types each move from the fee and the loan flag', () => {
    const t = (name: string) => h.transfers.find((x) => x.name === name)!;
    expect(t('Crysencio Summerville')).toMatchObject({ direction: 'in', type: 'Bought', club: 'Al-Hilal', fee: 4369499, date: '2026-08-27' });
    expect(t('Rayan')).toMatchObject({ direction: 'in', type: 'Loan', club: 'Bournemouth', fullName: 'Rayan Vitor Simplício Rocha' });
    expect(t('Antonino Gallo')).toMatchObject({ direction: 'in', type: 'Free', club: 'Lecce' });
    expect(t('Jon Morcillo')).toMatchObject({ direction: 'out', type: 'Sold', club: 'Athletic Club', fee: 2982742 });
    expect(t('Mark Golenkov')).toMatchObject({ direction: 'out', type: 'Loan Out', club: 'Maccabi Herzliya', date: '2026-06-22' });
  });
  it('formats fees like the app', () => {
    expect(formatScreenFee(4369499)).toBe('€4.37M');
    expect(formatScreenFee(216992)).toBe('€217K');
    expect(formatScreenFee(0)).toBeNull();
    expect(formatScreenFee(null)).toBeNull();
  });
});

describe('parseScreen', () => {
  it('recognises each screen', () => {
    expect(parseScreen(fixture('report-hapoel-jerusalem')).map((s) => s.kind)).toEqual(['match_report', 'schedule']);
    expect(parseScreen(fixture('table-ligat-haal')).map((s) => s.kind)).toEqual(['league_table']);
    expect(parseScreen(fixture('ko-ucl-playoff')).map((s) => s.kind)).toEqual(['knockout']);
    expect(parseScreen(fixture('squad-first-team')).map((s) => s.kind)).toEqual(['squad']);
    expect(parseScreen(fixture('transfer-history')).map((s) => s.kind)).toEqual(['transfers']);
  });
  it("the plugin's C# filter is the same regex", () => {
    const cs = readFileSync(join(__dirname, '../plugin/FMTrackerBridge/ScreenCapture.cs'), 'utf8').match(/LineFilter = new\(\s*@"(.*)",/)![1];
    expect(cs).toBe(SCREEN_LINE_FILTER.source.replace(/\\\//g, '/'));
  });
  it('the filter keeps everything the parsers read', () => {
    const lines = fixture('report-hapoel-jerusalem');
    expect(filterScreenLines(lines)).toHaveLength(lines.length);
  });
});

describe('knockoutRoundKey', () => {
  it("maps FM's stage names", () => {
    expect(knockoutRoundKey('Knock Out Play Off Round')).toBe('playoff');
    expect(knockoutRoundKey('Round of 16')).toBe('r16');
    expect(knockoutRoundKey('Quarter-Finals')).toBe('qf');
    expect(knockoutRoundKey('Semi Finals')).toBe('sf');
    expect(knockoutRoundKey('Final')).toBe('final');
    expect(knockoutRoundKey('League Phase')).toBeNull();
  });
});

describe('report → match', () => {
  const report = parseMatchReport(fixture('report-vardar-old'))!;

  it('builds our side of an old match for back-fill', () => {
    const m = reportToMatch(report, 'away');
    expect(m).toMatchObject({
      opponent: 'Vardar', competition: 'UEFA Champions League', match_date: '2026-07-21',
      goals_for: 10, goals_against: 0, venue: 'away', stadium: 'National Arena Todor Proeski',
      possession: 57, total_shots: 34, shots_on_target: 16, xg: 4.84, pass_accuracy: 90, clear_cut_chances: 4,
    });
    const players = m.players as any[];
    expect(players.every((p) => p.rating > 0)).toBe(true); // unused subs left out
    expect(players.find((p) => p.name === 'Abada')).toMatchObject({ rating: 10, goals: 2, assists: 1 }); // 41' and 90', assist at 25'
  });

  it('completes the recorded match without overriding it', () => {
    const r = parseMatchReport(fixture('report-hapoel-jerusalem'))!;
    const recorded = {
      opponent: 'Hapoel Jerusalem', competition: '', goals_for: 3, goals_against: 0, venue: 'home', possession: 61,
      players: [
        { name: 'Gabay', fm_id: 2000526346, goals: 0, assists: 2, rating: 0 },
        { name: 'Gallo', fm_id: 43297394, goals: 1, assists: 0, rating: 0 },  // sub: matched by name
        { name: 'Daðason', goals: 1, assists: 0, rating: 8.1 },               // already rated: kept
      ],
    };
    const m = mergeReportIntoMatch(recorded, r, 'home');
    expect(m.players.map((p: any) => p.rating)).toEqual([9.32, 7.52, 8.1]);
    expect(m).toMatchObject({ possession: 61, total_shots: 36, xg: 4.05, stadium: 'Haifa International Stadium', competition: "Ligat Ha'Al" });
  });
});

describe('parseReportResult', () => {
  it('reads the score whatever FM puts after it', async () => {
    const { parseReportResult } = await import('./pluginScreens');
    expect(parseReportResult('2 - 1')).toEqual({ home: 2, away: 1, shootout: false });
    expect(parseReportResult('1 - 1 p')).toEqual({ home: 1, away: 1, shootout: true });
    // A match decided in extra time used to give no score at all.
    expect(parseReportResult('2 - 1 aet')).toEqual({ home: 2, away: 1, shootout: false });
    expect(parseReportResult('2 - 1 (a.e.t.)')).toEqual({ home: 2, away: 1, shootout: false });
    expect(parseReportResult('2-1 AET')).toEqual({ home: 2, away: 1, shootout: false });
    expect(parseReportResult('0 – 0 pens')).toEqual({ home: 0, away: 0, shootout: true });
    // FM27 marks extra time before the score (the user's Hapoel Tel-Aviv report).
    expect(parseReportResult('e 2 - 1')).toEqual({ home: 2, away: 1, shootout: false });
    expect(parseReportResult('p 1 - 1')).toEqual({ home: 1, away: 1, shootout: true });
    expect(parseReportResult('vs')).toBeNull();
    expect(parseReportResult('')).toBeNull();
    expect(parseReportResult(undefined)).toBeNull();
  });
});

describe("a friendly's report (Bnei Reineh 1-3 Maccabi Haifa, FM 27.2.1)", () => {
  it('is read as a friendly, so it is left out', () => {
    const r = parseMatchReport(fixture('fm27-2721-report-friendly-reineh').filter((l) => SCREEN_LINE_FILTER.test(l.path)));
    expect(r?.competition).toBe('Friendly');
    expect([r?.homeGoals, r?.awayGoals]).toEqual([1, 3]);
    expect(isFriendlyCompetition(r?.competition)).toBe(true);
    expect(isFriendlyCompetition("Ligat Ha'Al")).toBe(false);
    expect(isFriendlyCompetition(undefined)).toBe(false);
  });
});
