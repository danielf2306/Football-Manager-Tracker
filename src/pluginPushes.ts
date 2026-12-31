/* ──────────────────────────────────────────────────────────────────────────
   pluginPushes — push alerts for things the FM26 in-game plugin detects
   that a screenshot never could (who came off the bench, injuries, FM's
   own "first goal for the club" moments), plus red cards for any match.

   Rule of thumb for the project: every new kind of data we start
   detecting gets a matching push here or in pushTriggers.ts.

   The message builders are pure (tested in pluginPushes.test.ts); the
   check* functions read the DB and hand the messages to sendPush, which
   dedupes on eventKey and honours the category mute switches.
   ────────────────────────────────────────────────────────────────────── */
import type { Db } from './db-wrapper.js';
import { sendPush, type PushMessage } from './push.js';
import { roundLabel, type BracketChange } from './knockoutBracket.js';

export interface PushMatchContext {
  matchId: number;
  teamName: string | null;
  opponent: string | null;
  competition: string | null;
  goalsFor: number;
  goalsAgainst: number;
  venue: string | null;
  teamColor: string | null;
}

/** FM commentary-event kinds the plugin forwards (fm_events). */
export interface FmMatchEvent {
  kind: string;
  minute: number | null;
  playerId: number;
  playerName: string;
}

const vs = (c: PushMatchContext) => (c.opponent ? ` vs ${c.opponent}` : '');
const at = (minute: number | null) => (minute != null && minute > 0 ? ` in the ${minute}'` : '');

export function matchRecordedMessage(c: PushMatchContext, scorers: Array<{ name: string; goals: number }>): PushMessage {
  const us = c.teamName ?? 'Us';
  const them = c.opponent ?? 'Opponent';
  const line = c.venue === 'away'
    ? `${them} ${c.goalsAgainst}-${c.goalsFor} ${us}`
    : `${us} ${c.goalsFor}-${c.goalsAgainst} ${them}`;
  const scorerText = scorers
    .slice(0, 4)
    .map((s) => (s.goals > 1 ? `${s.name} ×${s.goals}` : s.name))
    .join(', ');
  return {
    eventKey: `plugin_match:${c.matchId}`,
    category: 'plugin_match_recorded',
    title: `📥 Match saved from FM — ${line}`,
    body: [c.competition, scorerText].filter(Boolean).join(' · ') || 'Recorded in-game, no upload needed.',
    data: { matchId: String(c.matchId) },
    teamColor: c.teamColor ?? undefined,
  };
}

export function superSubMessage(
  c: PushMatchContext,
  p: { playerId: number; name: string; subOnMinute: number | null; goals: number; assists: number },
): PushMessage | null {
  if (p.goals <= 0 && p.assists <= 0) return null;
  const what = [p.goals > 0 && (p.goals > 1 ? `${p.goals} goals` : 'a goal'), p.assists > 0 && (p.assists > 1 ? `${p.assists} assists` : 'an assist')]
    .filter(Boolean)
    .join(' and ');
  return {
    eventKey: `super_sub:match:${c.matchId}:player:${p.playerId}:${p.goals}:${p.assists}`,
    category: 'super_sub',
    title: `🔁 Super sub — ${p.name}`,
    body: `Came on${p.subOnMinute != null ? ` in the ${p.subOnMinute}'` : ''} and added ${what}${vs(c)}.`,
    data: { matchId: String(c.matchId), playerId: String(p.playerId), playerName: p.name },
    teamColor: c.teamColor ?? undefined,
  };
}

export function redCardMessage(c: PushMatchContext, p: { playerId: number; name: string }): PushMessage {
  return {
    eventKey: `red_card:match:${c.matchId}:player:${p.playerId}`,
    category: 'red_card',
    title: `🟥 ${p.name} sent off`,
    body: `Red card${vs(c)}${c.competition ? ` (${c.competition})` : ''}.`,
    data: { matchId: String(c.matchId), playerId: String(p.playerId), playerName: p.name },
    teamColor: c.teamColor ?? undefined,
  };
}

/** One of theirs scored against us again — he already had goals against us
 *  from another match (this save). Once per scorer per match. */
