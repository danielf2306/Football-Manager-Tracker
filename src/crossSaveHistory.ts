/* ──────────────────────────────────────────────────────────────────────────
   crossSaveHistory — one club against one opponent across EVERY save the
   user managed that club in (Maccabi Haifa vs Hapoel Haifa in the FM26
   save, the FM27 save, a rebuild …): the overall record, a line per save,
   the biggest win / heaviest defeat, our scorers and theirs, and the last
   meetings. The in-game Match Data panel's "All saves" view and the app's
   pre-match report read it. Pure — the server reads the rows.

   Saves overlap in in-game dates (two saves both play 2026/27), so
   "latest" means when the match was saved in the app (created_at).
   ────────────────────────────────────────────────────────────────────── */

import { scorersAgainst, type OppositionGoalRow, type ScorerTally } from './oppositionScorers.ts';

export interface SaveInfo { id: number; name: string; gameVersion: string }

export interface CrossSaveMeeting {
  id: number;
  saveId: number;
  season_name: string | null;
  competition: string | null;
  venue: string | null;
  match_date: string | null;
  goals_for: number;
  goals_against: number;
  /** When the app saved it — orders meetings across saves. */
  created_at: string | null;
}

export interface CrossSavePlayerRow { match_id: number; name: string; goals: number | null; assists: number | null }

export interface Rec { played: number; wins: number; draws: number; losses: number; goalsFor: number; goalsAgainst: number }

export interface CrossSaveHistory {
  record: Rec;
  /** Saves with at least one meeting, most meetings first. */
  bySave: Array<SaveInfo & Rec>;
  /** "FM26" / "FM27" totals when the meetings span more than one FM. */
  byVersion: Array<{ gameVersion: string } & Rec>;
  biggestWin: (CrossSaveMeeting & { saveName: string }) | null;
  heaviestDefeat: (CrossSaveMeeting & { saveName: string }) | null;
  ourScorers: Array<{ name: string; goals: number; assists: number; saves: number }>;
  theirScorers: ScorerTally[];
  lastMeetings: Array<CrossSaveMeeting & { saveName: string; gameVersion: string; result: 'W' | 'D' | 'L' }>;
}

const resultOf = (m: { goals_for: number; goals_against: number }): 'W' | 'D' | 'L' =>
  m.goals_for > m.goals_against ? 'W' : m.goals_for < m.goals_against ? 'L' : 'D';

function tally(ms: CrossSaveMeeting[]): Rec {
  const r: Rec = { played: 0, wins: 0, draws: 0, losses: 0, goalsFor: 0, goalsAgainst: 0 };
  for (const m of ms) {
    r.played++;
    const x = resultOf(m);
    if (x === 'W') r.wins++; else if (x === 'D') r.draws++; else r.losses++;
    r.goalsFor += m.goals_for;
    r.goalsAgainst += m.goals_against;
  }
  return r;
}

/** Newest first by when the app saved it; then in-game date, then id. */
const newestFirst = (a: CrossSaveMeeting, b: CrossSaveMeeting) =>
  (b.created_at ?? '').localeCompare(a.created_at ?? '') || (b.match_date ?? '').localeCompare(a.match_date ?? '') || b.id - a.id;

export function buildCrossSaveHistory(input: {
  saves: SaveInfo[];
  meetings: CrossSaveMeeting[];
  players: CrossSavePlayerRow[];
  /** Their goals in these meetings (any save), keyed like scorersAgainst. */
  theirGoals: OppositionGoalRow[];
  opponentKey: string;
  lastCount?: number;
}): CrossSaveHistory {
  const saveOf = new Map(input.saves.map((s) => [s.id, s]));
  const meetings = input.meetings
    .map((m) => ({ ...m, goals_for: Number(m.goals_for) || 0, goals_against: Number(m.goals_against) || 0 }))
    .filter((m) => saveOf.has(m.saveId));
  const named = (m: CrossSaveMeeting) => ({ ...m, saveName: saveOf.get(m.saveId)!.name });

  const bySave = [...new Set(meetings.map((m) => m.saveId))]
    .map((id) => ({ ...saveOf.get(id)!, ...tally(meetings.filter((m) => m.saveId === id)) }))
    .sort((a, b) => b.played - a.played || a.id - b.id);

  const versions = [...new Set(bySave.map((s) => s.gameVersion))].sort();
  const byVersion = versions.length > 1
    ? versions.map((v) => ({ gameVersion: v, ...tally(meetings.filter((m) => saveOf.get(m.saveId)!.gameVersion === v)) }))
    : [];

  const margin = (m: CrossSaveMeeting) => m.goals_for - m.goals_against;
  const wins = meetings.filter((m) => margin(m) > 0).sort((a, b) => margin(b) - margin(a) || b.goals_for - a.goals_for || newestFirst(a, b));
  const losses = meetings.filter((m) => margin(m) < 0).sort((a, b) => margin(a) - margin(b) || b.goals_against - a.goals_against || newestFirst(a, b));

  const saveOfMatch = new Map(meetings.map((m) => [m.id, m.saveId]));
  const ours = new Map<string, { name: string; goals: number; assists: number; saves: Set<number> }>();
  for (const p of input.players) {
    const sid = saveOfMatch.get(Number(p.match_id));
    if (sid == null) continue;
    const e = ours.get(p.name) ?? { name: p.name, goals: 0, assists: 0, saves: new Set<number>() };
    e.goals += Number(p.goals) || 0;
    e.assists += Number(p.assists) || 0;
    e.saves.add(sid);
    ours.set(p.name, e);
  }
  const ourScorers = [...ours.values()]
    .filter((e) => e.goals + e.assists > 0)
    .map((e) => ({ name: e.name, goals: e.goals, assists: e.assists, saves: e.saves.size }))
    .sort((a, b) => b.goals - a.goals || b.assists - a.assists || a.name.localeCompare(b.name))
    .slice(0, 6);

  return {
    record: tally(meetings),
    bySave,
    byVersion,
    biggestWin: wins[0] ? named(wins[0]) : null,
    heaviestDefeat: losses[0] ? named(losses[0]) : null,
    ourScorers,
    theirScorers: scorersAgainst(input.theirGoals, input.opponentKey).slice(0, 5),
    lastMeetings: [...meetings].sort(newestFirst).slice(0, input.lastCount ?? 6).map((m) => ({
      ...named(m), gameVersion: saveOf.get(m.saveId)!.gameVersion, result: resultOf(m),
    })),
  };
}
