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
  /** How sure the research was; null = the user's own figure. */
  confidence: 'high' | 'medium' | 'low' | null;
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
  // FM / the app say the short or full name, the web the other.
  'bnei reineh': 'maccabi bnei reineh',
  'maccabi bnei raina': 'maccabi bnei reineh',
  'hapoel ramat gan givatayim': 'hapoel ramat gan',
  // Renamed clubs: the whole history counts as one.
  'hapoel nazareth illit': 'hapoel nof hagalil',
  'hapoel ironi nazareth illit': 'hapoel nof hagalil',
  'hapoel eilat': 'eilat',
  'ms dimona': 'dimona',
  'hapoel dimona': 'dimona',
  'hakoah ramat gan': 'hakoah amidar ramat gan',
  'hapoel ramat hasharon': 'hapoel nir ramat hasharon',
  'hapoel tirat hacarmel': 'hapoel tirat carmel',
  'maccabi ironi tirat hacarmel': 'hapoel tirat carmel',
  'hapoel umm al fahm': 'hapoel umm el fahm',
  'maccabi umm al fahm': 'hapoel umm el fahm',
  'shimshon tel aviv': 'shimshon',
  'hapoel kaukab abu al hija': 'hapoel kaukab',
};

export const REAL_H2H_FIELDS = [
  'played', 'wins', 'draws', 'losses', 'goals_for', 'goals_against', 'scope', 'as_of', 'source_url', 'source_note', 'confidence',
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
      confidence: null,
    },
  };
}

/* ── The card ──────────────────────────────────────────────────────── */

/** Three percentages that add up to exactly 100 (largest remainder). */
export function pct3(a: number, b: number, c: number): [number, number, number] {
  const total = a + b + c;
  if (total <= 0) return [0, 0, 0];
  const raw = [a, b, c].map((x) => (x / total) * 100);
  const out = raw.map(Math.floor);
  let left = 100 - out.reduce((s, x) => s + x, 0);
  const order = raw.map((x, i) => ({ i, r: x - Math.floor(x) })).sort((p, q) => q.r - p.r || p.i - q.i);
  for (const { i } of order) { if (left <= 0) break; out[i]++; left--; }
  return out as [number, number, number];
}

const SOURCE_NAMES: Array<[RegExp, string]> = [
  [/(^|\.)walla\.co\.il$/, 'Walla'],
  [/(^|\.)wikipedia\.org$/, 'Wikipedia'],
  [/(^|\.)mhaifafc\.com$/, 'Maccabi Haifa'],
  [/(^|\.)maccabi-tlv\.co\.il$/, 'Maccabi Tel Aviv'],
  [/(^|\.)htafc\.co\.il$/, 'Hapoel Tel Aviv'],
  [/(^|\.)one\.co\.il$/, 'ONE'],
  [/(^|\.)sport5\.co\.il$/, 'Sport5'],
  [/(^|\.)maariv\.co\.il$/, 'Maariv'],
  [/(^|\.)haaretz\.co\.il$/, 'Haaretz'],
  [/(^|\.)ynet\.co\.il$/, 'Ynet'],
  [/(^|\.)footystats\.org$/, 'FootyStats'],
  [/(^|\.)aiscore\.com$/, 'AiScore'],
  [/(^|\.)sportradar\.com$/, 'Sportradar'],
  [/(^|\.)bankerim\.co\.il$/, 'Bankerim'],
];

/** "https://sports.walla.co.il/item/1" → "Walla"; an unknown site → its domain. */
export function sourceName(url: string | null): string | null {
  if (!url) return null;
  let host: string;
  try { host = new URL(url).hostname.toLowerCase(); } catch { return null; }
  for (const [re, name] of SOURCE_NAMES) if (re.test(host)) return name;
  return host.replace(/^www\./, '');
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "2026-11-06" → "6 Nov 2026", "2026-05" → "May 2026", "2022" → "2022". */
export function asOfLabel(asOf: string | null): string | null {
  if (!asOf) return null;
  const m = asOf.match(/^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/);
  if (!m) return asOf;
  const month = m[2] ? MONTHS[Number(m[2]) - 1] : null;
  if (!month) return m[1];
  return m[3] ? `${Number(m[3])} ${month} ${m[1]}` : `${month} ${m[1]}`;
}

export interface RealWorldCard {
  played: number;
  wins: number;
  draws: number;
  losses: number;
  /** Percent of the real record, adding up to 100. */
  pct: { w: number; d: number; l: number };
  /** "220–187", or null when the source gave no goals. */
  goals: string | null;
  /** "League only", "All competitions" … (capitalised scope). */
  scope: string | null;
  /** "6 Nov 2026" / "May 2026" / "2022". */
  asOf: string | null;
  source: string | null;
  sourceUrl: string | null;
  /** 'user' = figures the user typed in. */
  confidence: 'high' | 'medium' | 'low' | 'user' | null;
  note: string | null;
  /** This club's FM meetings with them across every save, when there are any. */
  fm: { played: number; wins: number; draws: number; losses: number } | null;
  /** Real + FM. */
  combined: { played: number; wins: number; draws: number; losses: number; goals: string | null } | null;
  /** "+1 W" / "+2 W · +1 D" — what the FM saves added. */
  delta: string | null;
  realWinPct: number;
  fmWinPct: number | null;
}

/**
 * Everything the "All-time · real world" card draws — in the app
 * (RealWorldPanel) and inside FM (the Match Data panel, MatchPreview.cs) —
 * so both show the same numbers. Null without W/D/L.
 */
export function realWorldCard(real: (RealH2h & { is_user_edited?: number | string | null }) | null | undefined, fm: Rec | null | undefined): RealWorldCard | null {
  if (!real || real.wins == null || real.draws == null || real.losses == null) return null;
  const played = real.wins + real.draws + real.losses;
  const [w, d, l] = pct3(real.wins, real.draws, real.losses);
  const dash = (f: number | null, a: number | null) => (f != null && a != null ? `${f}–${a}` : null);
  const hasFm = !!fm && fm.played > 0;
  const both = hasFm ? combineRealAndFm(real, fm!) : null;
  const delta = hasFm
    ? [fm!.wins ? `+${fm!.wins} W` : null, fm!.draws ? `+${fm!.draws} D` : null, fm!.losses ? `+${fm!.losses} L` : null].filter(Boolean).join(' · ') || null
    : null;
  const scope = real.scope ? real.scope.charAt(0).toUpperCase() + real.scope.slice(1) : null;
  const edited = Number(real.is_user_edited ?? 0) !== 0;
  return {
    played,
    wins: real.wins,
    draws: real.draws,
    losses: real.losses,
    pct: { w, d, l },
    goals: dash(real.goals_for, real.goals_against),
    scope,
    asOf: asOfLabel(real.as_of),
    source: sourceName(real.source_url),
    sourceUrl: real.source_url,
    confidence: edited ? 'user' : real.confidence ?? null,
    note: real.source_note,
    fm: hasFm ? { played: fm!.played, wins: fm!.wins, draws: fm!.draws, losses: fm!.losses } : null,
    combined: both ? { played: both.played, wins: both.wins, draws: both.draws, losses: both.losses, goals: dash(both.goalsFor, both.goalsAgainst) } : null,
    delta,
    realWinPct: w,
    fmWinPct: hasFm ? Math.round((fm!.wins / fm!.played) * 100) : null,
  };
}