export function repeatOppositionScorerMessage(
  c: PushMatchContext,
  s: { name: string; earlier: number; minutes: Array<number | null>; penalties: number },
): PushMessage | null {
  const now = s.minutes.length;
  if (s.earlier < 1 || now < 1) return null;
  const mins = s.minutes.filter((m): m is number => m != null && m > 0).map((m) => `${m}'`);
  return {
    eventKey: `opp_repeat_scorer:match:${c.matchId}:${s.name.toLowerCase()}`,
    category: 'opposition_repeat_scorer',
    title: `🎯 ${s.name} scores against us again`,
    body: [
      `${s.earlier + now} goals against you for ${c.opponent ?? 'the opposition'}`,
      [mins.join(', '), s.penalties > 0 && (s.penalties > 1 ? `${s.penalties} pens` : 'pen')].filter(Boolean).join(' · '),
      c.competition,
    ].filter(Boolean).join(' · ') + '.',
    data: { matchId: String(c.matchId) },
    teamColor: c.teamColor ?? undefined,
  };
}

/** Injury / FM-moment events → messages. Red cards are handled from
 *  match_player_stats (redCardMessage) so they also work for OCR uploads. */
export function fmEventMessage(c: PushMatchContext, e: FmMatchEvent): PushMessage | null {
  const base = {
    data: { matchId: String(c.matchId), playerId: String(e.playerId), playerName: e.playerName },
    teamColor: c.teamColor ?? undefined,
  };
  switch (e.kind) {
    case 'EventPlayerInjuredForcedOff':
    case 'EventPlayerInjuredSentOff':
      return {
        ...base,
        eventKey: `injury:match:${c.matchId}:player:${e.playerId}`,
        category: 'player_injury',
        title: `🩹 ${e.playerName} injured`,
        body: `Forced off${at(e.minute)}${vs(c)}.`,
      };
    case 'EventFirstEverGoalForClub':
      return {
        ...base,
        eventKey: `story:first_goal:player:${e.playerId}`,
        category: 'player_story',
        title: `🎉 ${e.playerName} — first goal for ${c.teamName ?? 'the club'}!`,
        body: `Off the mark${at(e.minute)}${vs(c)}.`,
      };
    case 'EventScoredAgainstFormerClub':
      return {
        ...base,
        eventKey: `story:former_club:match:${c.matchId}:player:${e.playerId}`,
        category: 'player_story',
        title: `😈 ${e.playerName} scores against a former club`,
        body: `Netted${at(e.minute)}${vs(c)}.`,
      };
    default:
      return null;
  }
}

/** An existing (screenshot) match was completed with in-game data. */
export function matchEnrichedMessage(c: PushMatchContext, inboxId: number, description: string): PushMessage {
  const base = matchRecordedMessage(c, []);
  return {
    eventKey: `plugin_enrich:${c.matchId}:${inboxId}`,
    category: 'plugin_match_recorded',
    title: base.title.replace('📥 Match saved from FM', '🧩 Match completed from FM'),
    body: description,
    data: { matchId: String(c.matchId) },
    teamColor: c.teamColor ?? undefined,
  };
}

/** Matches FM Match Data completed from the save file (0.29.0) — one push for
 *  the whole read instead of one per match; tapping opens the plugin screen. */
export function saveFillMessage(inboxId: number, completed: Array<{ opponent: string | null }>, added: number, teamColor: string | null): PushMessage | null {
  if (completed.length === 0 && added === 0) return null;
  const parts = [
    completed.length > 0 && `${completed.length} match${completed.length === 1 ? '' : 'es'} completed`,
    added > 0 && `${added} added`,
  ].filter(Boolean).join(' · ');
  const names = completed.map((c) => c.opponent).filter((n): n is string => !!n);
  const list = names.length > 0 ? ` — vs ${names.slice(0, 3).join(', ')}${names.length > 3 ? ` +${names.length - 3}` : ''}` : '';
  return {
    eventKey: `plugin_save_fill:${inboxId}`,
    category: 'plugin_match_recorded',
    title: `📂 From the save: ${parts}`,
    body: `Minutes, goals and team numbers read from your FM save${list}.`,
    data: { inboxId: String(inboxId) },
    teamColor: teamColor ?? undefined,
  };
}

/** What FM Match Data's sync handed the app (0.30.0) — one push per sync,
 *  collected over its batches; tapping opens the plugin screen. */
export function trackerSyncMessage(inboxId: number, completed: Array<{ opponent: string | null }>, added: number, teamColor: string | null): PushMessage | null {
  if (completed.length === 0 && added === 0) return null;
  // Just that data came in and the two are in sync — the user's call; the
  // details are on the plugin screen it opens.
  return {
    eventKey: `plugin_tracker_sync:${inboxId}`,
    category: 'plugin_match_recorded',
    title: '🔄 Synced with the in-game Tracker',
    body: 'New data was uploaded to the app.',
    data: { inboxId: String(inboxId) },
    teamColor: teamColor ?? undefined,
  };
}

