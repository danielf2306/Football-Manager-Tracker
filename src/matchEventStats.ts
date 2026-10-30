/* ──────────────────────────────────────────────────────────────────────────
   matchEventStats — what FM's commentary says about a match, beyond the
   score: how each goal was scored and set up, and a per-player count of
   shots, tackles, interceptions … (match_player_stats.event_stats).

   The plugin records every commentary event at the final whistle (≈1,800
   a match) and sends them compactly (`match_events`, see decodeMatchEvents).
   The first player of an event is the one who acted — the shooter, the
   tackler, the fouler — and the second the one acted on (the keeper of a
   shot, the man fouled, the receiver of a pass). Event names were read
   from a real FM27 match (Maccabi Haifa 2-2 Ironi Tiberias, Toto Cup —
   src/__fixtures__/match-events/).

   These are commentary counts, not FM's own stat engine. Checked against
   FM's numbers for that match: shots 15/7 (FM 14/7), on target 4/3 (4/3),
   saves 1/2 (1/2), offsides 4/2 (4/2), headers won 15/15 (16/15), tackles
   7/13 (won 5/10) — close, so they're kept and labelled as commentary
   counts. Fouls (3/6 vs 7/8) and crosses (11/19 vs 23/25) come out at
   half FM's, so they aren't counted at all.
   ────────────────────────────────────────────────────────────────────── */

export interface MatchEvent {
  /** Quarter-second time slice — the order of events. */
  t: number;
  /** The match minute the plugin computed (stoppage time folded in: 45+2 → 47). */
  minute: number;
  /** 0 home, 1 away, null unknown. */
  side: 0 | 1 | null;
  kind: string;
  /** FM person ids — actor first. */
  players: number[];
}

const MAX_EVENTS = 6000;

/**
 * The plugin's `match_events`: `{ kinds: string[], rows: [t, minute, side, kindIndex, ...fmIds][] }`
 * — the kind names once, each event as a short row. Anything malformed is
 * dropped; never throws.
 */
export function decodeMatchEvents(raw: unknown): MatchEvent[] {
  if (!raw || typeof raw !== 'object') return [];
  const { kinds, rows } = raw as { kinds?: unknown; rows?: unknown };
  if (!Array.isArray(kinds) || !Array.isArray(rows)) return [];
  const names = kinds.map((k) => (typeof k === 'string' && /^Event\w{1,80}$/.test(k) ? k : null));
  const out: MatchEvent[] = [];
  for (const row of rows.slice(0, MAX_EVENTS)) {
    if (!Array.isArray(row) || row.length < 4) continue;
    const [t, minute, side, ki, ...ids] = row;
    const kind = Number.isInteger(ki) ? names[ki as number] : null;
    if (!kind || !Number.isFinite(t) || !Number.isFinite(minute)) continue;
    out.push({
      t: Number(t),
      minute: Number(minute),
      side: side === 0 || side === 1 ? side : null,
      kind,
      players: ids.filter((x): x is number => Number.isInteger(x) && (x as number) > 0).slice(0, 4),
    });
  }
  return out.sort((a, b) => a.t - b.t);
}

// ── shots ───────────────────────────────────────────────────────────────

/** A shot being taken: FM names the keeper as the second player. The
 *  follow-ups (EventShotOver, EventShotDistanceGoal) name the shooter alone. */
export function isShotAttempt(e: MatchEvent): boolean {
  return (e.kind === 'EventDefaultShot' || /^EventShot|^EventPenalty(?:Kick)?Taken|^EventTakesPenalty/.test(e.kind)) && e.players.length >= 2;
}

const isGoal = (e: MatchEvent) => e.kind === 'EventGoalScored';
const isKeeperSave = (kind: string) =>
  /^Event(GoalieCatchBall|GoalkeeperTippedWide|GoalkeeperTippedOver|GoalkeeperParry|GoalkeeperHeld|GoalkeeperSave|GoalkeeperSaves|GoalkeeperPunch|GoalkeeperFingertip|GreatSave|GoodSave|Save)/.test(kind);

/** What happened to a shot: the events after it, up to the next shot. */
function shotOutcome(events: MatchEvent[], i: number): 'goal' | 'saved' | 'other' {
  const shot = events[i];
  const keeper = shot.players[1];
  for (let j = i + 1; j < events.length; j++) {
    const e = events[j];
    if (e.t - shot.t > 40 || isShotAttempt(e)) break;
    if (isGoal(e) && e.side === shot.side) return 'goal';
    if (isKeeperSave(e.kind) && e.players[0] === keeper) return 'saved';
  }
  return 'other';
}

// ── goals ───────────────────────────────────────────────────────────────

