import * as React from 'react';
import { pickXI, isValidFormation, FORM_KEYS, type Slot, type XIPlayer } from '../lib/bestXI';
import { parseSecondary } from '../lib/squadPositions';
import { persistLocal } from '../lib/persist';
import type { SquadPlayer } from '../views/SquadList';

/* ──────────────────────────────────────────────────────────────────────────
   useLineup — the Best XI state layer shared by the mobile and desktop Squad
   layouts. Holds the chosen formation (persisted), the seated eleven derived
   from pickXI, and the open swap-slot index. Manual swaps are session-only;
   they reset when the formation changes or the underlying squad reloads.
   ────────────────────────────────────────────────────────────────────── */

const FORM_STORE = 'fm_squad_formation';
const DEFAULT_FORM = '4-3-3';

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
  };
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
};

const EMPTY_SHIRTS: Record<string, number> = {};

export function useLineup(players: SquadPlayer[], shirtByName: Record<string, number> = EMPTY_SHIRTS): UseLineup {
  const squad = React.useMemo(() => players.map((p) => toXIPlayer(p, shirtByName)), [players, shirtByName]);
  const [form, setForm] = React.useState<string>(loadForm);
  const [lineup, setLineup] = React.useState<Slot[]>(() => pickXI(form, squad));
  const [picking, setPicking] = React.useState<number | null>(null);

  // Re-pick whenever the formation or the underlying squad changes (data load /
  // refetch). Manual swaps are intentionally session-only and reset here. The
  // first run is skipped because useState already seeded the initial lineup.
  const first = React.useRef(true);
  React.useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    setLineup(pickXI(form, squad));
    setPicking(null);
  }, [form, squad]);

  const changeForm = React.useCallback((f: string) => {
    setForm(f);
    persistLocal(FORM_STORE, f);
  }, []);

  const choose = React.useCallback((slotIdx: number, player: XIPlayer) => {
    setLineup((prev) => {
      const next = prev.map((s) => ({ ...s }));
      const target = next.find((s) => s.idx === slotIdx);
      if (!target) return prev;
      const other = next.find((s) => s.player && s.player.name === player.name);
      if (other && other.idx !== slotIdx) other.player = target.player; // swap places
      target.player = player;
      return next;
    });
    setPicking(null);
  }, []);

  const avgPlayers = React.useMemo(
    () => lineup.filter((s) => s.player).map((s) => s.player as XIPlayer),
    [lineup]
  );

  return { form, changeForm, lineup, picking, setPicking, choose, avgPlayers, squad };
}