/** FM's Player Stats screen added numbers to a match (one push per INS
 *  that added something — each tab of the screen brings more columns). */
export function playerStatsAddedMessage(c: PushMatchContext, inboxId: number, players: number, added: number, ratings = 0): PushMessage {
  const base = matchRecordedMessage(c, []);
  return {
    eventKey: `plugin_player_stats:${c.matchId}:${inboxId}`,
    category: 'plugin_match_recorded',
    title: base.title.replace('📥 Match saved from FM', '📊 Player stats from FM'),
    body: `${players} player${players === 1 ? '' : 's'} · ${added} number${added === 1 ? '' : 's'} added${ratings > 0 ? ` (${ratings} rating${ratings === 1 ? '' : 's'})` : ''} — tap for the match`,
    data: { matchId: String(c.matchId) },
    teamColor: c.teamColor ?? undefined,
  };
}

/** A change in a UEFA knockout tree (see bracketChanges). */
export function knockoutChangeMessage(
  change: BracketChange,
  competition: string,
  seasonId: number,
  teamName: string | null,
  teamColor: string | null,
): PushMessage {
  const european = /champions league|europa league|conference league/i.test(competition);
  const base = {
    category: european ? 'european_knockouts' as const : 'cup_knockouts' as const,
    teamColor: teamColor ?? undefined,
    data: { seasonId: String(seasonId), competition },
  };
  const comp = competition;
  switch (change.type) {
    case 'draw':
      return { ...base, eventKey: `ko:${seasonId}:${comp}:${change.round}:draw:${change.opponent}`,
        title: `🎲 ${comp} draw — ${change.opponent}`,
        body: `${teamName ?? 'You'} will face ${change.opponent} in ${roundLabel(change.round)}.` };
    case 'advanced':
      return { ...base, eventKey: `ko:${seasonId}:${comp}:${change.round}:through`,
        title: change.round === 'final' ? `🏆 ${teamName ?? 'You'} win the ${comp}!` : `✅ Through in the ${comp}`,
        body: change.round === 'final'
          ? `Beat ${change.opponent} in the final.`
          : `Knocked out ${change.opponent} in ${roundLabel(change.round)}.` };
    case 'eliminated':
      return { ...base, eventKey: `ko:${seasonId}:${comp}:${change.round}:out`,
        title: `❌ Out of the ${comp}`,
        body: `${change.opponent} knocked ${teamName ?? 'you'} out in ${roundLabel(change.round)}.` };
    case 'champion':
      return { ...base, eventKey: `ko:${seasonId}:${comp}:champion`,
        title: change.isUs ? `🏆 ${change.winner} win the ${comp}!` : `🏆 ${change.winner} win the ${comp}`,
        body: `Beat ${change.runnerUp} in the final.` };
  }
}

/** A league table read in-game: where we stand now. */
export function tableUpdateMessage(t: {
  seasonId: number; competition: string; played: number; position: number; points: number;
  previousPosition: number | null; teamColor: string | null;
}): PushMessage {
  const ord = (n: number) => n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th');
  const move = t.previousPosition == null || t.previousPosition === t.position ? ''
    : t.position < t.previousPosition ? ` (up from ${ord(t.previousPosition)})` : ` (down from ${ord(t.previousPosition)})`;
  return {
    // Points too: a cup group's row can change with the games count it
    // was last pushed at (and a re-read of the same table still dedupes).
    eventKey: `table:${t.seasonId}:${t.competition}:${t.played}:${t.points}`,
    category: 'league_table_update',
    title: `📊 ${t.competition} — ${ord(t.position)}${move}`,
    body: `${t.points} pts after ${t.played} ${t.played === 1 ? 'game' : 'games'}.`,
    data: { seasonId: String(t.seasonId), competition: t.competition },
    teamColor: t.teamColor ?? undefined,
  };
}

/** The next match changed (a new one is up after a result, or a draw/
 *  reschedule moved it). */
export function nextFixtureMessage(
  f: { seasonId: number; date: string; opponent: string; venue: 'home' | 'away' | 'neutral'; competition: string | null; kickoff: string | null },
  teamColor: string | null,
): PushMessage {
  const d = new Date(`${f.date}T00:00:00Z`);
  const when = d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }) + (f.kickoff ? `, ${f.kickoff}` : '');
  const where = f.venue === 'home' ? 'H' : f.venue === 'away' ? 'A' : 'N';
  return {
    eventKey: `next_fixture:${f.seasonId}:${f.date}:${f.opponent}`,
    category: 'upcoming_fixtures',
    title: `📅 Next up: ${f.opponent} (${where})`,
    body: [f.competition, when].filter(Boolean).join(' · '),
    data: { seasonId: String(f.seasonId) },
    teamColor: teamColor ?? undefined,
  };
}

