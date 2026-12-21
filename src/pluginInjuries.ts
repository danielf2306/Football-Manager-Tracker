/* ──────────────────────────────────────────────────────────────────────────
   pluginInjuries — the Medical Centre in the app (FM Match Data 0.27.0 hands
   its injured rows to FMTrackerBridge, which sends them to /api/plugin/screens).

   The C# twin is Core/Screens/ProfileParser.ParseInjuries + Core/Injuries:
   any list row carrying an InjuryDescription (the Medical Centre's "Nearing
   return" table — fixture plugin/FMMatchData.Tests/fixtures/fm27-medical-
   centre) is one player out. An injury is never closed because a list left
   the player out (the overview lists a few): it is over once he plays a
   match after it began, or a week past FM's expected return.
   ────────────────────────────────────────────────────────────────────── */

import { decodeGameDate, decodeLinkText, type BindingLine } from './pluginScreens';

export interface ScreenInjury {
  fmId: number;
  name: string;
  fullName: string | null;
  description: string;
  /** "5 months" — how long he has been out. */
  duration: string | null;
  /** FM's estimate, "6 - 8 months". */
  expected: string | null;
  returnDays: number | null;
  severity: number | null;
  /** FM marks the time missed "(Current Injury)" — a past injury's row doesn't. */
  marked?: boolean;
}

const ROW = /^(.*?\/Items\/[0-9A-F]+)\/(.*)$/;
const nonEmpty = (s: string | undefined | null) => (s == null || !s.trim() ? null : s.trim());
const int = (s: string | undefined | null) => { const n = Number(s); return s != null && s !== '' && Number.isFinite(n) ? Math.trunc(n) : null; };

/** Every list row that carries an injury: who, what, how long, FM's expected return. */
export function parseScreenInjuries(lines: BindingLine[]): ScreenInjury[] {
  const rows = new Map<string, BindingLine[]>();
  for (const l of lines) {
    const m = l.path.match(ROW);
    if (!m) continue;
    if (!rows.has(m[1])) rows.set(m[1], []);
    rows.get(m[1])!.push({ path: m[2], value: l.value });
  }
  const out: ScreenInjury[] = [];
  for (const r of rows.values()) {
    const v = (pick: (p: string) => boolean) => r.find((x) => pick(x.path))?.value;
    const description = v((p) => p.endsWith('/InjuryDescription') && !p.includes('_remap')) ?? v((p) => p.endsWith('/InjuryDescription'));
    if (!description || !description.trim()) continue;
    const id = Number(v((p) => p.endsWith('Person/UniqueId')));
    const nameRaw = v((p) => p.endsWith('binding/Name')) ?? v((p) => p.endsWith('primarytext'));
    const link = nameRaw != null ? decodeLinkText(nameRaw) : null;
    if (!(id > 0) || !link || !link.display) continue;
    const duration = v((p) => p.endsWith('/injurytimemissed')) ?? v((p) => p.endsWith('CurrentInjury/InjuryDuration'));
    out.push({
      fmId: id,
      name: link.display,
      fullName: link.full,
      description: description.trim(),
      duration: duration != null ? duration.replace(/\s*\(Current Injury\)\s*$/, '').trim() : null,
      expected: nonEmpty(v((p) => p.endsWith('/InjuryDurationShort'))),
      returnDays: int(v((p) => p.endsWith('/InjuryReturnDays'))),
      severity: int(v((p) => p.endsWith('/InjurySeverity') && !p.includes('_remap'))),
      marked: duration != null && /\(Current Injury\)/i.test(duration),
    });
  }
  return out;
}

/**
 * The rows that say a player is out NOW. FM lists past injuries too (a player's
 * or the squad's injury history): those rows carry a description like any
 * other, but no estimate. A row counts when FM gives its expected return, or
 * marks it "(Current Injury)"; one with neither only when it names no time
 * missed and the read holds one injury per player — a player has one at a time,
 * so a read giving somebody two is a history, and a time missed without the
 * mark is an injury that is over.
 */
export function currentInjuries(screen: ScreenInjury[]): ScreenInjury[] {
  const perPlayer = new Map<number, Set<string>>();
  for (const s of screen) {
    if (!perPlayer.has(s.fmId)) perPlayer.set(s.fmId, new Set());
    perPlayer.get(s.fmId)!.add(s.description.toLowerCase());
  }
  const history = [...perPlayer.values()].some((d) => d.size > 1);
  return screen.filter((s) => s.returnDays != null || s.expected != null || s.marked === true || (!history && s.duration == null));
}

