/* ──────────────────────────────────────────────────────────────────────────
   pluginSquad — what the squad and Transfer History screens (parsed in
   pluginScreens.ts) change on the app's players. Pure: server.ts loads the
   save's players, applies the plan and sends the pushes.

   Players are matched with pairPlayers (FM id → name → unique surname), so
   "Omri Glazer" on the squad screen finds the "Glazer" a match created.
   ────────────────────────────────────────────────────────────────────── */
import { pairPlayers, normPlayerName, firstNamesAgree } from './pluginEnrich';
import { shownScreenFee, type SquadPlayer, type ScreenTransfer } from './pluginScreens';

export interface KnownPlayer {
  playerId: number;
  name: string;
  fullName: string | null;
  fmId: number | null;
  shirtNumber: number | null;
  position: string | null;
  secondaryPositions: string | null;
}

export interface SquadPlan {
  updates: Array<{ playerId: number; name: string; set: Record<string, string | number | null> }>;
  /** Paired players whose row carries another FM id than the list names — kept as an alias. */
  otherIds: Array<{ playerId: number; fmId: number }>;
  /** Not in the app yet — created with their FM id, so a later match with
   *  the shirt name lands on them (applyFmIdentity). */
  creates: SquadPlayer[];
  shirtChanges: Array<{ name: string; from: number | null; to: number }>;
}

/** Shirt numbers, positions, FM ids and full names from the squad list.
 *  The app's primary position is kept when FM still lists it (FM orders
 *  positions by pitch, not preference); otherwise FM's first one wins. */
export function planSquad(squad: SquadPlayer[], known: KnownPlayer[]): SquadPlan {
  const pairs = matchPlayers(squad, known);
  const plan: SquadPlan = { updates: [], creates: [], shirtChanges: [], otherIds: [] };
  squad.forEach((p, i) => {
    const id = pairs.get(i);
    const k = id != null ? known.find((x) => x.playerId === id) : undefined;
    if (!k) { plan.creates.push(p); return; }
    const set: Record<string, string | number | null> = {};
    if (k.fmId == null) set.fm_id = p.fmId;
    if (!k.fullName && p.fullName && p.fullName !== k.name) set.full_name = p.fullName;
    if (p.shirtNumber != null && p.shirtNumber !== k.shirtNumber) {
      set.shirt_number = p.shirtNumber;
      plan.shirtChanges.push({ name: k.name, from: k.shirtNumber, to: p.shirtNumber });
    }
    if (p.positions.length > 0) {
      const primary = k.position && p.positions.includes(k.position) ? k.position : p.positions[0];
      const secondary = p.positions.filter((x) => x !== primary).join(',') || null;
      if (primary !== k.position) set.position = primary;
      if (secondary !== (k.secondaryPositions || null)) set.secondary_positions = secondary;
    }
    if (k.fmId != null && k.fmId !== p.fmId) plan.otherIds.push({ playerId: k.playerId, fmId: p.fmId });
    if (Object.keys(set).length > 0) plan.updates.push({ playerId: k.playerId, name: k.name, set });
  });
  return plan;
}

/** FM id first, then the shown name, then the full name. */
export function matchPlayers(incoming: Array<{ name: string; fullName: string | null; fmId?: number | null }>, known: KnownPlayer[]): Map<number, number> {
  const rows = known.map((k) => ({ playerId: k.playerId, name: k.name, fmId: k.fmId, fullName: k.fullName }));
  const pairs = pairPlayers(incoming.map((p) => ({ name: p.name, fmId: p.fmId ?? null, fullName: p.fullName })), rows);
  const rest = incoming.map((p, i) => ({ p, i })).filter(({ i }) => !pairs.has(i));
  if (rest.length > 0) {
    const used = new Set(pairs.values());
    const free = rows.filter((r) => !used.has(r.playerId));
    // Stored full names ("Abdoul Karim Coulibaly") as names too.
    const byFull = known.filter((k) => k.fullName && !used.has(k.playerId)).map((k) => ({ playerId: k.playerId, name: k.fullName!, fmId: k.fmId }));
    const second = pairPlayers(rest.map(({ p }) => ({ name: p.fullName ?? p.name, fmId: p.fmId ?? null })), [...byFull, ...free]);
    second.forEach((playerId, j) => { if (![...pairs.values()].includes(playerId)) pairs.set(rest[j].i, playerId); });
  }
  // Still unpaired: the SAME name or full name as exactly one of the save's
  // players, whatever the FM ids say. pairPlayers never pairs two different
  // ids, so a player whose row carries another id (players are global: an
  // older save's, or FM naming him by two ids) got a second row — "Duda"
  // beside "Ondrej Duda". Within one save, one full name is one person.
  const taken = new Set(pairs.values());
  incoming.forEach((p, i) => {
    if (pairs.has(i)) return;
    const names = new Set([p.name, p.fullName ?? ''].map(normPlayerName).filter(Boolean));
    const same = known.filter((k) => !taken.has(k.playerId) && (names.has(normPlayerName(k.name)) || (!!k.fullName && names.has(normPlayerName(k.fullName)))));
    const others = incoming.filter((q, j) => j !== i && !pairs.has(j) && [q.name, q.fullName ?? ''].map(normPlayerName).some((n) => n && names.has(n)));
    if (same.length === 1 && others.length === 0) { pairs.set(i, same[0].playerId); taken.add(same[0].playerId); }
  });
  return pairs;
}

