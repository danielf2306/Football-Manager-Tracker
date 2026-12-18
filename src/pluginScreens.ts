/* ──────────────────────────────────────────────────────────────────────────
   pluginScreens — reads FM26 UI screens the in-game plugin sends.

   FM26 binds everything a screen shows into a tree of named nodes; the
   plugin flattens it to "path = value" lines (the same format as the
   bindings-hotkey-*.txt dumps) and sends the lines that match
   SCREEN_LINE_FILTER. All the knowledge of WHERE FM keeps a rating, a
   table row or a cup tie lives here, server-side, so an FM update (or
   FM27) is mostly a change to this file — and it is tested against real
   dumps (src/__fixtures__/plugin-screens).

   Screens understood:
     match_report  Full-Time Report / Match Stats of any match (also old
                   ones): every player's rating, goals, assists, cards, the
                   player of the match, stadium, and both teams' stats.
                   FM27 lays the report out anew (parseMatchReport: the
                   "FM27" branches) — one team's players, no cards / subs.
     league_table  Competition → Table (domestic league, UEFA league phase).
     knockout      Competition → a knockout stage (play-off, R16, …).
     schedule      the club's fixture tile (on most screens): next matches.
     squad         Squad → First Team: FM id, shirt number, positions.
     transfers     Transfers → Transfer History: arrivals and departures of
                   the season shown, with club, date, fee and loan flag.
     player_match_stats  FM27's Player Stats screen of a match: one team,
                   every player with his FM id and ~55 numbers (shots, xG,
                   key passes, passes by length, tackles, aerial duels,
                   saves, sprints …). It doesn't say which match — the
                   server finds it by the players' ratings (pickStatsMatch).
   ────────────────────────────────────────────────────────────────────── */

import { sanitizeTeamStats, type MatchTeamStats } from './matchTeamStats';

/** Keep in sync with Plugin's ScreenCapture.LineFilter (C#). */
export const SCREEN_LINE_FILTER =
  /(\/MatchResult\d+\/0\/|AllPlayerStats|\/tactic-positions\d+\/[0-9A-F]+\/2\/5\/(Person\/UniqueId|PlayerIndex)$|(Home|Away)(Team)?Stats\/|\/table\d+\/Items\/|\/Stages\d+\/|StageName$|PanelTitle$|IsPanelActive$|game\/CurrentGameDa(te|y)$|FixtureSchedule\d+\/|\/BindingVariables0\/2\/4\/3\/[0-9A-F]\/0\/6\/3\/[0-9A-F]+\/6\/Items\/[0-9A-F]+\/[0-9A-F]+\/(_remap0\/Fixture\/FixtureDate|Team\/Name|2\/binding\/MatchVenueShort|binding\/HasResult|HasData1\/binding\/ResultLinkableNoSpaces|comp\/ShortName)$|\/playertable\d+\/Items\/[0-9A-F]+\/(.*\/)?(binding\/Name|SquadNumberBlankIfInvalid|PositionCombinedString|Person\/UniqueId|Team\/IsHuman)$|selectedyeartest\/(PropertyValue|DisplayValue)$|\/PlayerStatsExpanded\d+\/.*\/Items\/[0-9A-F]+\/(binding\/[A-Za-z]+|\d+\/binding\/Name|\d+\/3\/Person\/UniqueId)$|\/TileVariables\d+\/IsFixture\d+\/items\d+\/[0-9A-F]+\/(ReportTeamSetter\d+\/)?row\/(TimeString|IncidentType|TeamSelectionIndex|Player\/InitialSurname|Player2\/InitialSurname)$|^\.\/[0-9a-f]{32}[0-9A-F]+\/([0-9A-F]+\/SpeakToVariables\d+\/BindingVariables\d+\/[0-9A-F]+\/)?Fixture\/(Result|FixtureDate)$|\/Fixture\/(PlayerOfTheMatch\/Name|PlayerOfTheMatchRating|Stadium\/NameForComp|Weather\/WeatherWindDescriptionString)$|\/(Home|Away)Team\d+\/(Team\/Name|Fixture\/(Home|Away)TeamManager\/Name)$|\/0\/comp\/Name$|\/(home|away)Stats\/|\/ishometeam$|\/shotmapreference\/Shots[A-Za-z]+$|\/_remap\d+\/(Home|Away)ShotMap$|\/tactic-positions\d+\/[0-9A-F]+\/(Position\/MatchRating|2\/Position\/(Player\/ShirtName|SquadNumber|ScoredInMatch|RedCardedInMatch|MatchWasSubbedOn))$|\/reportteamremapper[0-9A-F]+\/StreamedTable[0-9A-F]+\/Items\/[0-9A-F]+\/(binding\/[A-Za-z]+|\d+\/1\/_remap0\/InitialSurname)$|\/Items\/[0-9A-F]+\/(binding\/[A-Z][A-Za-z]+|[0-9A-F]+\/binding\/Name|[0-9A-F]+\/2\/3\/1\/Person\/UniqueId|[0-9A-F]+\/Player\/SquadNumber)$|\/group-table\d+\/Items\/[0-9A-F]+\/([0-9A-F]+\/)+(row\/LeagueGames(Won|Drawn|Lost)|Team\/LeagueTableName)$|^\.\/[0-9a-f]{32}[0-9A-F]+\/\d+\/\d+\/SpeakToVariables\d+\/BindingVariables\d+(?:\/[0-9A-F]+){0,4}\/comp\/Name$|\/items0\/[0-9A-F]+\/1\/([0-9A-F]+\/(Team\/Name|_remap0\/(Home|Away)Team)|row\/(HomeScore|AwayScore|AggregateHomeScore|AggregateAwayScore|ScoreType|HomeResultType|AwayResultType)|is(Home|Away)TeamGreyedOut)$|\/PlayerReportHeaderRemapper[^\/]*\/([0-9A-F]\/Person\/(Name|DateOfBirth|PositionCombinedStringLong|SquadNumber)|[0-9A-F]\/[0-9A-F]+\/(Nation\/Name|Team\/Name)|PictureTeamRemapper\d+\/[0-9A-F]\/1\/Person\/UniqueId)$|\/table\d+\/Team\/Club\/DomesticDivision\/SeasonTransferInfo\/SeasonTransfers(In|Out)Players$|\/frame-\d+\/Team\/Name$|\/(Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day[0-9A-F]+\/(EventsList\d+\/(day\/Date|items\d+\/[0-9A-F]+\/Event\/(EventType|MatchVenueShort|TeamOpponent\/AbbreviatedName|Competition\/ShortName))|day\/HasDayPassed)$)/;

export interface BindingLine { path: string; value: string }

export function parseBindingLines(input: string | string[]): BindingLine[] {
  const raw = Array.isArray(input) ? input : input.split(/\r?\n/);
  const out: BindingLine[] = [];
  for (let line of raw) {
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('⚽ ')) line = line.slice(2);
    const i = line.indexOf(' = ');
    if (i < 0) continue;
    out.push({ path: line.slice(0, i), value: line.slice(i + 3) });
  }
  return out;
}

export function filterScreenLines(lines: BindingLine[]): BindingLine[] {
  return lines.filter((l) => SCREEN_LINE_FILTER.test(l.path));
}

// ── FM's clickable names ────────────────────────────────────────────────
// A name FM shows as a link is "<base64 link blob><display text>". The blob
// holds the link target (an internal object index after "ferd") and the
// tooltip "Click to view <full name>['s profile]". Its byte length follows
// from the tooltip's own length prefix, which is what separates it from the
// display text (base64 has no terminator when there's no '=' padding).

export interface LinkText { display: string; full: string | null; refIndex: number | null }

const CLICK = Buffer.from('Click to view ');

/**
 * A report's result as FM shows it, home goals first: "2 - 1", "1 - 1 p" (a draw
 * settled on penalties — the score is still 1-1) or a match decided in extra time,
 * which FM27 marks BEFORE the score ("e 2 - 1", seen in the user's game) — any mark
 * before or after it ("2 - 1 aet", "(a.e.t.)" …) is read past. A mark used to leave a
 * report with no score, matched to no match.
 */
export function parseReportResult(raw: string | undefined | null): { home: number; away: number; shootout: boolean } | null {
  if (!raw) return null;
  const text = decodeLinkText(raw).display.replace(/<[^>]*>/g, '').trim();
  const m = text.match(/^(\D{0,12}?)\s*(\d+)\s*[-\u2013]\s*(\d+)(?!\d)(.*)$/);
  if (!m) return null;
  const shootoutMark = (mark: string | undefined) => {
    const letters = (mark ?? '').replace(/[^a-z]/gi, '').toLowerCase();
    return letters === 'p' || letters === 'aetp' || letters.startsWith('pen');
  };
  return { home: Number(m[2]), away: Number(m[3]), shootout: shootoutMark(m[1]) || shootoutMark(m[4]) };
}

