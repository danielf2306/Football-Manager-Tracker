/* ──────────────────────────────────────────────────────────────────────────
   Game version of a save — which Football Manager edition it is played in.

   Stored on `saves.game_version`. Every save that existed before the column
   is FM26 (the column default), and a save created without a choice is FM26
   too. My Saves splits its grid by this value; nothing else filters on it.
   ────────────────────────────────────────────────────────────────────── */

export const GAME_VERSIONS = ['FM26', 'FM27'] as const;
export type GameVersion = (typeof GAME_VERSIONS)[number];
export const DEFAULT_GAME_VERSION: GameVersion = 'FM26';

/** Accepts "FM27", "fm27", " FM 27 " → "FM27"; anything else → null. */
export function normalizeGameVersion(value: unknown): GameVersion | null {
  if (typeof value !== 'string') return null;
  const v = value.replace(/\s+/g, '').toUpperCase();
  return (GAME_VERSIONS as readonly string[]).includes(v) ? (v as GameVersion) : null;
}

/** A save's version, falling back to the default for rows written before
 *  the column existed (or with a value we don't recognise). */
export function gameVersionOf(save: { game_version?: string | null }): GameVersion {
  return normalizeGameVersion(save.game_version) ?? DEFAULT_GAME_VERSION;
}

export type GameVersionFilter = GameVersion | 'all';

/** The tab My Saves opens on: the version of the save played most recently
 *  (latest match, then newest save). With no saves it is the default. */
export function defaultGameVersionTab(
  saves: Array<{ game_version?: string | null; last_match_at?: string | null; created_at?: string | null }>,
): GameVersion {
  let best: { v: GameVersion; t: number; c: number } | null = null;
  for (const s of saves) {
    const t = s.last_match_at ? Date.parse(s.last_match_at) || 0 : 0;
    const c = s.created_at ? Date.parse(s.created_at) || 0 : 0;
    if (!best || t > best.t || (t === best.t && c > best.c)) best = { v: gameVersionOf(s), t, c };
  }
  return best?.v ?? DEFAULT_GAME_VERSION;
}

/** How many saves each version has — for the tab counts. */
export function countByGameVersion(saves: Array<{ game_version?: string | null }>): Record<GameVersion, number> {
  const out = Object.fromEntries(GAME_VERSIONS.map((v) => [v, 0])) as Record<GameVersion, number>;
  for (const s of saves) out[gameVersionOf(s)] += 1;
  return out;
}

export function matchesGameVersion(save: { game_version?: string | null }, filter: GameVersionFilter): boolean {
  return filter === 'all' || gameVersionOf(save) === filter;
}