/** The squad screen brought new players or new shirt numbers. */
export function squadUpdateMessage(
  u: { saveId: number; added: string[]; shirtChanges: Array<{ name: string; from: number | null; to: number }> },
  teamColor: string | null,
): PushMessage | null {
  if (u.added.length === 0 && u.shirtChanges.length === 0) return null;
  const list = (xs: string[]) => (xs.length > 3 ? `${xs.slice(0, 3).join(', ')} +${xs.length - 3}` : xs.join(', '));
  const parts: string[] = [];
  if (u.added.length) parts.push(`New in the squad: ${list(u.added)}`);
  if (u.shirtChanges.length) {
    parts.push(`Shirt numbers: ${list(u.shirtChanges.map((c) => `${c.name} #${c.to}${c.from != null ? ` (was #${c.from})` : ''}`))}`);
  }
  const key = [...u.added.map((n) => `+${n}`), ...u.shirtChanges.map((c) => `${c.name}#${c.to}`)].sort().join('|');
  return {
    eventKey: `squad:${u.saveId}:${key}`,
    category: 'squad_update',
    title: u.added.length === 1 && u.shirtChanges.length === 0 ? `👕 ${u.added[0]} joins the squad` : '👕 Squad updated',
    body: parts.join(' · ') + '.',
    data: { saveId: String(u.saveId), ...(u.added.length === 1 ? { playerName: u.added[0] } : {}) },
    teamColor: teamColor ?? undefined,
  };
}

/** A player's profile screen filled in his card (birth date, nation, positions, shirt). */
export function playerProfileMessage(
  u: { saveId: number; name: string; changes: string[] },
  teamColor: string | null,
): PushMessage | null {
  if (u.changes.length === 0) return null;
  return {
    eventKey: `profile:${u.saveId}:${u.name}:${u.changes.join('|')}`,
    category: 'player_profile',
    title: `🪪 ${u.name} — details updated`,
    body: u.changes.join(' · ') + '.',
    data: { saveId: String(u.saveId), playerName: u.name },
    teamColor: teamColor ?? undefined,
  };
}

/** Players' details the save file filled in (src/savePlayers.ts): one push
 *  for the read — a single player gets the profile screen's own message. */
export function savePlayersMessage(
  u: { saveId: number; players: Array<{ name: string; changes: string[] }> },
  teamColor: string | null,
): PushMessage | null {
  const filled = u.players.filter((p) => p.changes.length > 0);
  if (filled.length === 0) return null;
  if (filled.length === 1) return playerProfileMessage({ saveId: u.saveId, ...filled[0] }, teamColor);
  const shown = filled.slice(0, 4).map((p) => p.name).join(', ');
  return {
    eventKey: `profiles:${u.saveId}:${filled.map((p) => `${p.name}=${p.changes.join('|')}`).join(';')}`.slice(0, 900),
    category: 'player_profile',
    title: `🪪 ${filled.length} players — details filled in`,
    body: `From the save: ${shown}${filled.length > 4 ? ` +${filled.length - 4}` : ''}.`,
    data: { saveId: String(u.saveId) },
    teamColor: teamColor ?? undefined,
  };
}

/** Many transfers at once (a first read of a season's Transfer History):
 *  one summary instead of a push per player. */
export function transfersSyncedMessage(
  t: { saveId: number; season: string | null; arrivals: string[]; departures: string[] },
  teamColor: string | null,
): PushMessage {
  const list = (xs: string[]) => (xs.length > 3 ? `${xs.slice(0, 3).join(', ')} +${xs.length - 3}` : xs.join(', '));
  const parts: string[] = [];
  if (t.arrivals.length) parts.push(`In (${t.arrivals.length}): ${list(t.arrivals)}`);
  if (t.departures.length) parts.push(`Out (${t.departures.length}): ${list(t.departures)}`);
  return {
    eventKey: `transfers_synced:${t.saveId}:${t.season ?? ''}:${[...t.arrivals, ...t.departures].sort().join('|')}`,
    category: 'transfer',
    title: `🔁 ${t.season ? `${t.season} t` : 'T'}ransfers synced from the game`,
    body: parts.join(' · ') + '.',
    data: { saveId: String(t.saveId) },
    teamColor: teamColor ?? undefined,
  };
}

export function needsAttentionMessage(inboxId: number, opponent: string | null, names: string[]): PushMessage {
  return {
    eventKey: `plugin_inbox:${inboxId}:needs_resolution`,
    category: 'plugin_needs_attention',
    title: '⚠️ An in-game match is waiting for you',
    body: `${opponent ? `vs ${opponent}: ` : ''}confirm ${names.length === 1 ? `"${names[0]}"` : `${names.length} player names`} to save it.`,
    data: { inboxId: String(inboxId) },
  };
}

// ── DB-backed checks ──────────────────────────────────────────────────────

export async function loadPushMatchContext(db: Db, matchId: number): Promise<PushMatchContext | null> {
  const r = (await db.get(
    `SELECT m.id, m.opponent, m.competition, m.goals_for, m.goals_against, m.venue,
            s.team_name, t.team_color
     FROM matches m
     JOIN seasons s ON s.id = m.season_id
     LEFT JOIN tenures t ON t.id = s.tenure_id
     WHERE m.id = ?`,
    matchId,
  )) as any;
  if (!r) return null;
  return {
    matchId,
    teamName: r.team_name ?? null,
    opponent: r.opponent ?? null,
    competition: r.competition ?? null,
    goalsFor: Number(r.goals_for) || 0,
    goalsAgainst: Number(r.goals_against) || 0,
    venue: r.venue ?? null,
    teamColor: r.team_color ?? null,
  };
}

/** Any ingest path: one push per player sent off. */
export async function checkRedCardsAndPush(db: Db, matchId: number): Promise<void> {
  try {
    const c = await loadPushMatchContext(db, matchId);
    if (!c) return;
    const rows = (await db.all(
      `SELECT p.id, p.name FROM match_player_stats mps JOIN players p ON p.id = mps.player_id
       WHERE mps.match_id = ? AND mps.red_cards > 0`,
      matchId,
    )) as any[];
    for (const r of rows) await sendPush(db, redCardMessage(c, { playerId: r.id, name: r.name }));
  } catch (err) {
    console.error('[pluginPushes] checkRedCardsAndPush failed:', err);
  }
}

/** Plugin matches: the match-saved confirmation, super subs (needs the
 *  `started` / sub_on_minute columns only the plugin fills) and FM's own
 *  injury / story events. */
export async function checkPluginMatchAndPush(db: Db, matchId: number, events: Array<{ kind: string; minute: number | null; fmId: number }>): Promise<void> {
  try {
    const c = await loadPushMatchContext(db, matchId);
    if (!c) return;

    const scorers = (await db.all(
      `SELECT p.name, mps.goals FROM match_player_stats mps JOIN players p ON p.id = mps.player_id
       WHERE mps.match_id = ? AND mps.goals > 0 ORDER BY mps.goals DESC, p.name`,
      matchId,
    )) as any[];
    await sendPush(db, matchRecordedMessage(c, scorers.map((s) => ({ name: s.name, goals: Number(s.goals) }))));

    const subs = (await db.all(
      `SELECT p.id, p.name, mps.sub_on_minute, mps.goals, mps.assists
       FROM match_player_stats mps JOIN players p ON p.id = mps.player_id
       WHERE mps.match_id = ? AND mps.started = 0 AND (mps.goals > 0 OR mps.assists > 0)`,
      matchId,
    )) as any[];
    for (const s of subs) {
      const msg = superSubMessage(c, { playerId: s.id, name: s.name, subOnMinute: s.sub_on_minute ?? null, goals: Number(s.goals) || 0, assists: Number(s.assists) || 0 });
      if (msg) await sendPush(db, msg);
    }

    for (const e of events) {
      const player = (await db.get('SELECT id, name FROM players WHERE fm_id = ?', e.fmId)) as any;
      if (!player) continue;
      // The app's own "first goal!" milestone already fired for this player —
      // FM's version would be the same news twice.
      if (e.kind === 'EventFirstEverGoalForClub') {
        const dup = await db.get("SELECT 1 AS ok FROM push_events WHERE event_key LIKE ?", `milestone:%:${player.name}:first_goal:%`);
        if (dup) continue;
      }
      const msg = fmEventMessage(c, { kind: e.kind, minute: e.minute, playerId: player.id, playerName: player.name });
      if (msg) await sendPush(db, msg);
    }
  } catch (err) {
    console.error('[pluginPushes] checkPluginMatchAndPush failed:', err);
  }
}