export function decodeLinkText(value: string): LinkText {
  // As FM serialises it: \u0001<blob>\u0002<display>\u0001.
  if (value.includes('\u0002')) {
    const [blob, display] = value.replace(/\u0001/g, '').split('\u0002');
    const inner = decodeLinkText(blob.trim());
    return { display: (display ?? '').trim(), full: inner.full, refIndex: inner.refIndex };
  }
  value = value.replace(/\u0001/g, '');
  const m = value.match(/^[A-Za-z0-9+/]+={0,2}/);
  if (!m || m[0].length < 16) return { display: value, full: null, refIndex: null };
  const usable = m[0].length - (m[0].length % 4);
  let bytes: Buffer;
  try { bytes = Buffer.from(m[0].slice(0, usable), 'base64'); } catch { return { display: value, full: null, refIndex: null }; }
  const at = bytes.indexOf(CLICK);
  if (at < 4) return { display: value, full: null, refIndex: null };
  const textLen = bytes.readUInt32LE(at - 4);
  const blobLen = at + textLen;
  const b64Len = Math.ceil(blobLen / 3) * 4;
  if (b64Len > value.length) return { display: value, full: null, refIndex: null };
  const full = bytes.subarray(at + CLICK.length, Math.min(bytes.length, blobLen)).toString('utf8').replace(/'s? profile$/, '');
  const ferd = bytes.indexOf(Buffer.from('ferd'));
  const refIndex = ferd >= 0 && ferd + 8 <= bytes.length ? bytes.readUInt32LE(ferd + 4) & 0xffffff : null;
  return { display: value.slice(b64Len).trim(), full: full || null, refIndex };
}

/** FM's packed date ("GameDate { Data1 = 265696317, … }") → YYYY-MM-DD. */
export function decodeGameDate(value: string | number | null | undefined): string | null {
  const n = typeof value === 'number' ? value : Number(String(value ?? '').match(/Data1\s*=\s*(\d+)/)?.[1] ?? NaN);
  if (!Number.isFinite(n) || n <= 0) return null;
  const year = Math.floor(n / 131072); // >> 17 without 32-bit overflow
  const doy = Math.floor(n / 256) & 0x1ff;
  if (year < 1900 || year > 2300 || doy < 1 || doy > 366) return null;
  const d = new Date(Date.UTC(year, 0, 1));
  d.setUTCDate(doy);
  return d.toISOString().slice(0, 10);
}

const num = (v: string | undefined): number | null => {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const bool = (v: string | undefined) => v === 'True';
const isPortal = (p: string) => p.startsWith('./PortalScreen');

// ── match report ────────────────────────────────────────────────────────

export interface TeamStats {
  possession?: number; xg?: number; npxg?: number; shots?: number; shotsOnTarget?: number; shotsOffTarget?: number; shotsSaved?: number;
  clearCutChances?: number; corners?: number; fouls?: number; yellowCards?: number; redCards?: number;
  offsides?: number; passesCompleted?: number; passesAttempted?: number; passAccuracy?: number;
  crossesCompleted?: number; crossesAttempted?: number; crossAccuracy?: number;
  headersWon?: number; headersAttempted?: number; tacklesWon?: number; tacklesAttempted?: number;
  longShots?: number; woodwork?: number; shotsBlocked?: number; finalThirdPasses?: number;
  progressivePasses?: number; ballShare?: number; oppda?: number; distance?: number; averageRating?: number;
}

const STAT_KEYS: Record<string, keyof TeamStats> = {
  TotalPossession: 'possession', ExpectedGoals: 'xg', NonPenaltyExpectedGoals: 'npxg',
  TotalShots: 'shots', ShotsOnTarget: 'shotsOnTarget', ChancesCreated: 'clearCutChances',
  Corners: 'corners', FoulsMade: 'fouls', YellowCards: 'yellowCards', RedCards: 'redCards',
  Offsides: 'offsides', PassCompleted: 'passesCompleted', PassAttempts: 'passesAttempted',
  PassCompletionPercentage: 'passAccuracy', CrossesCompleted: 'crossesCompleted', CrossAttempts: 'crossesAttempted',
  CrossCompletionPercentage: 'crossAccuracy', HeaderCompleted: 'headersWon', HeaderAttempts: 'headersAttempted',
  TackleCompleted: 'tacklesWon', TackleAttempts: 'tacklesAttempted', LongShots: 'longShots',
  ShotHitWoodwork: 'woodwork', ShotsBlockedDefending: 'shotsBlocked', FinalThirdPasses: 'finalThirdPasses',
  ProgressivePasses: 'progressivePasses', BallShare: 'ballShare', OppositionPassesPerDefensiveAction: 'oppda',
  DistanceRan: 'distance', AverageRatingFloat: 'averageRating',
};

/** FM27's shot map tile: one side's shots by outcome (its ShotsBlocked is
 *  the same number as the stats' ShotsBlockedDefending). */
const SHOT_MAP_KEYS: Record<string, keyof TeamStats> = {
  ShotsOnTarget: 'shotsOnTarget', ShotsMissed: 'shotsOffTarget', ShotsSaved: 'shotsSaved', ShotsBlocked: 'shotsBlocked',
};

export interface ReportPlayer {
  side: 'home' | 'away';
  name: string;            // shirt name as FM shows it ("Gabay")
  fullName: string | null; // "Niv Michael Gabay"
  playerIndex: number | null;
  fmId: number | null;     // FM unique id when the screen links it (starters)
  rating: number | null;   // null = didn't play
  goals: number;
  assists: number;
  yellow: boolean;
  red: boolean;
  subbedOn: boolean;
  subbedOff: boolean;
  /** Every other number the row binds (`row/<Key>`), by FM's key —
   *  match_player_stats.fm_stats (src/playerMatchStats.ts). */
  stats: Record<string, number>;
  /** The minute of his substitution (row/MatchTime), on or off. */
  subMinute: number | null;
  /** FM's incident on the row: 1 came on, 2 went off, 3 booked, 4 sent off. */
  incident: number | null;
  /** From the report's Player Stats screen (its Time column). A row shows one
   *  incident — a substitution hides a booking — so a yellow's minute is
   *  known only for a player booked and not substituted. */
  yellowMinute: number | null;
  redMinute: number | null;
  /** FM27's report table (Key Statistics): rating, goals and assists only —
   *  its cards and substitutions aren't on the row, so they're unknown,
   *  not "none" (the match recorded at the whistle has them). */
  keyStatsOnly?: boolean;
  /** FM27's formation tile: shirt number, and that he's only known from
   *  the lineup (his goals there are a "scored" flag, not a count). */
  shirt?: number | null;
  lineupOnly?: boolean;
}

/** Player Stats row keys the report rows (or the app's columns) already carry. */
const NOT_DETAIL_STATS = new Set(['TotalRating', 'Goals', 'Assists', 'IncidentType', 'MatchTime']);

/**
 * The report's Player Stats screen (PlayerStatsExpanded): every player of
 * one team with an FM id, xG, xA, pass completion, distance and the Time
 * column (MatchTime + IncidentType). Folded into the report's players by FM
 * id, else by full name; rows that match nobody (the other team's view) are
 * ignored. Its numbers join `stats` (fm_stats); its Time column gives the
 * red card's minute (incident 4) and a yellow's (incident 3 — shown only
 * when the player wasn't also substituted, which the row shows instead).
 */
function applyPlayerStatsScreen(players: ReportPlayer[], detail: Map<string, Record<string, string>>) {
  for (const r of detail.values()) {
    const fmId = num(Object.entries(r).find(([k]) => /(^|\/)3\/Person\/UniqueId$/.test(k))?.[1]);
    const nameRaw = Object.entries(r).find(([k]) => /^\d+\/binding\/Name$/.test(k))?.[1];
    const link = nameRaw ? decodeLinkText(nameRaw) : null;
    const full = normName(link?.full ?? link?.display ?? '');
    const p = (fmId != null ? players.find((x) => x.fmId === fmId) : undefined)
      ?? (full ? players.find((x) => normName(x.fullName ?? '') === full || normName(x.name) === full) : undefined);
    if (!p) continue;
    if (p.fmId == null && fmId != null) p.fmId = fmId;
    for (const [k, v] of Object.entries(r)) {
      const m = k.match(/^binding\/([A-Z][A-Za-z0-9]+)$/);
      if (!m || NOT_DETAIL_STATS.has(m[1])) continue;
      const n = num(v);
      if (n != null && p.stats[m[1]] == null) p.stats[m[1]] = n;
    }
    const incident = num(r['binding/IncidentType']);
    const minute = num(r['binding/MatchTime']);
    if (minute == null) continue;
    if (incident === 4) p.redMinute = minute;
    else if (incident === 3 && p.yellow) p.yellowMinute = minute;
    if ((incident === 1 || incident === 2) && p.subMinute == null) p.subMinute = minute;
  }
}

export interface ReportMinutes {
  started: boolean;
  minutes_played: number | null;
  sub_on_minute: number | null;
  sub_off_minute: number | null;
}

/** A report has no extra-time flag: a substitution after 90' means 120. */
export function reportMatchLength(report: MatchReport): number {
  return report.players.some((p) => (p.subMinute ?? 0) > 90) ? 120 : 90;
}

/** His minutes as the report shows them (the same columns the plugin fills
 *  at the whistle); null when he didn't play. A red card's minute isn't on
 *  the row, so a sent-off player's minutes stay unknown. */
export function reportMinutes(p: ReportPlayer, matchLength = 90): ReportMinutes | null {
  if (p.keyStatsOnly) return null;
  if (p.rating == null && !p.subbedOn) return null;
  const t = p.subMinute;
  if (p.subbedOn && p.subbedOff) return { started: false, minutes_played: null, sub_on_minute: null, sub_off_minute: null };
  if (p.subbedOn) return { started: false, minutes_played: t != null ? Math.max(1, matchLength - t) : null, sub_on_minute: t, sub_off_minute: null };
  if (p.subbedOff) return { started: true, minutes_played: t, sub_on_minute: null, sub_off_minute: t };
  if (p.red || p.incident === 4) return { started: true, minutes_played: p.redMinute, sub_on_minute: null, sub_off_minute: null };
  return { started: true, minutes_played: matchLength, sub_on_minute: null, sub_off_minute: null };
}

/** Row keys the app already keeps in columns, or that aren't stats. */
const NOT_PLAYER_STATS = new Set(['TotalRating', 'Goals', 'Assists', 'YellowCardedInMatch', 'RedCardedInMatch', 'IncidentType', 'Position', 'MatchTime']);

function rowStats(r: Record<string, string>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(r)) {
    const m = k.match(/^row\/([A-Z][A-Za-z0-9]+)$/);
    if (!m || NOT_PLAYER_STATS.has(m[1])) continue;
    const n = num(v);
    if (n != null) out[m[1]] = n;
  }
  return out;
}

export interface MatchReport {
  kind: 'match_report';
  date: string | null;
  homeTeam: string | null;
  awayTeam: string | null;
  homeGoals: number | null;
  awayGoals: number | null;
  /** Settled on penalties ("1 - 1 p"); the kicks are in `events`, never goals. */
  shootout: boolean;
  competition: string | null;
  stadium: string | null;
  weather: string | null;
  playerOfTheMatch: { name: string; fullName: string | null; rating: number | null } | null;
  /** Each side's manager as the report shows him: initial + surname ("D. Fisher"). */
  homeManager: string | null;
  awayManager: string | null;
  home: TeamStats;
  away: TeamStats;
  players: ReportPlayer[];
  /** The report's Match Events tile: goals (with the assister), red
   *  cards and shootout kicks, in FM's order. */
  events: ReportEvent[];
}

export interface ReportEvent {
  /** "45+2'" → 47. */
  minute: number | null;
  side: 'home' | 'away' | null;
  /** The tile's own codes — see EVENT_GOAL. */
  incident: number | null;
  player: LinkText | null;
  assist: LinkText | null;
}

/** "10'" → 10, "45+2'" → 47. */
export function eventMinute(s: string | null | undefined): number | null {
  const m = (s ?? '').match(/^(\d+)(?:\s*\+\s*(\d+))?/);
  return m ? Number(m[1]) + (m[2] ? Number(m[2]) : 0) : null;
}

/** "O. Glazer" → "Glazer", "Neta Lavi" → "Neta Lavi": the name the app keys
 *  a player by (the plugin's MatchParser.AppName drops the initial too). */
export function appName(display: string): string {
  return display.trim().replace(/^\p{Lu}\.\s+/u, '').trim();
}

/** "Daniel Fisher" → "D. Fisher"; "D. Fisher" and one-word names unchanged. */
export function initialSurname(full: string): string | null {
  const t = full.trim();
  if (!t) return null;
  const m = t.match(/^(\p{L})\p{L}*[\s.]+(.+)$/u);
  return m && !/^\p{Lu}\.\s/u.test(t) ? `${m[1].toUpperCase()}. ${m[2].trim()}` : t;
}

export function parseMatchReport(lines: BindingLine[]): MatchReport | null {
  const fx: Record<string, string> = {};
  const home: TeamStats = {};
  const away: TeamStats = {};
  const rows = new Map<string, Record<string, string>>();
  const indexToFm = new Map<number, number>();
  const tactic = new Map<string, Record<string, string>>();
  const detail = new Map<string, Record<string, string>>();
  // The Match Events tile, per tile (path up to its items list) and row.
  const eventTiles = new Map<string, Map<number, Record<string, string>>>();
  // FM27: the report's header block (by its parent path), its one-team
  // player table (by the table's path) and the tiles' home/away flags.
  const header27 = new Map<string, Record<string, string>>();
  const table27 = new Map<string, Map<number, Record<string, string>>>();
  const isHome27 = new Map<string, boolean>();
  // FM27: the shot map tiles (by tile path) and the formation tile's players.
  const shotMaps = new Map<string, { side?: 'home' | 'away'; stats: Record<string, string> }>();
  const lineup27 = new Map<string, Map<number, Record<string, string>>>();

  for (const { path, value } of lines) {
    if (isPortal(path)) continue;
    let m = path.match(/\/MatchResult\d+\/0\/(.*)$/);
    if (m) { if (!(m[1] in fx)) fx[m[1]] = value; continue; }

    // FM numbers the tile's rows in hex: …/items0/9, A … F, 10 (16).
    // FM26: …/MatchEvents<n>/TileVariables<n>/IsFixture<n>/items0/…;
    // FM27 drops the MatchEvents level and lists them in items1.
    m = path.match(/^(.*\/TileVariables\d+\/IsFixture\d+\/items\d+)\/([0-9A-F]+)\/(?:ReportTeamSetter\d+\/)?row\/(.+)$/);
    if (m) {
      const tile = eventTiles.get(m[1]) ?? new Map<number, Record<string, string>>();
      const ix = parseInt(m[2], 16);
      const e = tile.get(ix) ?? {};
      if (!(m[3] in e)) e[m[3]] = value;
      tile.set(ix, e);
      eventTiles.set(m[1], tile);
      continue;
    }

    // FM26: HomeStats / AwayTeamStats …; FM27's stats tile: homeStats / awayStats.
    m = path.match(/\/(Home|Away|home|away)(?:Team)?Stats\/([A-Za-z]+)$/);
    if (m) {
      const key = STAT_KEYS[m[2]];
      const n = num(value);
      const target = m[1].toLowerCase() === 'home' ? home : away;
      if (key && n != null && target[key] == null) target[key] = n;
      continue;
    }

    // FM27: the report card's own fixture — "./<id>/Fixture/Result"; FM 27.2.1
    // puts it under the card's variables: "./<id>/2/SpeakToVariables7/BindingVariables5/8/Fixture/Result".
    m = path.match(/^\.\/[0-9a-f]{32}[0-9A-F]+\/(?:[0-9A-F]+\/SpeakToVariables\d+\/BindingVariables\d+\/[0-9A-F]+\/)?(Fixture\/(?:Result|FixtureDate))$/);
    if (m) { if (!(m[1] in fx)) fx[m[1]] = value; continue; }

    m = path.match(/^(.*)\/(Fixture\/(?:PlayerOfTheMatch\/Name|PlayerOfTheMatchRating|Stadium\/NameForComp|Weather\/WeatherWindDescriptionString)|(?:Home|Away)Team\d+\/(?:Team\/Name|Fixture\/(?:Home|Away)TeamManager\/Name)|comp\/Name)$/);
    if (m) {
      const h = header27.get(m[1]) ?? {};
      const k = m[2].replace(/^(Home|Away)Team\d+\//, '$1Team/');
      if (!(k in h)) h[k] = value;
      header27.set(m[1], h);
      continue;
    }

    m = path.match(/^(.*\/reportteamremapper[0-9A-F]+\/StreamedTable[0-9A-F]+)\/Items\/([0-9A-F]+)\/(.+)$/);
    if (m) {
      const t = table27.get(m[1]) ?? new Map<number, Record<string, string>>();
      const ix = parseInt(m[2], 16);
      const row = t.get(ix) ?? {};
      if (!(m[3] in row)) row[m[3]] = value;
      t.set(ix, row);
      table27.set(m[1], t);
      continue;
    }

    m = path.match(/^(.*)\/ishometeam$/);
    if (m) { isHome27.set(m[1], value === 'True'); continue; }

    m = path.match(/^(.*)\/(?:shotmapreference\/(Shots[A-Za-z]+)|_remap\d+\/(Home|Away)ShotMap)$/);
    if (m) {
      const tile = shotMaps.get(m[1]) ?? { stats: {} };
      if (m[2]) tile.stats[m[2]] = value;
      else tile.side = m[3] === 'Home' ? 'home' : 'away';
      shotMaps.set(m[1], tile);
      continue;
    }

    m = path.match(/^(.*\/tactic-positions\d+)\/([0-9A-F]+)\/(Position\/MatchRating|2\/Position\/.+)$/);
    if (m && !/\/2\/5\//.test(path)) {
      const t = lineup27.get(m[1]) ?? new Map<number, Record<string, string>>();
      const ix = parseInt(m[2], 16);
      const row = t.get(ix) ?? {};
      row[m[3]] = value;
      t.set(ix, row);
      lineup27.set(m[1], t);
      continue;
    }

    m = path.match(/TeamFormation(Home|Away)Carousel[^/]*\/.*\/AllPlayerStats[^/]*\/TileVariables\d+\/\d+\/items0\/([0-9A-F]+)\/(.*)$/);
    if (m) {
      const k = `${m[1]}|${m[2]}`;
      const row = rows.get(k) ?? {};
      if (!(m[3] in row)) row[m[3]] = value;
      rows.set(k, row);
      continue;
    }

    m = path.match(/\/PlayerStatsExpanded\d+\/.*\/Items\/([0-9A-F]+)\/(.*)$/);
    if (m) {
      const row = detail.get(m[1]) ?? {};
      if (!(m[2] in row)) row[m[2]] = value;
      detail.set(m[1], row);
      continue;
    }

    m = path.match(/^(.*\/tactic-positions\d+\/[0-9A-F]+\/2\/5)\/(Person\/UniqueId|PlayerIndex)$/);
    if (m) {
      const t = tactic.get(m[1]) ?? {};
      t[m[2]] = value;
      tactic.set(m[1], t);
    }
  }

  for (const t of tactic.values()) {
    const idx = num(t.PlayerIndex);
    const id = num(t['Person/UniqueId']);
    if (idx != null && id != null) indexToFm.set(idx, id);
  }

  if (!('Fixture/Result' in fx) && rows.size === 0 && table27.size === 0) return null;

  const keyed: Array<{ key: number; p: ReportPlayer }> = [];
  for (const [k, r] of rows) {
    const nameRaw = r['2/row/Player/ShirtName'];
    if (!nameRaw) continue;
    const link = decodeLinkText(nameRaw);
    const rating = num(r['row/TotalRating']);
    const [side, hex] = k.split('|');
    keyed.push({ key: (side === 'Home' ? 0 : 1000) + parseInt(hex, 16), p: {
      side: side === 'Home' ? 'home' : 'away',
      name: link.display,
      fullName: link.full,
      playerIndex: link.refIndex,
      fmId: link.refIndex != null ? indexToFm.get(link.refIndex) ?? null : null,
      rating: rating != null && rating > 0 ? Math.round(rating * 100) / 100 : null,
      goals: num(r['row/Goals']) ?? 0,
      assists: num(r['row/Assists']) ?? 0,
      yellow: bool(r['row/YellowCardedInMatch']),
      red: bool(r['row/RedCardedInMatch']),
      subbedOn: bool(r['2/WasSubbedOn']),
      subbedOff: bool(r['2/WasSubbedOff']),
      stats: rowStats(r),
      subMinute: num(r['row/MatchTime']),
      incident: num(r['row/IncidentType']),
      yellowMinute: null,
      redMinute: null,
    } });
  }
  // FM27: one team's table (the report's "Player Stats" tile — the team
  // its dropdown shows). Its side is the nearest tile above it that says
  // ishometeam; names are FM's "O. Glazer", kept as the recorder keys them
  // ("Glazer" — MatchParser.AppName).
  for (const [tablePath, items] of table27) {
    const owner = [...isHome27.keys()].filter((d) => tablePath.startsWith(d + '/')).sort((a, b) => b.length - a.length)[0];
    if (owner == null) continue;
    const side = isHome27.get(owner) ? 'home' : 'away';
    for (const [ix, r] of items) {
      // The name column moves (2/1 on most rows, 3/1 on the first).
      const nameRaw = Object.entries(r).find(([k]) => /^\d+\/1\/_remap0\/InitialSurname$/.test(k))?.[1];
      if (!nameRaw) continue;
      const link = decodeLinkText(nameRaw);
      const rating = num(r['binding/TotalRating']);
      const stats: Record<string, number> = {};
      for (const [k, v] of Object.entries(r)) {
        const sm = k.match(/^binding\/([A-Z][A-Za-z0-9]+)$/);
        if (!sm || NOT_DETAIL_STATS.has(sm[1])) continue;
        const n = num(v);
        if (n != null) stats[sm[1]] = n;
      }
      keyed.push({ key: (side === 'home' ? 0 : 1000) + ix, p: {
        side,
        name: appName(link.display),
        fullName: link.full,
        playerIndex: link.refIndex,
        fmId: null,
        rating: rating != null && rating > 0 ? Math.round(rating * 100) / 100 : null,
        goals: num(r['binding/Goals']) ?? 0,
        assists: num(r['binding/Assists']) ?? 0,
        yellow: false,
        red: false,
        subbedOn: false,
        subbedOff: false,
        stats,
        subMinute: null,
        incident: null,
        yellowMinute: null,
        redMinute: null,
        keyStatsOnly: true,
      } });
    }
  }

  // FM27's formation tile: the XI of the team its dropdown shows, each
  // with his rating — the only ratings the report gives for a side whose
  // table isn't open. Kept only for a side the table doesn't list.
  for (const [tilePath, items] of lineup27) {
    const owner = [...isHome27.keys()].filter((d) => tilePath.startsWith(d + '/')).sort((a, b) => b.length - a.length)[0];
    if (owner == null) continue;
    const side = isHome27.get(owner) ? 'home' : 'away';
    if (keyed.some((k) => k.p.side === side)) continue;
    for (const [ix, r] of items) {
      const nameRaw = r['2/Position/Player/ShirtName'];
      if (!nameRaw) continue;
      const link = decodeLinkText(nameRaw);
      const rating = num(r['Position/MatchRating']);
      keyed.push({ key: (side === 'home' ? 0 : 1000) + 500 + ix, p: {
        side,
        name: appName(link.display),
        fullName: link.full,
        playerIndex: link.refIndex,
        fmId: null,
        rating: rating != null && rating > 0 ? Math.round(rating * 100) / 100 : null,
        goals: bool(r['2/Position/ScoredInMatch']) ? 1 : 0,
        assists: 0,
        yellow: false,
        red: bool(r['2/Position/RedCardedInMatch']),
        subbedOn: bool(r['2/Position/MatchWasSubbedOn']),
        subbedOff: false,
        stats: {},
        subMinute: null,
        incident: null,
        yellowMinute: null,
        redMinute: null,
        keyStatsOnly: true,
        shirt: num(r['2/Position/SquadNumber']),
        lineupOnly: true,
      } });
    }
  }
  for (const { side, stats } of shotMaps.values()) {
    if (!side) continue;
    const target = side === 'home' ? home : away;
    for (const [k, v] of Object.entries(stats)) {
      const key = SHOT_MAP_KEYS[k];
      const n = num(v);
      if (key && n != null && target[key] == null) target[key] = n;
    }
  }

  // FM's own order: home list then away, each by row index.
  const players = keyed.sort((a, b) => a.key - b.key).map((x) => x.p);
  applyPlayerStatsScreen(players, detail);

  // FM27's header block: the one that names the teams.
  const h27 = [...header27.values()].filter((h) => 'HomeTeam/Team/Name' in h || 'AwayTeam/Team/Name' in h)
    .sort((a, b) => Object.keys(b).length - Object.keys(a).length)[0] ?? {};
  for (const k of ['Fixture/PlayerOfTheMatch/Name', 'Fixture/PlayerOfTheMatchRating', 'Fixture/Stadium/NameForComp', 'Fixture/Weather/WeatherWindDescriptionString', 'comp/Name']) {
    if (!(k in fx) && k in h27) fx[k] = h27[k];
  }
  // The biggest tile is the report's (an FM26 tile is the only one).
  const eventRows = [...eventTiles.values()].sort((a, b) => b.size - a.size)[0] ?? new Map<number, Record<string, string>>();

  const result = parseReportResult(fx['Fixture/Result']);
  const potmRaw = fx['Fixture/PlayerOfTheMatch/Name'];
  const potm = potmRaw ? decodeLinkText(potmRaw) : null;
  const team = (k: string) => (fx[k] ? decodeLinkText(fx[k]).display || null : null);
  // FM numbers the report's two team blocks by position, and the position
  // moves (4 home / 3 away on a league report, 6 / 5 on a UEFA one). Each
  // block carries its side's manager (Fixture/HomeTeamManager or
  // AwayTeamManager); without one, the home block is the higher number.
  const blocks = [...new Set(Object.keys(fx).map((k) => k.match(/^(\d+)\/Team\/Name$/)?.[1]).filter((x): x is string => !!x))]
    .sort((a, b) => Number(b) - Number(a));
  const homeIx = blocks.find((b) => `${b}/Fixture/HomeTeamManager/InitialSurname` in fx)
    ?? blocks.find((b) => !(`${b}/Fixture/AwayTeamManager/InitialSurname` in fx)) ?? '4';
  const awayIx = blocks.find((b) => `${b}/Fixture/AwayTeamManager/InitialSurname` in fx)
    ?? blocks.find((b) => b !== homeIx) ?? '3';
  // The app keeps managers as FM shows them — initial + surname ("R. Kozuch").
  const manager = (k: string) => (fx[k] ? decodeLinkText(fx[k]).display || null : null);

  // FM27 names each manager in full ("Daniel Fisher") — kept the FM26 way.
  const manager27 = (v: string | undefined) => (v ? initialSurname(decodeLinkText(v).display) : null);

  return {
    kind: 'match_report',
    date: decodeGameDate(fx['Fixture/FixtureDate']),
    homeTeam: team(`${homeIx}/Team/Name`) ?? (h27['HomeTeam/Team/Name'] ? decodeLinkText(h27['HomeTeam/Team/Name']).display || null : null),
    awayTeam: team(`${awayIx}/Team/Name`) ?? (h27['AwayTeam/Team/Name'] ? decodeLinkText(h27['AwayTeam/Team/Name']).display || null : null),
    homeGoals: result ? result.home : null,
    awayGoals: result ? result.away : null,
    shootout: result?.shootout ?? false,
    competition: fx['comp/Name'] ? decodeLinkText(fx['comp/Name']).display || null : null,
    stadium: fx['Fixture/Stadium/NameForComp'] || null,
    weather: fx['Fixture/Weather/WeatherWindDescriptionString'] || null,
    playerOfTheMatch: potm
      ? { name: potm.display, fullName: potm.full, rating: num(fx['Fixture/PlayerOfTheMatchRating']) }
      : null,
    homeManager: manager(`${homeIx}/Fixture/HomeTeamManager/InitialSurname`) ?? manager27(h27['HomeTeam/Fixture/HomeTeamManager/Name']),
    awayManager: manager(`${awayIx}/Fixture/AwayTeamManager/InitialSurname`) ?? manager27(h27['AwayTeam/Fixture/AwayTeamManager/Name']),
    home,
    away,
    events: [...eventRows.entries()].sort((a, b) => a[0] - b[0]).map(([, e]) => {
      const side = num(e.TeamSelectionIndex);
      return {
        minute: eventMinute(e.TimeString),
        side: side === 0 ? 'home' : side === 1 ? 'away' : null,
        incident: num(e.IncidentType),
        player: e['Player/InitialSurname'] ? decodeLinkText(e['Player/InitialSurname']) : null,
        assist: e['Player2/InitialSurname'] ? decodeLinkText(e['Player2/InitialSurname']) : null,
      } as ReportEvent;
    }),
    players,
  };
}

// ── league table ────────────────────────────────────────────────────────

export interface TableRow {
  position: number; team: string; played: number; won: number | null; drawn: number | null; lost: number | null;
  goalsFor: number; goalsAgainst: number; goalDifference: number; points: number;
}

/** `group` is set for a cup's group table ("Group A" — the Toto Cup's
 *  group stage lists every group on one screen). */
export interface LeagueTable { kind: 'league_table'; competition: string | null; stage: string | null; group?: string | null; rows: TableRow[] }

export function parseLeagueTables(lines: BindingLine[]): LeagueTable[] {
  const tables = new Map<string, { comp: string | null; group: string | null; rows: Map<string, Record<string, string>> }>();
  const comps = new Map<string, string>();
  const groups = new Map<string, string>();
  let stage: string | null = null;
  for (const { path, value } of lines) {
    if (isPortal(path)) continue;
    if (/\/selectedstage\/StageName$/.test(path)) { stage = value; continue; }
    // FM26 nests the table under Stages<n>/<n>/<n> with the competition
    // beside it; FM27 drops that level — the screen card (./<id>/6/1) holds
    // the table and names the competition on its BindingVariables.
    let m = path.match(/^(.*\/Stages\d+\/\d+\/\d+)\/comp\/Name$/)
      ?? path.match(/^(\.\/[0-9a-f]{32}[0-9A-F]+\/\d+\/\d+)\/SpeakToVariables\d+\/BindingVariables\d+(?:\/[0-9A-F]+){0,4}\/comp\/Name$/);
    if (m) { comps.set(m[1], decodeLinkText(value).display); continue; }
    // A group-stage screen: one group-table per groups-list item, named by
    // the item's StageName ("Group A") — at items0/<n>/<n> on FM26, one
    // level up on FM27; keyed by items0/<n> either way.
    m = path.match(/^(.*\/groups-list\d+\/items0\/\d+)(?:\/\d+)?\/row\/StageName$/);
    if (m) { groups.set(m[1], value); continue; }
    m = path.match(/^((.*\/Stages\d+\/\d+\/\d+)\/.*\/(?:group-)?table\d+\/Items)\/([0-9A-F]+)\/(.*)$/)
      ?? path.match(/^((\.\/[0-9a-f]{32}[0-9A-F]+\/\d+\/\d+)\/.*\/(?:group-)?table\d+\/Items)\/([0-9A-F]+)\/(.*)$/);
    if (!m) continue;
    const g = m[1].match(/^(.*\/groups-list\d+\/items0\/\d+)(?:\/\d+)?\/group-table\d+\/Items$/);
    const t = tables.get(m[1]) ?? { comp: m[2], group: g ? g[1] : null, rows: new Map() };
    const row = t.rows.get(m[3]) ?? {};
    if (!(m[4] in row)) row[m[4]] = value;
    t.rows.set(m[3], row);
    tables.set(m[1], t);
  }

  const out: LeagueTable[] = [];
  for (const t of tables.values()) {
    const rows: TableRow[] = [];
    for (const r of t.rows.values()) {
      const pos = num(r['binding/TablePosition']);
      // FM26: <col>/Team/Name; FM27: <col>/3/4/Team/LeagueTableName.
      const nameKey = Object.keys(r).find((k) => /^[0-9A-F]+\/Team\/Name$/.test(k))
        ?? Object.keys(r).find((k) => /^[0-9A-F]+(\/[0-9A-F]+)*\/Team\/LeagueTableName$/.test(k));
      if (pos == null || !nameKey) continue;
      const pick = (suffix: string) => num(Object.entries(r).find(([k]) => k.endsWith(suffix))?.[1]);
      rows.push({
        position: pos,
        team: decodeLinkText(r[nameKey]).display,
        played: num(r['binding/LeagueGamesPlayed']) ?? 0,
        won: pick('/row/LeagueGamesWon'),
        drawn: pick('/row/LeagueGamesDrawn'),
        lost: pick('/row/LeagueGamesLost'),
        goalsFor: num(r['binding/LeagueGoalsFor']) ?? 0,
        goalsAgainst: num(r['binding/LeagueGoalsAgainst']) ?? 0,
        goalDifference: num(r['binding/LeagueGoalDifference']) ?? 0,
        points: num(r['binding/LeaguePoints']) ?? 0,
      });
    }
    if (rows.length === 0) continue;
    rows.sort((a, b) => a.position - b.position);
    const group = t.group ? groups.get(t.group) ?? null : null;
    out.push({ kind: 'league_table', competition: (t.comp && comps.get(t.comp)) || null, stage, ...(t.group ? { group } : {}), rows });
  }
  // Groups in name order (FM lists them bottom-up).
  return out.sort((a, b) => String(a.group ?? '').localeCompare(String(b.group ?? '')));
}

// ── knockout round ──────────────────────────────────────────────────────

export interface KnockoutTie {
  home: string; away: string;
  homeScore: number | null; awayScore: number | null;   // this leg; null = not played yet
  aggregateHome: number | null; aggregateAway: number | null;
  decidedOnPenalties: boolean;
  /** Who went through — FM greys out the loser once a tie is decided. */
  winner: 'home' | 'away' | null;
}

export interface KnockoutRound { kind: 'knockout'; competition: string | null; stage: string | null; ties: KnockoutTie[] }

/** FM27's screen card names its competition on its BindingVariables. */
const CARD_COMP_RE = /^\.\/[0-9a-f]{32}[0-9A-F]+\/\d+\/\d+\/SpeakToVariables\d+\/BindingVariables\d+(?:\/[0-9A-F]+){0,4}\/comp\/Name$/;

export function parseKnockoutRound(lines: BindingLine[]): KnockoutRound | null {
  const ties = new Map<string, Record<string, string>>();
  let stage: string | null = null;
  let comp: string | null = null;
  for (const { path, value } of lines) {
    if (isPortal(path)) continue;
    if (/\/selectedstage\/StageName$/.test(path)) { stage = value; continue; }
    if (/\/Stages\d+\/\d+\/\d+\/comp\/Name$/.test(path) || CARD_COMP_RE.test(path)) { comp = decodeLinkText(value).display; continue; }
    // FM26: Stages<n>/…/StreamedObjectList<n>/items0/<tie>/…; FM27 drops
    // Stages and the list's name — the ties hang off the screen card
    // (./<card>/6/1/SpeakToVariables…/items0/<tie>/1/…), each tie's own
    // fields unchanged. Keyed per list, so two lists never mix.
    const m = path.match(/\/Stages\d+\/\d+\/\d+\/.*\/StreamedObjectList\d+\/items0\/([0-9A-F]+)\/(.*)$/);
    const m27 = m ? null : path.match(/^(\.\/[0-9a-f]{32}[0-9A-F]+\/\d+\/\d+\/SpeakToVariables\d+\/.*)\/items0\/([0-9A-F]+)\/(1\/.*)$/);
    if (!m && !m27) continue;
    const key = m ? m[1] : `${m27![1]}|${m27![2]}`;
    const field = m ? m[2] : m27![3];
    const t = ties.get(key) ?? {};
    if (!(field in t)) t[field] = value;
    ties.set(key, t);
  }

  const out: KnockoutTie[] = [];
  for (const t of ties.values()) {
    // Two name slots; which one is the home side is in the slot's own
    // _remap0/HomeTeam|AwayTeam binding (the screen lists the draw's home
    // side on the right once a tie is unplayed).
    let home: string | undefined;
    let away: string | undefined;
    for (const k of Object.keys(t)) {
      const s = k.match(/^1\/(\d+)\/Team\/Name$/);
      if (!s) continue;
      if (`1/${s[1]}/_remap0/HomeTeam` in t) home = t[k];
      else if (`1/${s[1]}/_remap0/AwayTeam` in t) away = t[k];
    }
    if (!home || !away || !('1/row/HomeScore' in t || '1/row/AggregateHomeScore' in t || '1/row/ScoreType' in t)) continue;
    const played = t['1/row/ScoreType'] != null && t['1/row/ScoreType'] !== '0';
    const hs = num(t['1/row/HomeScore']);
    const as = num(t['1/row/AwayScore']);
    out.push({
      home: decodeLinkText(home).display,
      away: decodeLinkText(away).display,
      homeScore: played ? hs : null,
      awayScore: played ? as : null,
      aggregateHome: played ? num(t['1/row/AggregateHomeScore']) : null,
      aggregateAway: played ? num(t['1/row/AggregateAwayScore']) : null,
      // FM marks a shoot-out with a "p" result type next to the winner.
      decidedOnPenalties: /p/i.test(t['1/row/HomeResultType'] ?? '') || /p/i.test(t['1/row/AwayResultType'] ?? ''),
      winner: !played ? null
        : bool(t['1/isHomeTeamGreyedOut']) && !bool(t['1/isAwayTeamGreyedOut']) ? 'away'
        : bool(t['1/isAwayTeamGreyedOut']) && !bool(t['1/isHomeTeamGreyedOut']) ? 'home'
        : null,
    });
  }
  if (out.length === 0) return null;
  return { kind: 'knockout', competition: comp, stage, ties: out };
}

// ── upcoming fixtures (the home screen's schedule tile) ────────────────

export interface ScheduleFixture {
  date: string;
  opponent: string;
  venue: 'home' | 'away' | 'neutral';
  competition: string | null;
  kickoff: string | null;
  played: boolean;
  result: string | null; // as FM shows it: home goals first ("0 - 8" away)
}

export interface Schedule { kind: 'schedule'; gameDate: string | null; fixtures: ScheduleFixture[] }

/** The club's fixture list as FM's schedule tile holds it — the last few
 *  results and the next few matches. Present on most screens. */
const CAL_DAY = String.raw`^(.*\/(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day[0-9A-F]+)\/`;
const CAL_DAY_RE = new RegExp(CAL_DAY + String.raw`(EventsList\d+\/day\/Date|day\/HasDayPassed)$`);
const CAL_EVENT_RE = new RegExp(CAL_DAY + String.raw`EventsList\d+\/items\d+\/([0-9A-F]+)\/Event\/(EventType|MatchVenueShort|TeamOpponent\/AbbreviatedName|Competition\/ShortName)$`);
const venueOf = (v: string | undefined): ScheduleFixture['venue'] => {
  const u = (v ?? '').toUpperCase();
  return u === 'A' ? 'away' : u === 'N' ? 'neutral' : 'home';
};

export function parseSchedule(lines: BindingLine[]): Schedule | null {
  const items = new Map<string, Record<string, string>>();
  let gameDate: string | null = null;
  for (const { path, value } of lines) {
    if (gameDate == null && /(^|\/)game\/CurrentGameDa(te|y)$/.test(path)) gameDate = decodeGameDate(value);
    const m = path.match(/\/FixtureSchedule\d+\/.*?\/items\d+\/([0-9A-F]+)\/(.*)$/);
    if (!m) continue;
    const it = items.get(m[1]) ?? {};
    if (!(m[2] in it)) it[m[2]] = value;
    items.set(m[1], it);
  }
  const fixtures: ScheduleFixture[] = [];
  // FM27: no FixtureSchedule — the screen's side tile lists the club's
  // fixtures, one column per field (the first row has an extra column, so
  // each field is found by what it binds, never by its column number).
  const fm27 = new Map<string, Record<string, string>>();
  for (const { path, value } of lines) {
    const m = path.match(/\/BindingVariables0\/2\/4\/3\/[0-9A-F]\/0\/6\/3\/[0-9A-F]+\/6\/Items\/([0-9A-F]+)\/[0-9A-F]+\/(_remap0\/Fixture\/FixtureDate|Team\/Name|2\/binding\/MatchVenueShort|binding\/HasResult|HasData1\/binding\/ResultLinkableNoSpaces|comp\/ShortName)$/);
    if (!m) continue;
    const it = fm27.get(m[1]) ?? {};
    if (!(m[2] in it)) it[m[2]] = value;
    fm27.set(m[1], it);
  }
  for (const it of fm27.values()) {
    const date = decodeGameDate(it['_remap0/Fixture/FixtureDate']);
    const opp = it['Team/Name'] ? decodeLinkText(it['Team/Name']).display : '';
    if (!date || !opp) continue;
    const v = (it['2/binding/MatchVenueShort'] ?? '').toUpperCase();
    const played = bool(it['binding/HasResult']);
    const res = it['HasData1/binding/ResultLinkableNoSpaces'];
    const comp = it['comp/ShortName'] ? decodeLinkText(it['comp/ShortName']) : null;
    fixtures.push({
      date,
      opponent: opp,
      venue: v === 'A' ? 'away' : v === 'N' ? 'neutral' : 'home',
      // The tile shows FM's short code ("IPL"); its tooltip names it.
      competition: comp ? (comp.full || (comp.display === 'FR' ? 'Friendly' : comp.display) || null) : null,
      kickoff: null,
      played,
      result: played && res ? decodeLinkText(res).display || null : null,
    });
  }
  // FM 27.2.1: the home screen drops that tile for a week calendar — one
  // column per day (its date, whether it has passed) with the day's events;
  // a match is EventType 1001 (no result, no kick-off).
  const calDays = new Map<string, Record<string, string>>();
  const calEvents = new Map<string, Record<string, string>>();
  for (const { path, value } of lines) {
    let m = path.match(CAL_DAY_RE);
    if (m) {
      const d = calDays.get(m[1]) ?? {};
      const key = m[2].startsWith('EventsList') ? 'date' : 'passed';
      if (!(key in d)) d[key] = value;
      calDays.set(m[1], d);
      continue;
    }
    m = path.match(CAL_EVENT_RE);
    if (!m) continue;
    const k = `${m[1]}|${m[2]}`;
    const e = calEvents.get(k) ?? {};
    if (!(m[3] in e)) e[m[3]] = value;
    calEvents.set(k, e);
  }
  for (const [k, e] of calEvents) {
    if (e.EventType !== '1001') continue;
    const day = calDays.get(k.slice(0, k.lastIndexOf('|'))) ?? {};
    const date = decodeGameDate(day.date);
    const team = e['TeamOpponent/AbbreviatedName'] ? decodeLinkText(e['TeamOpponent/AbbreviatedName']) : null;
    // The calendar shows FM's abbreviation ("FCBJ"); its tooltip names the club.
    const opp = team ? team.full || team.display : '';
    if (!date || !opp) continue;
    const comp = e['Competition/ShortName'] ? decodeLinkText(e['Competition/ShortName']) : null;
    fixtures.push({
      date,
      opponent: opp,
      venue: venueOf(e.MatchVenueShort),
      competition: comp ? (comp.full || (comp.display === 'FR' ? 'Friendly' : comp.display) || null) : null,
      kickoff: null,
      played: bool(day.passed),
      result: null,
    });
  }
  for (const it of items.values()) {
    const date = decodeGameDate(it['Fixture/FixtureDate']);
    const opp = it['2/Club/ShortName'] ? decodeLinkText(it['2/Club/ShortName']).display : '';
    if (!date || !opp) continue;
    const v = (it['Fixture/MatchVenueShort'] ?? '').toUpperCase();
    const played = bool(it['Fixture/HasResult']);
    const result = played && it['Fixture/ResultLinkableNoSpaces'] ? decodeLinkText(it['Fixture/ResultLinkableNoSpaces']).display || null : null;
    fixtures.push({
      date,
      opponent: opp,
      venue: v === 'A' ? 'away' : v === 'N' ? 'neutral' : 'home',
      competition: it['CompRemapper1/comp/Name'] ? decodeLinkText(it['CompRemapper1/comp/Name']).display || null : null,
      kickoff: it['Fixture/KickoffTime'] || null,
      played,
      result,
    });
  }
  if (fixtures.length === 0) return null;
  fixtures.sort((a, b) => a.date.localeCompare(b.date));
  return { kind: 'schedule', gameDate, fixtures };
}

// ── squad (Squad → First Team) ─────────────────────────────────────────

export interface SquadPlayer {
  fmId: number;
  name: string;              // as the list shows it ("Omri Glazer", "Rayan")
  fullName: string | null;   // from the link's tooltip
  shirtNumber: number | null;
  positions: string[];       // app codes (fmPositions), FM's order
  fmPositions: string | null; // as FM shows it: "D/WB (R), DM, M (C)"
}

/** `team`: the club the list belongs to, as the screen around it names it (FM27). */
export interface Squad { kind: 'squad'; players: SquadPlayer[]; team?: string }

/** Our squad list. Only the human manager's team: viewing another club's
 *  squad must never touch our players. */
export function parseSquad(lines: BindingLine[]): Squad | null {
  const rows = new Map<string, Record<string, string>>();
  let human = false;
  let table: string | null = null;
  for (const { path, value } of lines) {
    const m = path.match(/\/playertable\d+\/Items\/([0-9A-F]+)\/(.*)$/);
    if (!m) continue;
    table ??= path.slice(0, m.index);
    const key = m[2].match(/(?:^|\/)(binding\/Name|SquadNumberBlankIfInvalid|PositionCombinedString|Person\/UniqueId|Team\/IsHuman)$/)?.[1];
    if (!key) continue;
    if (key === 'Team/IsHuman' && bool(value)) human = true;
    const r = rows.get(m[1]) ?? {};
    if (!(key in r)) r[key] = value;
    rows.set(m[1], r);
  }
  if (!human) return null;
  const players: SquadPlayer[] = [];
  for (const r of rows.values()) {
    const fmId = num(r['Person/UniqueId']);
    const link = r['binding/Name'] ? decodeLinkText(r['binding/Name']) : null;
    if (!fmId || !link?.display) continue;
    const shirt = num(r['SquadNumberBlankIfInvalid']);
    const pos = r['PositionCombinedString']?.trim() || null;
    players.push({
      fmId, name: link.display, fullName: link.full,
      shirtNumber: shirt && shirt > 0 ? shirt : null,
      positions: fmPositions(pos), fmPositions: pos,
    });
  }
  if (players.length === 0) return null;
  const team = listTeam(lines, table);
  return team ? { kind: 'squad', players, team } : { kind: 'squad', players };
}

/** Whose list it is: the nearest "…/Team/Name" above the table (FM27: the
 *  squad screen's frame). SquadParser.ListTeam in the plugin. */
function listTeam(lines: BindingLine[], table: string | null): string | null {
  if (table == null) return null;
  let best: string | null = null;
  let depth = -1;
  for (const { path, value } of lines) {
    if (!path.endsWith('/Team/Name')) continue;
    const parent = path.slice(0, -'/Team/Name'.length);
    if (parent.length <= depth || !table.startsWith(`${parent}/`)) continue;
    const name = decodeLinkText(value).display;
    if (!name) continue;
    best = name;
    depth = parent.length;
  }
  return best;
}

/** "D/WB (R), DM, M (C)" → ['RB', 'RWB', 'CDM', 'CM'] (EditPlayerSheet's
 *  POSITIONS). FM lists positions in pitch order, not by preference. */
export function fmPositions(s: string | null | undefined): string[] {
  const map: Record<string, Record<string, string>> = {
    GK: { C: 'GK' },
    D: { C: 'CB', R: 'RB', L: 'LB' },
    WB: { R: 'RWB', L: 'LWB', C: 'CDM' },
    DM: { C: 'CDM', R: 'CDM', L: 'CDM' },
    M: { C: 'CM', R: 'RM', L: 'LM' },
    AM: { C: 'CAM', R: 'RW', L: 'LW' },
    ST: { C: 'ST', R: 'ST', L: 'ST' },
  };
  const out: string[] = [];
  for (const group of (s ?? '').split(',')) {
    const m = group.trim().match(/^([A-Z/]+)\s*(?:\(([RLC]+)\))?$/);
    if (!m) continue;
    const sides = (m[2] ?? 'C').split('');
    for (const role of m[1].split('/')) {
      for (const side of sides) {
        const code = map[role]?.[side];
        if (code && !out.includes(code)) out.push(code);
      }
    }
  }
  return out;
}

// ── transfers (Transfers → Transfer History) ───────────────────────────

export interface ScreenTransfer {
  direction: 'in' | 'out';
  date: string | null;
  name: string;
  fullName: string | null;
  club: string | null;
  fee: number | null;       // FM's raw amount; null = none shown
  loan: boolean;
  type: 'Bought' | 'Free' | 'Loan' | 'Sold' | 'Released' | 'Loan Out';
}

export interface TransferHistory { kind: 'transfers'; season: string | null; year: number | null; transfers: ScreenTransfer[] }

/** The season's arrivals and departures. FM26: the first two tables under
 *  TransferHistoryTable (arrivals, then departures). FM27 (fixture
 *  plugin/FMMatchData.Tests/fixtures/fm27-transfer-history, the C# twin is
 *  SquadParser.ParseTransferHistory): no such level — each table names its
 *  own direction (…/table<n>/Team/Club/DomesticDivision/SeasonTransferInfo/
 *  SeasonTransfers{In,Out}Players; arrivals are NOT the lower number), the
 *  club sits at <col>/1/Club/ShortName, and any other table is not ours. */
export function parseTransferHistory(lines: BindingLine[]): TransferHistory | null {
  const fm27 = new Map<string, 'in' | 'out'>();
  for (const { path } of lines) {
    const d = path.match(/^(.*\/table\d+)\/Team\/Club\/DomesticDivision\/SeasonTransferInfo\/SeasonTransfers(In|Out)Players$/);
    if (d) fm27.set(d[1], d[2] === 'In' ? 'in' : 'out');
  }
  const fm26 = fm27.size === 0;
  const tables = new Map<string, { no: number; rows: Map<string, Record<string, string>> }>();
  let season: string | null = null;
  let year: number | null = null;
  for (const { path, value } of lines) {
    if (fm26 && !path.includes('/TransferHistoryTable')) continue;
    if (/selectedyeartest\/DisplayValue$/.test(path)) season ??= value.replace(/^Season\s+/i, '').trim() || null;
    if (/selectedyeartest\/PropertyValue$/.test(path)) year ??= num(value);
    const m = path.match(/^(.*\/table(\d+))\/Items\/([0-9A-F]+)\/(.*)$/);
    if (!m) continue;
    const table = fm26 ? m[2] : m[1];
    if (!fm26 && !fm27.has(table)) continue;
    const key = m[4].match(/^(binding\/(?:Date|Fee|IsOnLoan)|\d+\/binding\/Name|\w+\/BindingRemapper1\/Club\/ShortName|\w+\/1\/Club\/ShortName)$/)?.[1]
      .replace(/^\d+\/binding\/Name$/, 'name').replace(/^.*\/Club\/ShortName$/, 'club');
    if (!key) continue;
    const t = tables.get(table) ?? { no: Number(m[2]), rows: new Map<string, Record<string, string>>() };
    const r = t.rows.get(m[3]) ?? {};
    if (!(key in r)) r[key] = value;
    t.rows.set(m[3], r);
    tables.set(table, t);
  }
  if (tables.size === 0) return null;
  const order: Array<[string, 'in' | 'out']> = fm26
    ? [...tables.keys()].sort((a, b) => tables.get(a)!.no - tables.get(b)!.no).slice(0, 2).map((k, i) => [k, i === 0 ? 'in' : 'out'])
    : [...tables.keys()].map((k) => [k, fm27.get(k)!]);
  const transfers: ScreenTransfer[] = [];
  for (const [table, direction] of order) {
    for (const r of tables.get(table)!.rows.values()) {
      const link = r.name ? decodeLinkText(r.name) : null;
      if (!link?.display) continue;
      const loan = bool(r['binding/IsOnLoan']);
      const fee = num(r['binding/Fee']);
      const type: ScreenTransfer['type'] = direction === 'in'
        ? (loan ? 'Loan' : fee && fee > 0 ? 'Bought' : 'Free')
        : (loan ? 'Loan Out' : fee && fee > 0 ? 'Sold' : 'Released');
      transfers.push({
        direction, date: decodeGameDate(r['binding/Date']), name: link.display, fullName: link.full,
        club: r.club ? decodeLinkText(r.club).display || null : null, fee, loan, type,
      });
    }
  }
  transfers.sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''));
  return transfers.length > 0 ? { kind: 'transfers', season, year, transfers } : null;
}

