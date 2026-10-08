/* ──────────────────────────────────────────────────────────────────────────
   bestXI — the Best XI engine. Pure, side-effect-free functions (unit-tested in
   bestXI.test.ts) that turn a formation + a squad into a seated eleven.

   A formation is a list of slots `{ role, x, y, line }` where x/y are pitch
   percentages (attack at top, small y = forward). Four presets exist plus
   free-text custom formations parsed from strings like "3-4-1-2".

   The auto-pick runs two quality tiers (regulars by appearances, then fringe)
   and, within each tier in descending rating, three fit passes — primary role →
   secondary role (may cross lines) → same-line cover — then fills any gap with
   the best remaining player. This keeps proven regulars in the XI: a regular in
   his secondary role beats a low-apps youth in his primary role.
   ────────────────────────────────────────────────────────────────────── */

import { type Line, POS_GROUP, lineOf } from './squadPositions';

/** Minimal player shape the engine needs (mapped from SquadPlayer upstream). */
export interface XIPlayer {
  /** players.id — only carried so the UI can show a headshot. The engine
   *  never reads it and keys on `name`, so it stays optional. */
  id?: number | null;
  name: string;
  /** Primary position (FM role abbreviation), or null if unknown. */
  pos: string | null;
  /** Secondary positions (already parsed, upper-cased). */
  pos2: string[];
  apps: number;
  /** Average rating; unknown ratings should be passed as 0. */
  rating: number;
  shirt: number | null;
  goals: number;
  assists: number;
  youth: boolean;
  /** Primary international nationality — drives the small flag rendered
   *  next to the player's name in the pitch token. Optional so a
   *  save without any nations set still renders the tokens fine. */
  nation?: string | null;
}

export interface Slot {
  idx: number;
  role: string;
  x: number;
  y: number;
  line: Line;
  player: XIPlayer | null;
}

/** Regular threshold — players with at least this many apps are processed first. */
export const APP_GATE = 10;

export const FORM_KEYS = ['4-3-3', '4-2-3-1', '4-4-2', '3-5-2'] as const;

type RawSlot = { role: string; x: number; y: number };

/* Hand-tuned preset coordinates (attack at top). */
const FORMS: Record<string, RawSlot[]> = {
  '4-3-3': [
    { role: 'GK', x: 50, y: 88 },
    { role: 'LB', x: 15, y: 68 }, { role: 'CB', x: 38, y: 72 }, { role: 'CB', x: 62, y: 72 }, { role: 'RB', x: 85, y: 68 },
    { role: 'CDM', x: 24, y: 49 }, { role: 'CM', x: 50, y: 49 }, { role: 'CAM', x: 76, y: 49 },
    { role: 'LW', x: 19, y: 22 }, { role: 'ST', x: 50, y: 16 }, { role: 'RW', x: 81, y: 22 },
  ],
  '4-2-3-1': [
    { role: 'GK', x: 50, y: 89 },
    { role: 'LB', x: 15, y: 70 }, { role: 'CB', x: 38, y: 73 }, { role: 'CB', x: 62, y: 73 }, { role: 'RB', x: 85, y: 70 },
    { role: 'CDM', x: 36, y: 54 }, { role: 'CDM', x: 64, y: 54 },
    { role: 'LM', x: 19, y: 34 }, { role: 'CAM', x: 50, y: 31 }, { role: 'RM', x: 81, y: 34 },
    { role: 'ST', x: 50, y: 15 },
  ],
  '4-4-2': [
    { role: 'GK', x: 50, y: 89 },
    { role: 'LB', x: 15, y: 70 }, { role: 'CB', x: 38, y: 72 }, { role: 'CB', x: 62, y: 72 }, { role: 'RB', x: 85, y: 70 },
    { role: 'LM', x: 15, y: 47 }, { role: 'CM', x: 38, y: 50 }, { role: 'CM', x: 62, y: 50 }, { role: 'RM', x: 85, y: 47 },
    { role: 'ST', x: 36, y: 17 }, { role: 'ST', x: 64, y: 17 },
  ],
  '3-5-2': [
    { role: 'GK', x: 50, y: 89 },
    { role: 'CB', x: 28, y: 72 }, { role: 'CB', x: 50, y: 74 }, { role: 'CB', x: 72, y: 72 },
    { role: 'LM', x: 11, y: 50 }, { role: 'CDM', x: 35, y: 55 }, { role: 'CAM', x: 50, y: 44 }, { role: 'CDM', x: 65, y: 55 }, { role: 'RM', x: 89, y: 50 },
    { role: 'ST', x: 36, y: 18 }, { role: 'ST', x: 64, y: 18 },
  ],
};

/* ── custom formations ──────────────────────────────────────────────
   Parse a string like "3-4-1-2" into outfield bands, then lay them out on the
   pitch. GK is always 1 and is NOT part of the typed numbers. The first band is
   the defence (blue), the last band the attack (pink), every band in between is
   midfield (green). */
export const parseBands = (str: string): number[] =>
  String(str)
    .split(/[^0-9]+/)
    .filter(Boolean)
    .map(Number)
    .filter((n) => n > 0);