export type GoalType = 'penalty' | 'free_kick' | 'header' | 'long_range' | 'volley' | 'shot';
export type AssistType = 'cross' | 'corner' | 'free_kick' | 'throw_in' | 'through_ball' | 'one_two' | 'header' | 'pass';

export interface GoalDetail {
  side: 0 | 1 | null;
  minute: number;
  scorer: number | null;
  assister: number | null;
  goalType: GoalType | null;
  assistType: AssistType | null;
}

export const GOAL_TYPE_LABEL: Record<GoalType, string> = {
  penalty: 'Penalty', free_kick: 'Free kick', header: 'Header', long_range: 'Long range', volley: 'Volley', shot: 'Open play',
};
export const ASSIST_TYPE_LABEL: Record<AssistType, string> = {
  cross: 'Cross', corner: 'Corner', free_kick: 'Free kick', throw_in: 'Throw-in', through_ball: 'Through ball',
  one_two: 'One-two', header: 'Header', pass: 'Pass',
};

function goalTypeOf(shotKind: string, longRangeNote: boolean): GoalType {
  if (/Penalty/.test(shotKind)) return 'penalty';
  if (/FreeKick/.test(shotKind)) return 'free_kick';
  if (/Header/.test(shotKind)) return 'header';
  if (/Distance/.test(shotKind) || longRangeNote) return 'long_range';
  if (/Volley/.test(shotKind)) return 'volley';
  return 'shot';
}

function assistTypeOf(passKind: string, clearThrough: boolean): AssistType {
  if (/Corner/.test(passKind)) return 'corner';
  if (/FreeKick|Freekick/.test(passKind)) return 'free_kick';
  if (/ThrowIn/.test(passKind)) return 'throw_in';
  if (/Cross/.test(passKind)) return 'cross';
  if (/IntoPath|Through|DownLine/.test(passKind) || clearThrough) return 'through_ball';
  if (/OneTwo/.test(passKind)) return 'one_two';
  if (/^EventHead/.test(passKind)) return 'header';
  return 'pass';
}

/**
 * Every goal (EventGoalScored: scorer, then assister) with how it was
 * scored — from the scorer's shot just before it (EventShotHeader →
 * header, …; FM's "A real belter" note, EventShotDistanceGoal, → long
 * range) — and how it was set up, from the assister's last ball to him.
 * A type stays null when the commentary doesn't show it.
 */
export function goalDetails(events: MatchEvent[]): GoalDetail[] {
  const out: GoalDetail[] = [];
  events.forEach((g, gi) => {
    if (!isGoal(g)) return;
    const [scorer = null, assister = null] = g.players;
    let shotIx = -1;
    for (let j = gi - 1; j >= 0 && g.t - events[j].t <= 40; j--) {
      if (isShotAttempt(events[j]) && events[j].players[0] === scorer) { shotIx = j; break; }
    }
    const notes = events.filter((e) => e.t === g.t && e.players[0] === scorer).map((e) => e.kind);
    const shot = shotIx >= 0 ? events[shotIx] : null;
    let goalType: GoalType | null = shot ? goalTypeOf(shot.kind, notes.includes('EventShotDistanceGoal')) : null;
    if (!goalType && notes.some((k) => /Penalty/.test(k))) goalType = 'penalty';

    let assistType: AssistType | null = null;
    if (assister != null) {
      const from = shotIx >= 0 ? shotIx : gi;
      for (let j = from - 1; j >= 0 && g.t - events[j].t <= 120; j--) {
        const e = events[j];
        // A one-two names the pair in either order ("a nice one-two between
        // Dasa and Ali Mohamed": [Dasa, Mohamed], the return ball unnamed).
        const pair = e.players[0] === assister && e.players[1] === scorer;
        const oneTwo = /OneTwo/.test(e.kind) && e.players[0] === scorer && e.players[1] === assister;
        if (pair || oneTwo) {
          const clearThrough = events.slice(j + 1, from).some((x) => x.kind === 'EventCleanThrough' && x.players[0] === scorer);
          assistType = assistTypeOf(e.kind, clearThrough);
          break;
        }
      }
    }
    out.push({ side: g.side, minute: g.minute, scorer, assister, goalType, assistType });
  });
  return out;
}

// ── per player ──────────────────────────────────────────────────────────

export const EVENT_STAT_KEYS = [
  'shots', 'shotsOnTarget', 'keyPasses', 'dribbles', 'offsides',
  'tackles', 'interceptions', 'blocks', 'clearances', 'headersWon', 'saves',
] as const;
export type EventStatKey = typeof EVENT_STAT_KEYS[number];
export type EventStats = Partial<Record<EventStatKey, number>>;

