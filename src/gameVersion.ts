/**
 * Which Football Manager a save is played in ("FM26", "FM27" …) —
 * saves.game_version. Saves made before the column existed have NULL;
 * the app was built around FM26 (the plugin targets it), so a NULL reads
 * as FM26 until the user says otherwise. Nothing is written for them.
 */
export const DEFAULT_GAME_VERSION = 'FM26';

/** The versions offered in the pickers, newest last. */
export const GAME_VERSIONS = ['FM24', 'FM25', 'FM26', 'FM27'] as const;

/** "fm 27", "FM2027", "27" → "FM27"; anything else → null (rejected). */
export function normalizeGameVersion(input: unknown): string | null {
  if (input == null) return null;
  const s = String(input).trim().toUpperCase().replace(/\s+/g, '');
  const m = /^(?:FM)?(?:20)?(\d{2})$/.exec(s);
  if (!m) return null;
  const n = Number(m[1]);
  if (n < 10 || n > 99) return null;
  return `FM${m[1]}`;
}

/** The version to show for a save (NULL → the default). */
export function gameVersionOf(save: { game_version?: string | null }): string {
  return normalizeGameVersion(save.game_version) ?? DEFAULT_GAME_VERSION;
}

/**
 * The My Saves tabs: one per version present (newest first) with its
 * count, then "All". A single version yields just that tab + All.
 */
export function gameVersionTabs(saves: Array<{ game_version?: string | null }>): Array<{ key: string; label: string; count: number }> {
  const counts = new Map<string, number>();
  for (const s of saves) {
    const v = gameVersionOf(s);
    counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  const versions = [...counts.keys()].sort((a, b) => Number(b.slice(2)) - Number(a.slice(2)));
  return [
    ...versions.map((v) => ({ key: v, label: v, count: counts.get(v)! })),
    { key: 'all', label: 'All', count: saves.length },
  ];
}