/** FM holds every fee in £ and shows it in the currency of its preferences —
 *  €, at this rate (429,516 is FM's "€500K"). As the in-game plugin's
 *  `[Screens] FeeRate` (Squads.FeeRate), so both show one number. */
export const FM_FEE_RATE = 1.1641;

/** The fee as FM shows it: converted, then rounded in FM's own steps — 5K
 *  below 250K ("€245K"), 25K below 1M ("€725K"), 0.1M below 10M ("€1.6M"),
 *  0.5M above — Squads.FeeText in the plugin. */
export function shownScreenFee(amount: number | null | undefined, rate = FM_FEE_RATE): string | null {
  if (!amount || amount <= 0) return null;
  let shown = amount * rate;
  if (rate !== 1 && shown >= 1000) {
    const unit = shown < 100_000 ? 10 ** (Math.floor(Math.log10(shown)) - 2)
      : shown < 250_000 ? 5_000 : shown < 1_000_000 ? 25_000 : shown < 10_000_000 ? 100_000 : 500_000;
    shown = Math.round(shown / unit) * unit;
  }
  return formatScreenFee(+shown.toFixed(2));
}

/** 4369499 → "€4.37M", 216992 → "€217K" — the app's fee strings. */
export function formatScreenFee(amount: number | null | undefined): string | null {
  if (!amount || amount <= 0) return null;
  if (amount >= 1_000_000) return `€${+(amount / 1_000_000).toFixed(2)}M`;
  if (amount >= 1_000) return `€${Math.round(amount / 1_000)}K`;
  return `€${amount}`;
}