export const EVENT_STAT_LABEL: Record<EventStatKey, string> = {
  shots: 'Shots', shotsOnTarget: 'On target', keyPasses: 'Key passes', dribbles: 'Dribbles', offsides: 'Offsides',
  tackles: 'Tackles', interceptions: 'Interceptions', blocks: 'Blocks', clearances: 'Clearances',
  headersWon: 'Headers won', saves: 'Saves',
};

/** Event kind → the stat its first player (actor) or second (target) earns. */
const ACTOR_STATS: Array<[RegExp, EventStatKey]> = [
  [/^Event(WinsBlockTackle|PerfectSlideTackle|WinsSlideTackle|GoodTackle|WinsTackle)/, 'tackles'],
  [/^EventGoodIntercept/, 'interceptions'],
  [/^EventBlock(Shot|Cross)/, 'blocks'],
  [/^Event(ClearBall|HeadClear|ClearForThrow|ClearForCorner)/, 'clearances'],
  [/^EventWinsJumpforball/, 'headersWon'],
  [/^EventRunPastOpponent/, 'dribbles'],
  [/^EventAssistantRefRaisesFlagForOffside/, 'offsides'],
];
const TARGET_STATS: Array<[RegExp, EventStatKey]> = [
  // He jinked past a tackler who fell for it.
  [/^EventFailedTackleAfterFallingForSkillMove/, 'dribbles'],
];
/** A ball from one player to another — a key pass when a shot follows. */
const isBallTo = (kind: string) => /Pass|Cross|OneTwo|Head|Through|Corner|FreeKick|ThrowIn/.test(kind);

/** Each player's counts, by FM id. Only non-zero counts are kept. */
export function playerEventStats(events: MatchEvent[]): Map<number, EventStats> {
  const out = new Map<number, EventStats>();
  const add = (id: number | undefined, key: EventStatKey) => {
    if (id == null) return;
    const s = out.get(id) ?? {};
    s[key] = (s[key] ?? 0) + 1;
    out.set(id, s);
  };
  events.forEach((e, i) => {
    for (const [re, key] of ACTOR_STATS) if (re.test(e.kind)) add(e.players[0], key);
    for (const [re, key] of TARGET_STATS) if (re.test(e.kind)) add(e.players[1], key);
    if (!isShotAttempt(e)) return;
    const shooter = e.players[0];
    add(shooter, 'shots');
    const outcome = shotOutcome(events, i);
    if (outcome !== 'other') add(shooter, 'shotsOnTarget');
    if (outcome === 'saved') add(e.players[1], 'saves');
    // The last ball to the shooter from a teammate, shortly before.
    for (let j = i - 1; j >= 0 && e.t - events[j].t <= 60; j--) {
      const p = events[j];
      if (p.side !== e.side) break;
      if (p.players[1] === shooter && p.players[0] !== shooter && isBallTo(p.kind)) { add(p.players[0], 'keyPasses'); break; }
    }
  });
  return out;
}

/** Each side's totals — for checking against FM's own team stats. */
export function sideTotals(events: MatchEvent[], stats: Map<number, EventStats>): [EventStats, EventStats] {
  const sideOf = new Map<number, 0 | 1>();
  for (const e of events) if (e.side != null && e.players[0] != null && !sideOf.has(e.players[0])) sideOf.set(e.players[0], e.side);
  const totals: [EventStats, EventStats] = [{}, {}];
  for (const [id, s] of stats) {
    const side = sideOf.get(id);
    if (side == null) continue;
    for (const [k, v] of Object.entries(s) as Array<[EventStatKey, number]>) totals[side][k] = (totals[side][k] ?? 0) + v;
  }
  return totals;
}

/** "Shots 2 (1 on target) · Key passes 1 · Tackles 3" — the match sheet's line. */
export function formatEventStats(s: EventStats): string {
  const parts: string[] = [];
  if (s.shots) parts.push(`${EVENT_STAT_LABEL.shots} ${s.shots}${s.shotsOnTarget ? ` (${s.shotsOnTarget} on target)` : ''}`);
  for (const k of EVENT_STAT_KEYS) {
    if (k === 'shots' || k === 'shotsOnTarget' || !s[k]) continue;
    parts.push(`${EVENT_STAT_LABEL[k]} ${s[k]}`);
  }
  return parts.join(' · ');
}

/** A stored event_stats value back into counts (unknown keys dropped). */
export function sanitizeEventStats(raw: unknown): EventStats | null {
  let v = raw;
  if (typeof v === 'string') { try { v = JSON.parse(v); } catch { return null; } }
  if (!v || typeof v !== 'object') return null;
  const out: EventStats = {};
  for (const k of EVENT_STAT_KEYS) {
    const n = Number((v as Record<string, unknown>)[k]);
    if (Number.isInteger(n) && n > 0 && n < 1000) out[k] = n;
  }
  return Object.keys(out).length ? out : null;
}