/** The game date the lines carry (game/CurrentGameDate — FM27 CurrentGameDay), or null. */
export function screenGameDate(lines: BindingLine[]): string | null {
  for (const l of lines) if (/(^|\/)game\/CurrentGameDa(te|y)$/.test(l.path)) { const d = decodeGameDate(l.value); if (d) return d; }
  return null;
}

const addDays = (ymd: string, days: number) => {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

export interface StoredInjury {
  id: number;
  fmId: number;
  description: string;
  since: string | null;
  expected: string | null;
  expectedReturn: string | null;
  duration: string | null;
  severity: number | null;
  lastSeen?: string | null;
}

export interface InjuryPlan {
  adds: Array<ScreenInjury & { since: string | null; expectedReturn: string | null }>;
  updates: Array<{ id: number; expected: string | null; expectedReturn: string | null; duration: string | null; severity: number | null }>;
}

/** What a read changes: a new injury per player + description not open yet; the open one's estimate otherwise. */
export function planInjuries(open: StoredInjury[], screen: ScreenInjury[], today: string | null): InjuryPlan {
  const plan: InjuryPlan = { adds: [], updates: [] };
  const seen = new Set<string>();
  for (const s of screen) {
    const key = `${s.fmId}|${s.description.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const back = s.returnDays != null && today ? addDays(today, s.returnDays) : null;
    const o = open.find((i) => i.fmId === s.fmId && i.description.toLowerCase() === s.description.toLowerCase());
    if (!o) { plan.adds.push({ ...s, since: today, expectedReturn: back }); continue; }
    const next = { expected: s.expected ?? o.expected, expectedReturn: back ?? o.expectedReturn, duration: s.duration ?? o.duration, severity: s.severity ?? o.severity };
    if (next.expected !== o.expected || next.expectedReturn !== o.expectedReturn || next.duration !== o.duration || next.severity !== o.severity) plan.updates.push({ id: o.id, ...next });
  }
  return plan;
}

const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

/** Days an injury with no estimate stays open after it was last seen on a list. */
export const INJURY_STALE_DAYS = 14;

/**
 * When each open injury ended, or nothing: the first match he played after it
 * began; else FM's expected return once it is well past (as many days as the
 * estimate was long when last seen, 2 at least, a week at most); else, with no
 * estimate, the day it was last seen once two weeks have gone by without it.
 * `played` = the dates of the save's matches each FM id played in.
 */
export function injuryRecovered(i: StoredInjury, played: string[], today: string | null): string | null {
  const after = played.filter((d) => d > (i.since ?? '9999')).sort()[0];
  if (after) return after;
  if (!today) return null;
  if (i.expectedReturn) {
    const from = i.lastSeen ?? i.since;
    const grace = Math.min(7, Math.max(2, from ? daysBetween(from, i.expectedReturn) : 7));
    return today > addDays(i.expectedReturn, grace) ? i.expectedReturn : null;
  }
  const seen = i.lastSeen ?? i.since;
  return seen && today > addDays(seen, INJURY_STALE_DAYS) ? seen : null;
}

/**
 * A player has one injury at a time: of one player's open injuries only the
 * newest stays, the others ended the day it began. Injury id → that day.
 */
export function supersededInjuries(open: StoredInjury[]): Map<number, string | null> {
  const out = new Map<number, string | null>();
  const newest = new Map<number, StoredInjury>();
  const later = (a: StoredInjury, b: StoredInjury) => (a.since ?? '') > (b.since ?? '') || ((a.since ?? '') === (b.since ?? '') && a.id > b.id);
  for (const i of open) { const n = newest.get(i.fmId); if (!n || later(i, n)) newest.set(i.fmId, i); }
  for (const i of open) { const n = newest.get(i.fmId)!; if (n.id !== i.id) out.set(i.id, n.since ?? i.since); }
  return out;
}

/** The push for newly injured players: one each for ≤3, else one summary. */
export function injuryMessages(saveId: number, added: Array<{ name: string; description: string; expected: string | null; playerName?: string | null }>, teamColor: string | null) {
  const msg = (eventKey: string, title: string, body: string, data: Record<string, string>) =>
    ({ eventKey, category: 'injury' as const, title, body, data, teamColor: teamColor ?? undefined });
  if (added.length <= 3) {
    return added.map((a) => msg(`injury:${saveId}:${a.name}:${a.description}`, `🩹 Injured: ${a.name}`,
      `${a.description}${a.expected ? ` · out ${a.expected}` : ''}.`, { saveId: String(saveId), ...(a.playerName ? { playerName: a.playerName } : {}) }));
  }
  const names = added.map((a) => a.name);
  return [msg(`injuries:${saveId}:${names.slice().sort().join('|')}`, `🩹 ${added.length} players out injured`,
    `${names.slice(0, 3).join(', ')} +${names.length - 3}.`, { saveId: String(saveId) })];
}