// ── a match's Player Stats screen (FM27) ──────────────────────────────

export interface StatsScreenPlayer {
  fmId: number;
  /** FM's display name — "Omri Glazer", "Bruninho". */
  name: string;
  fullName: string | null;
  shirt: number | null;
  rating: number | null;
  goals: number;
  assists: number;
  /** Every other number on the row, by FM's key (match_player_stats.fm_stats). */
  stats: Record<string, number>;
  /** The Time column, one incident per row (+ MatchTime): 1 came on,
   *  2 went off, 3 booked, 4 sent off, 6 came on and went off (the time
   *  is when he left) — confirmed on a real FM27 match. */
  incident: number | null;
  matchTime: number | null;
}

export interface PlayerMatchStatsScreen {
  kind: 'player_match_stats';
  /** The screen's own "ishometeam" — the team shown played at home. */
  home: boolean | null;
  players: StatsScreenPlayer[];
}

/** Keys the app keeps in columns, or that aren't stats. */
const NOT_SCREEN_STATS = new Set(['TotalRating', 'Goals', 'Assists', 'IncidentType', 'MatchTime', 'Player']);

/**
 * FM27's Player Stats screen: a table whose rows carry a person
 * (…/Items/<n>/<col>/2/3/1/Person/UniqueId) and his match numbers
 * (…/Items/<n>/binding/<Key>). Each tab of the screen loads more columns
 * (21 on the first, 54 by the last), so every press adds to the last.
 * FM26's equivalent (PlayerStatsExpanded) comes with its report and is
 * read by applyPlayerStatsScreen instead.
 */