const bandRoles = (line: Line, n: number, midIndex: number, midCount: number): string[] => {
  if (line === 'DEF') {
    if (n <= 2) return Array(n).fill('CB');
    if (n === 3) return ['CB', 'CB', 'CB'];
    return ['LB', ...Array(n - 2).fill('CB'), 'RB'];
  }
  if (line === 'ATT') {
    if (n === 1) return ['ST'];
    if (n === 2) return ['ST', 'ST'];
    if (n === 3) return ['LW', 'ST', 'RW'];
    return ['LW', ...Array(n - 2).fill('ST'), 'RW'];
  }
  // MID — central role depends on how deep this midfield band sits.
  const central = midCount <= 1 ? 'CM' : midIndex === 0 ? 'CDM' : midIndex === midCount - 1 ? 'CAM' : 'CM';
  if (n === 1) return [central];
  if (n === 2) return [central, central];
  return ['LM', ...Array(n - 2).fill(central), 'RM'];
};

export const buildFormation = (bands: number[]): Slot[] => {
  const k = bands.length;
  const raw: Omit<Slot, 'idx' | 'player'>[] = [{ role: 'GK', x: 50, y: 89, line: 'GK' }];
  const midCount = Math.max(0, k - 2);
  bands.forEach((n, i) => {
    const line: Line = i === 0 ? 'DEF' : i === k - 1 ? 'ATT' : 'MID';
    const y = k > 1 ? 70 - (70 - 17) * (i / (k - 1)) : 50;
    const margin = n >= 5 ? 9 : n >= 4 ? 14 : n >= 3 ? 19 : 31;
    const roles = bandRoles(line, n, i - 1, midCount);
    for (let j = 0; j < n; j++) {
      const x = n > 1 ? margin + (100 - 2 * margin) * (j / (n - 1)) : 50;
      raw.push({ role: roles[j], x, y, line });
    }
  });
  return raw.map((s, idx) => ({ ...s, idx, player: null }));
};

/** Build the slots for a formation key (preset) or a custom band string. */
export const slotsFor = (form: string): Slot[] =>
  FORMS[form]
    ? FORMS[form].map((s, idx) => ({ ...s, idx, line: (lineOf(s.role) ?? 'MID') as Line, player: null }))
    : buildFormation(parseBands(form));

/** A custom formation is valid when it has ≥2 bands summing to exactly 10. */
export const isValidFormation = (str: string): boolean => {
  const b = parseBands(str);
  return b.length >= 2 && b.reduce((a, c) => a + c, 0) === 10;
};

/** Pick the strongest legal eleven for a formation. Pure — returns new slots. */
export function pickXI(form: string, squad: XIPlayer[]): Slot[] {
  const slots = slotsFor(form);
  const used = new Set<string>();
  const fits: Array<(p: XIPlayer, s: Slot) => boolean> = [
    (p, s) => p.pos === s.role, // primary role
    (p, s) => p.pos2.includes(s.role), // secondary role (cross-line ok)
    (p, s) => lineOf(p.pos) === s.line, // same-line cover
  ];
  const byCentre = (a: Slot, b: Slot) => Math.abs(a.x - 50) - Math.abs(b.x - 50);

  for (const reg of [true, false]) {
    const order = squad.filter((p) => (p.apps >= APP_GATE) === reg).sort((a, b) => b.rating - a.rating);
    for (const fit of fits) {
      for (const p of order) {
        if (used.has(p.name)) continue;
        const open = slots.filter((s) => !s.player && fit(p, s)).sort(byCentre);
        if (open.length) {
          open[0].player = p;
          used.add(p.name);
        }
      }
    }
  }

  if (slots.some((s) => !s.player)) {
    const rest = squad
      .filter((p) => !used.has(p.name))
      .sort((a, b) => Number(b.apps >= APP_GATE) - Number(a.apps >= APP_GATE) || b.rating - a.rating);
    slots
      .filter((s) => !s.player)
      .sort(byCentre)
      .forEach((s) => {
        const p = rest.shift();
        if (p) {
          s.player = p;
          used.add(p.name);
        }
      });
  }
  return slots;
}

/** Mean rating of the seated eleven, to 2 dp, or '—' when empty/unrated. */
export const avgOf = (xi: Slot[]): string => {
  const rated = xi.filter((s) => s.player && (s.player as XIPlayer).rating > 0);
  return rated.length ? (rated.reduce((s, o) => s + (o.player as XIPlayer).rating, 0) / rated.length).toFixed(2) : '—';
};

/** True when the player can take this exact role (primary or secondary). */
export const playsRole = (p: XIPlayer, role: string): boolean => p.pos === role || p.pos2.includes(role);

/** Swap-picker rank for a slot: 0 natural · 1 secondary · 2 cover · 3 excluded. */
export const swapRank = (p: XIPlayer, slot: Pick<Slot, 'role' | 'line'>): number =>
  p.pos === slot.role ? 0 : p.pos2.includes(slot.role) ? 1 : POS_GROUP[(p.pos ?? '').toUpperCase()] === slot.line ? 2 : 3;
