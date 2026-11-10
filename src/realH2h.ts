/* ──────────────────────────────────────────────────────────────────────────
   realH2h — the REAL-WORLD head-to-head of the club you manage against an
   opponent (Maccabi Haifa vs Hapoel Tel Aviv, all time, from the web), kept
   in real_h2h and shown next to the FM record: the in-game Match Data panel
   and the app's pre-match report add "Real world + FM" the way the Hall of
   Fame adds FM numbers onto a legend's real career.

   The figures come from src/realH2hSeed.ts (web research, each with its
   source and date) and from the user's own edits, which the seed never
   overwrites. planRealH2hSeed() is the boot-time check: it reads what's
   stored once and returns only the rows to insert / refresh.
   ────────────────────────────────────────────────────────────────────── */

export interface RealH2h {
  team_name: string;
  opponent: string;
  played: number | null;
  wins: number | null;
  draws: number | null;
  losses: number | null;
  goals_for: number | null;
  goals_against: number | null;
  /** "all competitions", "league only" … */
  scope: string | null;
  /** When the figure was published / valid ("2025-03"). */
  as_of: string | null;
  source_url: string | null;
  source_note: string | null;
}

export interface RealH2hRow extends RealH2h { is_user_edited: number | string | null }

/**
 * The key real_h2h pairs are matched on: the server's clubKey with a club
 * prefix ("FC", "SC") dropped — the web says "FC Ashdod", FM "S.C. Ashdod" —
 * "Petach" read as "Petah", and a few known name variants folded.
 */
export function h2hKey(clubKey: (club: string) => string, name: string): string {
  const k = clubKey(name)
    .replace(/\b(f ?c|s ?c)\b/g, ' ')
    .replace(/\bpetach\b/g, 'petah') // FM: "Maccabi Petach-Tikva"
    .replace(/\s+/g, ' ').trim();
  return H2H_SAME_CLUB[k] ?? k;
}

/** Names the web and FM give one club that clubKey keeps apart. */
const H2H_SAME_CLUB: Record<string, string> = {
  'bnei yehuda tel aviv': 'bnei yehuda',
  'hapoel ironi rishon lezion': 'hapoel rishon lezion',
  'ironi rishon lezion': 'hapoel rishon lezion',
};

export const REAL_H2H_FIELDS = [
  'played', 'wins', 'draws', 'losses', 'goals_for', 'goals_against', 'scope', 'as_of', 'source_url', 'source_note',
] as const;

const num = (v: unknown) => (v == null || v === '' ? null : Number(v));
const same = (a: unknown, b: unknown) => {
  const x = typeof a === 'number' || typeof b === 'number' ? num(a) : (a ?? null);
  const y = typeof a === 'number' || typeof b === 'number' ? num(b) : (b ?? null);
  return x === y;
};

/**
 * Which seed rows boot has to write: `inserts` — no row for that club pair
 * yet; `updates` — a seeded row whose figures changed in the seed. A row
 * the user edited is never touched. Pairs are matched by `key` (the
 * server's clubKey), so "Hapoel Beer Sheva" and "Hapoel Be'er-Sheva" are one.
 */
export function planRealH2hSeed(
  rows: RealH2hRow[],
  seed: RealH2h[],
  key: (club: string) => string,
): { inserts: RealH2h[]; updates: RealH2h[] } {
  const pair = (r: { team_name: string; opponent: string }) => `${h2hKey(key, r.team_name)}|${h2hKey(key, r.opponent)}`;
  const stored = new Map(rows.map((r) => [pair(r), r]));
  const inserts: RealH2h[] = [];
  const updates: RealH2h[] = [];
  for (const s of seed) {
    const r = stored.get(pair(s));
    if (!r) { inserts.push(s); continue; }
    if (Number(r.is_user_edited ?? 0) !== 0) continue;
    if (REAL_H2H_FIELDS.some((f) => !same(r[f], s[f]))) updates.push(s);
  }
  return { inserts, updates };
}

export interface Rec { played: number; wins: number; draws: number; losses: number; goalsFor: number; goalsAgainst: number }

/**
 * The real record with the FM meetings added on top. Goals only add up when
 * the real source gave them; otherwise the total carries none (null).
 */
export function combineRealAndFm(real: RealH2h, fm: Rec): {
  played: number; wins: number; draws: number; losses: number; goalsFor: number | null; goalsAgainst: number | null;
} | null {
  if (real.wins == null || real.draws == null || real.losses == null) return null;
  const goals = real.goals_for != null && real.goals_against != null;
  return {
    played: real.wins + real.draws + real.losses + fm.played,
    wins: real.wins + fm.wins,
    draws: real.draws + fm.draws,
    losses: real.losses + fm.losses,
    goalsFor: goals ? real.goals_for! + fm.goalsFor : null,
    goalsAgainst: goals ? real.goals_against! + fm.goalsAgainst : null,
  };
}

/** Checks one edit from the app; returns the clean row or why it's refused. */
export function validateRealH2h(input: Record<string, unknown>): { ok: true; row: RealH2h } | { ok: false; error: string } {
  const team = typeof input.team_name === 'string' ? input.team_name.trim() : '';
  const opponent = typeof input.opponent === 'string' ? input.opponent.trim() : '';
  if (!team || !opponent) return { ok: false, error: 'team_name and opponent are required' };
  const ints: Record<string, number | null> = {};
  for (const f of ['played', 'wins', 'draws', 'losses', 'goals_for', 'goals_against'] as const) {
    const v = input[f];
    if (v == null || v === '') { ints[f] = null; continue; }
    const n = Number(v);
    if (!Number.isInteger(n) || n < 0 || n > 100000) return { ok: false, error: `${f} must be a whole number` };
    ints[f] = n;
  }
  if (ints.wins == null || ints.draws == null || ints.losses == null) return { ok: false, error: 'wins, draws and losses are required' };
  const total = ints.wins + ints.draws + ints.losses;
  if (ints.played != null && ints.played !== total) return { ok: false, error: `played (${ints.played}) ≠ wins + draws + losses (${total})` };
  const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
  const url = text(input.source_url, 500);
  if (url && !/^https?:\/\//i.test(url)) return { ok: false, error: 'source_url must start with http(s)://' };
  return {
    ok: true,
    row: {
      team_name: team.slice(0, 120), opponent: opponent.slice(0, 120),
      played: total, wins: ints.wins, draws: ints.draws, losses: ints.losses,
      goals_for: ints.goals_for, goals_against: ints.goals_against,
      scope: text(input.scope, 80), as_of: text(input.as_of, 20), source_url: url, source_note: text(input.source_note, 300),
    },
  };
}