export function parsePlayerMatchStats(lines: BindingLine[]): PlayerMatchStatsScreen | null {
  const tables = new Map<string, Map<number, Record<string, string>>>();
  const isHome = new Map<string, boolean>();
  for (const { path, value } of lines) {
    if (isPortal(path) || /\/PlayerStatsExpanded\d+\//.test(path)) continue;
    const top = path.match(/^\.\/([0-9a-f]{32}[0-9A-F]+)\/ishometeam$/);
    if (top) { isHome.set(top[1], value === 'True'); continue; }
    const m = path.match(/^(.*)\/Items\/([0-9A-F]+)\/(binding\/[A-Z][A-Za-z]+|[0-9A-F]+\/binding\/Name|[0-9A-F]+\/2\/3\/1\/Person\/UniqueId|[0-9A-F]+\/Player\/SquadNumber)$/);
    if (!m) continue;
    const t = tables.get(m[1]) ?? new Map<number, Record<string, string>>();
    const ix = parseInt(m[2], 16);
    const row = t.get(ix) ?? {};
    const key = m[3].replace(/^[0-9A-F]+\//, '');
    if (!(key in row)) row[key] = value;
    t.set(ix, row);
    tables.set(m[1], t);
  }

  let best: { path: string; players: StatsScreenPlayer[] } | null = null;
  for (const [path, items] of tables) {
    const players: StatsScreenPlayer[] = [];
    for (const [, r] of [...items].sort((a, b) => a[0] - b[0])) {
      const fmId = num(r['2/3/1/Person/UniqueId']);
      if (fmId == null || fmId <= 0) continue;
      const stats: Record<string, number> = {};
      for (const [k, v] of Object.entries(r)) {
        const sm = k.match(/^binding\/([A-Z][A-Za-z]+)$/);
        if (!sm || NOT_SCREEN_STATS.has(sm[1])) continue;
        const n = num(v);
        if (n != null) stats[sm[1]] = Math.round(n * 100) / 100;
      }
      const link = r['binding/Name'] ? decodeLinkText(r['binding/Name']) : null;
      const rating = num(r['binding/TotalRating']);
      players.push({
        fmId,
        name: link?.display ?? '',
        fullName: link?.full ?? null,
        shirt: num(r['Player/SquadNumber']),
        rating: rating != null && rating > 0 ? Math.round(rating * 100) / 100 : null,
        goals: num(r['binding/Goals']) ?? 0,
        assists: num(r['binding/Assists']) ?? 0,
        stats,
        incident: num(r['binding/IncidentType']),
        matchTime: num(r['binding/MatchTime']),
      });
    }
    // A real stats table: several players, each with a few numbers.
    if (players.length < 5 || players.filter((p) => Object.keys(p.stats).length >= 3).length < 5) continue;
    if (!best || players.length > best.players.length) best = { path, players };
  }
  if (!best) return null;
  const root = best.path.match(/^\.\/([0-9a-f]{32}[0-9A-F]+)\//)?.[1];
  return { kind: 'player_match_stats', home: root != null && isHome.has(root) ? isHome.get(root)! : null, players: best.players };
}

export interface StatsMatchRow {
  match_id: number;
  fm_id: number | null;
  name: string;
  rating: number | null;
  goals: number | null;
  assists: number | null;
}

/**
 * Each player's minutes from FM27's Player Stats screen — its Time column
 * is the only place FM27 shows substitutions (the report's rows don't).
 * By FM id; a player who didn't play, or whose minutes can't be told, is
 * left out. 120 when anyone came on or off after 90'. A player who came on
 * and went off (6) only shows when he left: when he came on is the one
 * departure no one else came on for, if that's unambiguous.
 */
export function statsScreenMinutes(screen: PlayerMatchStatsScreen): Map<number, ReportMinutes> {
  const out = new Map<number, ReportMinutes>();
  const played = screen.players.filter((p) => p.rating != null);
  const subTimes = played.filter((p) => (p.incident === 1 || p.incident === 2 || p.incident === 6) && p.matchTime != null);
  const length = subTimes.some((p) => (p.matchTime as number) > 90) ? 120 : 90;
  for (const p of played) {
    const t = p.matchTime;
    switch (p.incident) {
      case 0: case null: case 3:
        out.set(p.fmId, { started: true, minutes_played: length, sub_on_minute: null, sub_off_minute: null });
        break;
      case 1:
        if (t != null) out.set(p.fmId, { started: false, minutes_played: Math.max(1, length - t), sub_on_minute: t, sub_off_minute: null });
        break;
      case 2:
        if (t != null) out.set(p.fmId, { started: true, minutes_played: t, sub_on_minute: null, sub_off_minute: t });
        break;
      case 4:
        if (t != null) out.set(p.fmId, { started: true, minutes_played: t, sub_on_minute: null, sub_off_minute: null });
        break;
    }
  }
  // On-and-off players: pair each with a departure nobody came on for.
  const both = played.filter((p) => p.incident === 6 && p.matchTime != null).sort((a, b) => (a.matchTime as number) - (b.matchTime as number));
  if (both.length > 0) {
    const ons = new Map<number, number>();
    for (const p of played) if (p.incident === 1 && p.matchTime != null) ons.set(p.matchTime, (ons.get(p.matchTime) ?? 0) + 1);
    const free: number[] = [];
    for (const p of [...played.filter((x) => x.incident === 2), ...both].filter((x) => x.matchTime != null).sort((a, b) => (a.matchTime as number) - (b.matchTime as number))) {
      const t = p.matchTime as number;
      const n = ons.get(t) ?? 0;
      if (n > 0) ons.set(t, n - 1);
      else free.push(t);
    }
    if (free.length === both.length && both.every((p, i) => free[i] < (p.matchTime as number))) {
      both.forEach((p, i) => out.set(p.fmId, {
        started: false, minutes_played: (p.matchTime as number) - free[i], sub_on_minute: free[i], sub_off_minute: p.matchTime,
      }));
    }
  }
  return out;
}

/**
 * Which stored match a Player Stats screen belongs to — it names none. A
 * match's ratings are a fingerprint: the match where the most of the
 * screen's rated players (by FM id, else by name) have the same rating,
 * goals and assists. Needs three or more, and most of the players found
 * in that match.
 *
 * A match saved without ratings (sent at the whistle, its report never
 * read — every rating 0) has only who played: then it's the match that
 * holds most of the screen's players (7+, and 70% of them) with every
 * one's goals and assists agreeing. Rated matches are tried first; a tie
 * is no answer (null), never a guess.
 */
export function pickStatsMatch(screen: PlayerMatchStatsScreen, rows: StatsMatchRow[]): number | null {
  const rated = screen.players.filter((p) => p.rating != null);
  if (rated.length < 3) return null;
  const byMatch = new Map<number, StatsMatchRow[]>();
  for (const r of rows) byMatch.set(r.match_id, [...(byMatch.get(r.match_id) ?? []), r]);
  const byRating: Array<[number, number]> = [];
  const byLineup: Array<[number, number]> = [];
  for (const [matchId, list] of byMatch) {
    let hits = 0;
    let found = 0;
    let unrated = 0;
    let unratedAgree = 0;
    for (const p of rated) {
      // The screen names a player as his squad does ("Sagiv Jehezkel"); a match made from a
      // report stores the report's surname ("Jehezkel") and no FM id — his surname counts too.
      const keys = new Set([normName(p.name), normName(appName(p.name)), normName(p.fullName ?? ''), normName(appName(initialSurname(p.name) ?? ''))].filter(Boolean));
      const r = list.find((x) => x.fm_id != null && x.fm_id === p.fmId) ?? list.find((x) => keys.has(normName(x.name)));
      if (!r) continue;
      const ga = Number(r.goals ?? 0) === p.goals && Number(r.assists ?? 0) === p.assists;
      const stored = r.rating != null && Number(r.rating) > 0 ? Number(r.rating) : null;
      if (stored == null) {
        unrated++;
        if (ga) unratedAgree++;
        continue;
      }
      found++;
      if (Math.abs(stored - (p.rating as number)) <= 0.011 && ga) hits++;
    }
    // Three or more agreeing, and most of the players both sides know.
    if (hits >= 3 && hits >= found * 0.6) byRating.push([matchId, hits]);
    else if (found === 0 && unrated >= 7 && unrated >= rated.length * 0.7 && unratedAgree === unrated) byLineup.push([matchId, unrated]);
  }
  for (const ok of [byRating, byLineup]) {
    if (ok.length === 0) continue;
    ok.sort((a, b) => b[1] - a[1]);
    if (ok[1] && ok[1][1] === ok[0][1]) return null;
    return ok[0][0];
  }
  return null;
}

// ── classify ────────────────────────────────────────────────────────────

export type ParsedScreen = MatchReport | LeagueTable | KnockoutRound | Schedule | Squad | TransferHistory | PlayerMatchStatsScreen;

/** Everything recognisable on the screen the lines came from. */
export function parseScreen(lines: BindingLine[]): ParsedScreen[] {
  const out: ParsedScreen[] = [];
  const report = parseMatchReport(lines);
  if (report && (report.players.length > 0 || report.homeGoals != null)) out.push(report);
  out.push(...parseLeagueTables(lines));
  const ko = parseKnockoutRound(lines);
  if (ko) out.push(ko);
  const schedule = parseSchedule(lines);
  if (schedule && schedule.fixtures.some((f) => !f.played)) out.push(schedule);
  const squad = parseSquad(lines);
  if (squad) out.push(squad);
  const transfers = parseTransferHistory(lines);
  if (transfers) out.push(transfers);
  // FM26's stats screen rides with its report (applyPlayerStatsScreen).
  // FM27's is its own screen — and since 27.2.1 the report's card (score and
  // all) stays bound under it, so it is read beside the report.
  if (!report || !report.players.some((p) => Object.keys(p.stats).length > 0)) {
    const stats = parsePlayerMatchStats(lines);
    if (stats) out.push(stats);
  }
  return out;
}

// ── into the app's shapes ───────────────────────────────────────────────

/** FM's stage name → our bracket round key (src/knockoutBracket.ts). */
export function knockoutRoundKey(stage: string | null | undefined): 'playoff' | 'r16' | 'qf' | 'sf' | 'final' | null {
  const k = String(stage ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!k) return null;
  if (k.includes('playoff')) return 'playoff';
  if (k === 'roundof16' || k === 'lastsixteen' || k === 'last16') return 'r16';
  if (k.startsWith('quarterfinal')) return 'qf';
  if (k.startsWith('semifinal')) return 'sf';
  if (k === 'final') return 'final';
  return null;
}

/**
 * A domestic cup round's bracket key. FM names them "Fourth Round" (the
 * State Cup's 32-team round), … — names past that aren't confirmed, and the
 * round is drawn anew each time, so the number of ties decides: 16 → r32,
 * 8 → r16, 4 → qf, 2 → sf, 1 → final. Bigger rounds come before the
 * bracket (null) — our tie in them is a match like any other.
 */
export function cupRoundKey(stage: string | null | undefined, ties: number): 'r32' | 'r16' | 'qf' | 'sf' | 'final' | null {
  const named = knockoutRoundKey(stage);
  if (named && named !== 'playoff') return named;
  return ({ 16: 'r32', 8: 'r16', 4: 'qf', 2: 'sf', 1: 'final' } as const)[ties as 16 | 8 | 4 | 2 | 1] ?? null;
}

/** Our team's stats from a report, in the match row's columns. */
export function reportMatchFields(report: MatchReport, side: 'home' | 'away'): Record<string, unknown> {
  const s = side === 'home' ? report.home : report.away;
  const round1 = (n: number | undefined) => (n == null ? undefined : Math.round(n * 100) / 100);
  const out: Record<string, unknown> = {
    stadium: report.stadium ?? undefined,
    opponent_manager: (side === 'home' ? report.awayManager : report.homeManager) ?? undefined,
    possession: s.possession,
    xg: round1(s.xg),
    oppda: round1(s.oppda),
    pass_accuracy: s.passAccuracy,
    shots_on_target: s.shotsOnTarget,
    total_shots: s.shots,
    corners: s.corners,
    fouls: s.fouls,
    crosses_completed: s.crossesCompleted,
    crosses_total: s.crossesAttempted,
    clear_cut_chances: s.clearCutChances,
    woodwork: s.woodwork,
    final_third_passes: s.finalThirdPasses,
    offsides: s.offsides,
  };
  for (const k of Object.keys(out)) if (out[k] == null) delete out[k];
  return out;
}

/** Both teams' stats, ours first (matches.fm_team_stats). */
export function reportTeamStats(report: MatchReport, side: 'home' | 'away'): MatchTeamStats {
  const us = side === 'home' ? report.home : report.away;
  const them = side === 'home' ? report.away : report.home;
  return sanitizeTeamStats({ us, them }) ?? { us: {}, them: {} };
}

const normName = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Our side's players who played, in the plugin's match-player shape. */
export function reportPlayers(report: MatchReport, side: 'home' | 'away'): Record<string, unknown>[] {
  const length = reportMatchLength(report);
  const rated = report.players
    .filter((p) => p.side === side && p.rating != null)
    .map((p) => ({
      ...(reportMinutes(p, length) ?? {}),
      name: p.name,
      goals: p.goals,
      assists: p.assists,
      rating: p.rating,
      ...(p.keyStatsOnly ? {} : { yellow_cards: p.yellow ? 1 : 0, red_cards: p.red ? 1 : 0 }),
      ...(p.fmId != null ? { fm_id: p.fmId } : {}),
      ...(p.fullName ? { full_name: p.fullName } : {}),
      ...(Object.keys(p.stats).length ? { fm_stats: p.stats } : {}),
      ...(p.yellowMinute != null ? { yellow_card_minute: p.yellowMinute } : {}),
      ...(p.redMinute != null ? { red_card_minute: p.redMinute } : {}),
    }));
  return [...rated, ...eventOnlyPlayers(report, side, new Set(rated.map((p) => p.name)))];
}

/** "G. Mora" → "Mora", "Bruninho" → "Bruninho": the tile's short name as
 *  the report's player rows spell it. */
const tileName = (l: LinkText) => l.display.replace(/^[^\s.]+\.\s*/, '').trim();

/** Our side's row for a tile name — by full name, else by surname. */
function rowFor(report: MatchReport, s: 'home' | 'away', l: LinkText | null): ReportPlayer | null {
  if (!l) return null;
  const full = normName(l.full ?? '');
  const surname = normName(tileName(l));
  const pool = report.players.filter((p) => p.side === s);
  return (full ? pool.find((p) => normName(p.fullName ?? '') === full) : undefined)
    ?? pool.find((p) => normName(p.name) === surname) ?? null;
}

/**
 * Our scorers and assisters whom the tile names but the report's player
 * rows leave out — FM's lists don't always show every player (Bruninho's
 * assist in Maccabi Haifa 5-2 Celtic) — added by the tile's name with
 * their goals and assists, no rating, so the goal links to them. Only
 * when the tile accounts for the whole score (reportGoals).
 */
function eventOnlyPlayers(report: MatchReport, side: 'home' | 'away', listed: Set<unknown>): Record<string, unknown>[] {
  // Only from a complete tile — a capped one could undercount their goals.
  if (!reportGoals(report, side)) return [];
  const extra = new Map<string, { name: string; goals: number; assists: number }>();
  const add = (l: LinkText | null, kind: 'goals' | 'assists') => {
    if (!l) return;
    const name = rowFor(report, side, l)?.name ?? tileName(l);
    if (!name || listed.has(name)) return;
    const e = extra.get(name) ?? { name, goals: 0, assists: 0 };
    e[kind]++;
    extra.set(name, e);
  };
  for (const e of report.events) {
    if (e.side !== side || (e.incident !== EVENT_GOAL && e.incident !== EVENT_PENALTY)) continue;
    if (!rowFor(report, side === 'home' ? 'away' : 'home', e.player)) add(e.player, 'goals');
    add(e.assist, 'assists');
  }
  return [...extra.values()];
}

/** The Match Events tile's codes, each confirmed on a real match. Any
 *  other code makes no goals (unknownEventCodes), so nothing is ever saved
 *  as the wrong kind of goal. */
const EVENT_GOAL = 0;
/** Nice 1-4 Maccabi Haifa: the row sits on the side the goal counts for,
 *  the player is from the other team. */
const EVENT_OWN_GOAL = 1;
/** A scored penalty — Maccabi Haifa 5-2 Celtic (Høgh 30'): no assister,
 *  and it counts in the scorer's Goals. */
const EVENT_PENALTY = 2;
const EVENT_SENT_OFF = 3;
/** Shootout kicks, scored / missed — Maccabi Haifa 1-1 p Maccabi Tel-Aviv
 *  (Toto Cup): every kick at the last minute, sides alternating. Not
 *  goals; known only on a report whose result carries the "p". */
const EVENT_SHOOTOUT_SCORED = 4;
const EVENT_SHOOTOUT_MISSED = 5;
const isGoal = (incident: number | null) => incident === EVENT_GOAL || incident === EVENT_OWN_GOAL || incident === EVENT_PENALTY;

/** A side took a penalty the tile doesn't show as scored (xG beyond
 *  non-penalty xG — the Advanced Stats tab carries both, ~0.76 a kick):
 *  most likely missed, but it can't be told from the tile, so no goals. */
function unmarkedPenalty(report: MatchReport, s: 'home' | 'away'): boolean {
  const t = s === 'home' ? report.home : report.away;
  return t.xg != null && t.npxg != null && t.xg - t.npxg > 0.3
    && !report.events.some((e) => e.side === s && e.incident === EVENT_PENALTY);
}

export function penaltyXg(report: MatchReport): boolean {
  return unmarkedPenalty(report, 'home') || unmarkedPenalty(report, 'away');
}

/** The tile's event codes the app doesn't know yet (see EVENT_GOAL). */
export function unknownEventCodes(report: MatchReport): number[] {
  const shootout = (c: number) => report.shootout && (c === EVENT_SHOOTOUT_SCORED || c === EVENT_SHOOTOUT_MISSED);
  return [...new Set(report.events.map((e) => e.incident).filter((c): c is number => c != null && !isGoal(c) && c !== EVENT_SENT_OFF && !shootout(c)))];
}

export interface ReportGoals {
  goal_events: Array<{ player_name: string; assist_player_name: string | null; minute: number; is_own_goal: boolean; is_penalty: boolean }>;
  opposition_goal_events: Array<{ scorer_name: string; minute: number; is_penalty: boolean }>;
}

/**
 * The match's goals from the report's Match Events tile, in the upload
 * pipeline's shape — names as the report's player rows have them. Null
 * unless the tile accounts for every goal of the score (each side's count
 * must equal its goals), so a partial or misread tile never makes a match
 * — and none while a penalty can't be told from a goal (unknownEventCodes,
 * penaltyXg): a penalty is never saved as a plain goal; a scored one
 * (EVENT_PENALTY) is marked is_penalty. A goal on our side by one of their
 * players is an own goal in our favour (the OCR convention); one of ours
 * on their side isn't listed.
 */
export function reportGoals(report: MatchReport, side: 'home' | 'away'): ReportGoals | null {
  if (unknownEventCodes(report).length > 0) return null;
  if (penaltyXg(report)) return null;
  const goals = report.events.filter((e) => isGoal(e.incident) && e.player && e.side);
  const count = (s: 'home' | 'away') => goals.filter((e) => e.side === s).length;
  if (report.homeGoals == null || report.awayGoals == null) return null;
  if (count('home') !== report.homeGoals || count('away') !== report.awayGoals) return null;
  const findIn = (s: 'home' | 'away', l: LinkText | null) => rowFor(report, s, l);
  const them = side === 'home' ? 'away' : 'home';
  const out: ReportGoals = { goal_events: [], opposition_goal_events: [] };
  for (const e of goals) {
    const minute = e.minute ?? 0;
    if (e.incident === EVENT_OWN_GOAL) {
      // Theirs into their own net counts for us; ours into our own net is
      // a goal against us with no opposition scorer to record.
      if (e.side === side) {
        out.goal_events.push({
          player_name: findIn(them, e.player)?.name ?? appName(e.player!.display),
          assist_player_name: null,
          minute,
          is_own_goal: true,
          is_penalty: false,
        });
      }
      continue;
    }
    const isPenalty = e.incident === EVENT_PENALTY;
    if (e.side === side) {
      // A goal (not an own goal — that's code 1) on our side is ours even
      // when the player rows leave the scorer out (eventOnlyPlayers adds him).
      const theirs = findIn(side, e.player) ? null : findIn(them, e.player);
      const scorer = theirs ? null : findIn(side, e.player)?.name ?? tileName(e.player!);
      out.goal_events.push({
        player_name: scorer ?? theirs!.name,
        assist_player_name: scorer && e.assist ? findIn(side, e.assist)?.name ?? tileName(e.assist) : null,
        minute,
        is_own_goal: !scorer,
        is_penalty: isPenalty && !!scorer,
      });
    } else if (!findIn(side, e.player)) {
      out.opposition_goal_events.push({ scorer_name: findIn(them, e.player)?.name ?? appName(e.player!.display), minute, is_penalty: isPenalty });
    }
  }
  return out;
}

/**
 * Their scorers alone, when the tile can't give the whole match: plugins
 * before 0.8.4 sent only its first 10 rows (rows A–F were filtered out),
 * so a big win (14-1) never adds up on our side even though their goal
 * is in it. Same rules, one side: no unknown code,
 * no unmarked penalty of theirs, and their goals in the tile add up to
 * their score — otherwise nothing.
 */
export function reportOppositionGoals(report: MatchReport, side: 'home' | 'away'): ReportGoals['opposition_goal_events'] | null {
  if (unknownEventCodes(report).length > 0) return null;
  const them = side === 'home' ? 'away' : 'home';
  if (unmarkedPenalty(report, them)) return null;
  const theirScore = them === 'home' ? report.homeGoals : report.awayGoals;
  if (theirScore == null) return null;
  const counted = report.events.filter((e) => e.side === them && e.player && isGoal(e.incident));
  if (counted.length !== theirScore) return null;
  const ours = new Set(report.players.filter((p) => p.side === side).flatMap((p) => [normName(p.fullName ?? ''), normName(p.name)]).filter(Boolean));
  const out: ReportGoals['opposition_goal_events'] = [];
  for (const e of counted) {
    if (e.incident === EVENT_OWN_GOAL) continue;
    const full = normName(e.player!.full ?? '');
    const surname = normName(e.player!.display.replace(/^[^\s.]+\.\s*/, ''));
    if ((full && ours.has(full)) || ours.has(surname)) continue;
    const row = report.players.find((p) => p.side === them && ((full && normName(p.fullName ?? '') === full) || normName(p.name) === surname));
    out.push({ scorer_name: row?.name ?? appName(e.player!.display), minute: e.minute ?? 0, is_penalty: e.incident === EVENT_PENALTY });
  }
  return out;
}

/** What the report knows that no match column holds: FM's player of the
 *  match and the weather (matches.weather / fm_potm …, via pluginMatchExtras). */
export function reportInfo(report: MatchReport): Record<string, unknown> {
  return {
    weather: report.weather ?? undefined,
    potm: report.playerOfTheMatch?.name ?? undefined,
    potm_rating: report.playerOfTheMatch?.rating != null ? Math.round(report.playerOfTheMatch.rating * 100) / 100 : undefined,
  };
}

/** Their players as the report rates them — FM26's rows, or FM27's
 *  formation tile (its XI; a goal there is a "scored" flag). */
export function reportOppositionPlayers(report: MatchReport, side: 'home' | 'away'): Record<string, unknown>[] {
  return report.players
    .filter((p) => p.side !== side && (p.rating != null || p.subbedOn))
    .map((p) => ({
      name: p.name,
      full_name: p.fullName ?? undefined,
      shirt: p.shirt ?? undefined,
      rating: p.rating ?? undefined,
      goals: p.goals,
      assists: p.assists,
      red: p.red,
      sub: p.subbedOn,
    }));
}

/** A whole match from a report alone — back-fills one the app has, or
 *  creates a missing one when the report's goals add up (reportGoals). */
/**
 * The shootout's score, ours first, from the Match Events tile's kicks
 * (code 4 scored / 5 missed, in FM's order) — only when those kicks end the
 * shootout by the rules: decided on the very last kick listed (five each,
 * then sudden death). A tile that stops short (FM's list can be cut off —
 * the Toto Cup fixture shows 10–10 after 11 rounds) or runs on past the end
 * gives nothing rather than a wrong score.
 */
export function reportShootout(report: MatchReport, side: 'home' | 'away'): { pens_for: number; pens_against: number } | null {
  if (!report.shootout) return null;
  const kicks = report.events.filter((e) => (e.incident === EVENT_SHOOTOUT_SCORED || e.incident === EVENT_SHOOTOUT_MISSED) && (e.side === 'home' || e.side === 'away'));
  if (kicks.length === 0) return null;
  const taken = { home: 0, away: 0 };
  const scored = { home: 0, away: 0 };
  const decided = () => {
    if (taken.home <= 5 && taken.away <= 5) {
      if (scored.home > scored.away + (5 - taken.away)) return true;
      if (scored.away > scored.home + (5 - taken.home)) return true;
    }
    return taken.home === taken.away && taken.home >= 5 && scored.home !== scored.away;
  };
  for (let i = 0; i < kicks.length; i++) {
    const k = kicks[i];
    const s = k.side as 'home' | 'away';
    taken[s]++;
    if (k.incident === EVENT_SHOOTOUT_SCORED) scored[s]++;
    if (decided()) {
      if (i !== kicks.length - 1) return null;
      return side === 'home' ? { pens_for: scored.home, pens_against: scored.away } : { pens_for: scored.away, pens_against: scored.home };
    }
  }
  return null;
}

export function reportToMatch(report: MatchReport, side: 'home' | 'away'): Record<string, unknown> {
  const us = side === 'home';
  const goals = reportGoals(report, side);
  return {
    opponent: (us ? report.awayTeam : report.homeTeam) ?? '',
    competition: report.competition ?? '',
    match_date: report.date ?? undefined,
    goals_for: (us ? report.homeGoals : report.awayGoals) ?? 0,
    goals_against: (us ? report.awayGoals : report.homeGoals) ?? 0,
    venue: side,
    ...(reportShootout(report, side) ?? {}),
    ...reportMatchFields(report, side),
    fm_team_stats: reportTeamStats(report, side),
    fm_info: reportInfo(report),
    fm_opposition_players: reportOppositionPlayers(report, side),
    players: reportPlayers(report, side),
    // A tile that can't give every goal still gives their scorers when
    // their side adds up — never our goal_events, so it creates no match.
    ...(goals ?? { opposition_goal_events: reportOppositionGoals(report, side) ?? undefined }),
  };
}

/**
 * The match the plugin recorded at the final whistle, completed with the
 * report's ratings and team stats. The recording stays authoritative for
 * everything it has (score, scorers, minutes); the report only fills gaps.
 */
export function mergeReportIntoMatch(match: Record<string, any>, report: MatchReport, side: 'home' | 'away'): Record<string, any> {
  const out: Record<string, any> = { ...match };
  for (const [k, v] of Object.entries(reportMatchFields(report, side))) {
    if (out[k] == null || out[k] === '' || out[k] === 0) out[k] = v;
  }
  if (!out.competition && report.competition) out.competition = report.competition;
  const pens = reportShootout(report, side);
  if (pens && out.pens_for == null && out.pens_against == null) Object.assign(out, pens);
  out.fm_team_stats = reportTeamStats(report, side);
  out.fm_info = { ...reportInfo(report), ...(match.fm_info ?? {}) };
  out.fm_opposition_players = reportOppositionPlayers(report, side);
  const rows = report.players.filter((p) => p.side === side);
  out.players = (Array.isArray(match.players) ? match.players : []).map((p: any) => {
    const row = rows.find((r) => r.fmId != null && Number(p.fm_id) === r.fmId)
      ?? rows.find((r) => normName(r.name) === normName(String(p.name ?? '')));
    if (!row) return p;
    let withStats = Object.keys(row.stats).length ? { ...p, fm_stats: { ...row.stats, ...(p.fm_stats ?? {}) } } : p;
    // The recording's own minutes win; the report fills them only when absent.
    const mins = p.minutes_played == null ? reportMinutes(row, reportMatchLength(report)) : null;
    if (mins) withStats = { ...mins, ...withStats, minutes_played: mins.minutes_played };
    if (row.yellowMinute != null && withStats.yellow_card_minute == null) withStats = { ...withStats, yellow_card_minute: row.yellowMinute };
    if (row.redMinute != null && withStats.red_card_minute == null) withStats = { ...withStats, red_card_minute: row.redMinute };
    if (row.rating == null || Number(p.rating) > 0) return withStats;
    return { ...withStats, rating: row.rating };
  });
  return out;
}

/** "UEFA Champions League" → the app's UEFA competition name; null for anything else. */
export function uefaCompetition(name: string | null | undefined): 'Champions League' | 'Europa League' | 'Conference League' | null {
  const k = String(name ?? '').toLowerCase();
  if (k.includes('qualif')) return null;
  if (k.includes('champions league')) return 'Champions League';
  if (k.includes('europa league')) return 'Europa League';
  if (k.includes('conference league')) return 'Conference League';
  return null;
}
