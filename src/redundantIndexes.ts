/* ──────────────────────────────────────────────────────────────────────────
   redundantIndexes — Postgres-only cleanup of indexes that duplicate a
   UNIQUE constraint.

   PG_SCHEMA declares UNIQUE(match_id, player_id) on match_player_stats and
   UNIQUE(name, city) on stadiums, so Postgres already keeps a constraint
   index for each. The boot code also created its own identical index
   (idx_mps_match_player, stadiums_name_city_idx) for older databases that
   lacked the constraint, which left every newer database with two copies:
   double the write cost and the storage, flagged by the Supabase linter.

   SQLite is untouched: its schema has no UNIQUE constraint on
   match_player_stats, so idx_mps_match_player is what backs the
   ON CONFLICT (match_id, player_id) upserts there.
   ────────────────────────────────────────────────────────────────────── */

/** Each extra index, keyed by the constraint index that makes it redundant. */
export const REDUNDANT_PG_INDEXES: { extra: string; constraint: string }[] = [
  { extra: 'idx_mps_match_player', constraint: 'match_player_stats_match_id_player_id_key' },
  { extra: 'stadiums_name_city_idx', constraint: 'stadiums_name_city_key' },
];

/** Every index name the plan needs to know about, for one pg_indexes lookup. */
export const REDUNDANT_PG_INDEX_NAMES: string[] = REDUNDANT_PG_INDEXES.flatMap(r => [r.extra, r.constraint]);

export interface RedundantIndexPlan {
  /** Extra indexes not to create, because their constraint index exists. */
  skipCreate: Set<string>;
  /** Extra indexes that exist alongside their constraint index. */
  drop: string[];
}

/**
 * Given the index names that exist now, decide which extra indexes to skip
 * and which to drop. An extra index is only dropped when its constraint
 * index exists, so uniqueness is never lost.
 */
export function planRedundantIndexes(existing: Iterable<string>): RedundantIndexPlan {
  const have = new Set(existing);
  const skipCreate = new Set<string>();
  const drop: string[] = [];
  for (const { extra, constraint } of REDUNDANT_PG_INDEXES) {
    if (!have.has(constraint)) continue;
    skipCreate.add(extra);
    if (have.has(extra)) drop.push(extra);
  }
  return { skipCreate, drop };
}
