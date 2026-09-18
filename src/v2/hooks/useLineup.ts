import * as React from 'react';
import { pickXI, isValidFormation, FORM_KEYS, type Slot, type XIPlayer } from '../lib/bestXI';
import { parseSecondary } from '../lib/squadPositions';
import { persistLocal } from '../lib/persist';
import type { SquadPlayer } from '../views/SquadList';

/* ──────────────────────────────────────────────────────────────────────────
   useLineup — the Best XI state layer shared by the mobile and desktop Squad
   layouts. Holds the chosen formation, the seated eleven, and the open
   swap-slot index.

   The eleven is DERIVED, never stored: pickXI's auto-pick with the user's
   manual swaps replayed on top. What persists is the list of swaps, not the
   resulting lineup. That's the whole reason a pick used to vanish — the
   lineup was state, and every squad refetch (not just a refresh) re-ran the
   auto-pick and threw the swaps away. A swap kept as intent survives both.

   Swaps are stored per save + season + formation, so switching saves doesn't
   show another save's eleven, and moving 4-3-3 -> 4-4-2 -> 4-3-3 brings your
   4-3-3 picks back rather than silently discarding them (slot indices mean
   different roles in different formations, so they can't be shared).
   ────────────────────────────────────────────────────────────────────── */

const FORM_STORE = 'fm_squad_formation';
const XI_STORE = 'fm_squad_xi';
const DEFAULT_FORM = '4-3-3';

/** A slot the user seated by hand. Ordered — the list is replayed in order. */
export type LineupPick = { slot: number; name: string };

const xiKey = (saveId: number | null, seasonId: number | null, form: string) =>
  `${XI_STORE}:${saveId ?? 'x'}:${seasonId ?? 'x'}:${form}`;

function loadPicks(key: string): LineupPick[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((p) => p && Number.isFinite(Number(p.slot)) && typeof p.name === 'string' && p.name)
      .map((p) => ({ slot: Number(p.slot), name: String(p.name) }));
  } catch {
    // Corrupt or unreadable — fall back to a pure auto-pick rather than
    // breaking the Squad screen.
    return [];
  }
}

/** Seat `player` in `slotIdx`, sending whoever is displaced to the seat the
 *  player came from. Pure, and the single definition of what a swap means —
 *  used both when the user taps and when their picks are replayed. */
export function seatPlayer(slots: Slot[], slotIdx: number, player: XIPlayer): Slot[] {
  const next = slots.map((s) => ({ ...s }));
  const target = next.find((s) => s.idx === slotIdx);
  if (!target) return slots;
  const other = next.find((s) => s.player && s.player.name === player.name);
  if (other && other.idx !== slotIdx) other.player = target.player;
  target.player = player;
  return next;
}

function loadForm(): string {
  try {
    const raw = localStorage.getItem(FORM_STORE);
    if (raw && ((FORM_KEYS as readonly string[]).includes(raw) || isValidFormation(raw))) return raw;
  } catch {
    /* ignore */
  }
  return DEFAULT_FORM;
}

/** Map a roster player onto the minimal shape the engine needs. The shirt
 *  number falls back to the Hall-of-Fame-derived map (as the roster cards do)
 *  so tokens show a number even when the players row has none. */
export function toXIPlayer(p: SquadPlayer, shirtByName: Record<string, number> = {}): XIPlayer {
  return {
    id: p.id,
    name: p.name,
    pos: p.position,
    pos2: parseSecondary(p.secondary_positions),
    apps: p.matches_played,
    rating: p.avg_rating ?? 0,
    shirt: p.shirt_number ?? shirtByName[p.name] ?? null,
    goals: p.goals,
    assists: p.assists,
    youth: !!p.is_youth,
    nation: p.nation ?? null,
  };
}

/** Auto-pick, then replay the user's picks on top. Pure — exported for the
 *  unit tests, which is where the replay semantics are pinned down. */
export function buildLineup(form: string, squad: XIPlayer[], picks: LineupPick[]): Slot[] {
  let slots = pickXI(form, squad);
  if (picks.length === 0) return slots;
  const byName = new Map(squad.map((p) => [p.name, p]));
  for (const pick of picks) {
    const player = byName.get(pick.name);
    // A pick for someone no longer in the squad (sold, renamed, merged) is
    // skipped rather than dropped from storage: if the squad reloads with
    // them present again, the pick still applies.
    if (player) slots = seatPlayer(slots, pick.slot, player);
  }
  return slots;
}

export type UseLineup = {
  form: string;
  changeForm: (f: string) => void;
  lineup: Slot[];
  picking: number | null;
  setPicking: React.Dispatch<React.SetStateAction<number | null>>;
  choose: (slotIdx: number, player: XIPlayer) => void;
  avgPlayers: XIPlayer[];
  /** Whole squad mapped to the engine shape — candidates for the swap sheet. */
  squad: XIPlayer[];
  /** How many slots the user has seated by hand, for the reset affordance. */
  pickCount: number;
  /** Drop every manual pick and go back to the pure auto-pick. */
  resetPicks: () => void;
};

const EMPTY_SHIRTS: Record<string, number> = {};

export function useLineup(
  players: SquadPlayer[],
  shirtByName: Record<string, number> = EMPTY_SHIRTS,
  saveId: number | null = null,
  seasonId: number | null = null,
): UseLineup {
  const squad = React.useMemo(() => players.map((p) => toXIPlayer(p, shirtByName)), [players, shirtByName]);
  const [form, setForm] = React.useState<string>(loadForm);
  const [picking, setPicking] = React.useState<number | null>(null);

  const key = xiKey(saveId, seasonId, form);
  const [picks, setPicks] = React.useState<LineupPick[]>(() => loadPicks(key));

  // The key changes when the save, the season or the formation changes — load
  // that scope's picks. Reading straight from storage (rather than keeping a
  // map in state) means a pick made in another tab is picked up too.
  const loadedKey = React.useRef(key);
  React.useEffect(() => {
    if (loadedKey.current === key) return;
    loadedKey.current = key;
    setPicks(loadPicks(key));
    setPicking(null);
  }, [key]);

  // Derived, not state: a squad refetch re-runs the auto-pick but the picks
  // replay on top of it, so a manual choice can't be silently thrown away.
  const lineup = React.useMemo(() => buildLineup(form, squad, picks), [form, squad, picks]);

  const changeForm = React.useCallback((f: string) => {
    setForm(f);
    persistLocal(FORM_STORE, f);
  }, []);

  const savePicks = React.useCallback((key: string, next: LineupPick[]) => {
    if (next.length === 0) {
      try { localStorage.removeItem(key); } catch { /* ignore */ }
    } else {
      persistLocal(key, JSON.stringify(next));
    }
  }, []);

  const choose = React.useCallback((slotIdx: number, player: XIPlayer) => {
    setPicks((prev) => {
      // One pick per slot — the newest wins, and it goes last so the replay
      // order matches the order the swaps were actually made in.
      const next = [...prev.filter((p) => p.slot !== slotIdx), { slot: slotIdx, name: player.name }];
      savePicks(key, next);
      return next;
    });
    setPicking(null);
  }, [key, savePicks]);

  const resetPicks = React.useCallback(() => {
    setPicks([]);
    savePicks(key, []);
    setPicking(null);
  }, [key, savePicks]);

  const avgPlayers = React.useMemo(
    () => lineup.filter((s) => s.player).map((s) => s.player as XIPlayer),
    [lineup]
  );

  return {
    form, changeForm, lineup, picking, setPicking, choose, avgPlayers, squad,
    pickCount: picks.length,
    resetPicks,
  };
}