export interface KnownTransfer { playerId: number; transferType: string; club: string | null; seasonId: number | null; seasonLabel: string | null; id?: number; fee?: string | null; saveId?: number | null }

const sameClub = (a: string | null, b: string | null) => (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase();

/** The ledger row of a transfer already there (entered by hand or a previous read). */
export function findKnownTransfer(t: ScreenTransfer, playerId: number, seasonId: number | null, seasonLabel: string | null, existing: KnownTransfer[]): KnownTransfer | null {
  return existing.find((e) =>
    e.playerId === playerId
    && e.transferType.toLowerCase() === t.type.toLowerCase()
    && (sameClub(e.club, t.club) || !e.club)
    && ((seasonId != null && e.seasonId === seasonId) || (!!seasonLabel && e.seasonLabel === seasonLabel) || (e.seasonId == null && !e.seasonLabel))) ?? null;
}

export function isKnownTransfer(t: ScreenTransfer, playerId: number, seasonId: number | null, seasonLabel: string | null, existing: KnownTransfer[]): boolean {
  return findKnownTransfer(t, playerId, seasonId, seasonLabel, existing) != null;
}

/** A stored fee that a new read replaces: the row is this save's own, was
 *  read from FM (it has a fee — a hand-entered "free" stays), and FM now
 *  shows another amount. */
export function feeToRewrite(known: KnownTransfer, saveId: number | null, shown: string | null): string | null {
  if (!shown || known.id == null || saveId == null || known.saveId !== saveId) return null;
  if (!known.fee || !/^€[\d.]+[KM]?$/.test(known.fee) || known.fee === shown) return null;
  return shown;
}

/** The player-card columns a transfer fills when they're still empty. */
export function playerTransferFields(t: ScreenTransfer, seasonId: number | null, feeRate = 1): Record<string, string | number | null> {
  // feeRate: FM27 binds fees in £ while showing € (FM_FEE_RATE); FM26's were read as shown.
  const fee = shownScreenFee(t.fee, feeRate);
  return t.direction === 'in'
    ? { signed_from: t.club, transfer_type: t.type, transfer_fee: fee, signed_season_id: seasonId }
    : { left_to: t.club, departure_type: t.type, departure_fee: fee };
}

/**
 * FM27's Transfer History names no club, so any club's list read like ours.
 * A list with a move from / to OUR club is another club's (ours never names
 * us); and once the save knows 11 players, a quarter of the list — one at
 * least — must be among them. Squads.TransfersLookOurs in the plugin.
 */
export function transfersLookOurs(
  rows: Array<{ club: string | null }>, paired: number, knownPlayers: number, isOurClub: (club: string) => boolean,
): boolean {
  if (rows.length === 0) return true;
  if (rows.some((r) => r.club && isOurClub(r.club))) return false;
  if (knownPlayers < 11) return true;
  return paired >= 1 && paired * 4 >= rows.length;
}

/**
 * FM27 binds "Team/IsHuman = True" on every squad list — it is the tactic's
 * team, not the list's — so another club's squad looked like ours. The
 * players decide instead: once 11+ FM ids are known to be the save's own
 * (they played its matches), a list is ours only when a quarter of it (3 at
 * least) is among them. Squads.LooksOurs in the plugin.
 */
export function squadLooksOurs(readIds: number[], trusted: Set<number>): boolean {
  const ids = [...new Set(readIds.filter((i) => i > 0))];
  if (trusted.size < 11 || ids.length === 0) return true;
  const known = ids.filter((i) => trusted.has(i)).length;
  return known >= 3 && known * 4 >= ids.length;
}

export interface ReadTransfer { saveId: number; season: string | null; name: string; type: string; club: string | null }
export interface StoredTransferRow { id: number; playerId: number; playerName: string; playerFullName: string | null; type: string; club: string | null; seasonLabel: string | null; saveId: number }

/**
 * Transfer History moves the unique-surname step put on ANOTHER man of the
 * same surname (Dixon Mohamed's loan stored on Ali Mohamed) — found from the
 * names the reads logged (plugin_inbox `added`): the save's one row of that
 * move whose player has the surname but other first names, while no row of
 * it is the named man's. Each is moved to the named player at boot.
 */
export function misattributedTransfers(reads: ReadTransfer[], rows: StoredTransferRow[]): Array<{ transferId: number; fromPlayerId: number; toName: string }> {
  const surname = (n: string) => normPlayerName(n).split(' ').pop() ?? '';
  const same = (a: string | null, b: string | null) => (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase();
  const out: Array<{ transferId: number; fromPlayerId: number; toName: string }> = [];
  const taken = new Set<number>();
  for (const r of reads) {
    const key = rows.filter((x) => x.saveId === r.saveId && same(x.type, r.type) && same(x.club, r.club)
      && (r.season == null || x.seasonLabel == null || x.seasonLabel === r.season));
    const isHim = (x: StoredTransferRow) => [x.playerName, x.playerFullName ?? ''].some((n) => n && normPlayerName(n) === normPlayerName(r.name));
    if (key.some(isHim)) continue;
    const wrong = key.filter((x) => !taken.has(x.id) && surname(x.playerName) === surname(r.name)
      && !firstNamesAgree(r.name, x.playerFullName || x.playerName));
    if (wrong.length !== 1) continue;
    taken.add(wrong[0].id);
    out.push({ transferId: wrong[0].id, fromPlayerId: wrong[0].playerId, toName: r.name });
  }
  return out;
}
