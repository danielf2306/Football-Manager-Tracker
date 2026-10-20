/* ──────────────────────────────────────────────────────────────────────────
   pgMigration — one-shot copy of every table from a source Postgres DB
   (Neon) to a target Postgres DB (Supabase). The core logic is factored
   out of scripts/migrate_neon_to_supabase.ts so the server can run the
   same migration via an admin endpoint, from inside Render (which has
   the outbound network reach the local sandbox lacks).

   Writes to a target that already has rows is refused unless `force` is
   true (will TRUNCATE RESTART IDENTITY CASCADE on every non-empty table).
   Dry-run skips every write and just prints the plan.
   ────────────────────────────────────────────────────────────────────── */

import { Pool, type PoolClient } from 'pg';
import { PG_SCHEMA } from './db.ts';

export type MigrationLog = (line: string) => void;

export type MigrationOptions = {
  sourceUrl: string;
  targetUrl: string;
  dryRun?: boolean;
  force?: boolean;
  /** When set, copy ONLY these table names (schema + verify still run on
   *  the full set). Useful for completing a migration that OOM'd partway
   *  — run again with just the tables that haven't been copied yet. */
  onlyTables?: string[];
  /** When set, SKIP these table names (copy everything else). */
  skipTables?: string[];
  /** When set, SKIP the schema recreation step (use when the target
   *  already has the schema from a previous attempt and just needs the
   *  remaining tables filled in). */
  skipSchema?: boolean;
  /** When set, SKIP the truncation step (use when continuing a partial
   *  migration — assumes copied tables are already correct). */
  skipTruncate?: boolean;
  onLog?: MigrationLog;
};

export type MigrationResult = {
  ok: boolean;
  copied: Record<string, number>;
  srcCounts: Record<string, number>;
  mismatches: Array<{ table: string; src: number; dst: number }>;
  truncated: string[];
  dryRun: boolean;
};

/** Tables in DEPENDENCY order (parent → child). A child table's rows can
 *  only be inserted after their referenced parent rows exist. The order
 *  below matches what PG_SCHEMA in src/db.ts creates — any new table
 *  added there must be added here too. */
export const COPY_ORDER = [
  // Core hierarchy
  'saves',
  'tenures',
  'seasons',
  // Global reference data
  'players',
  'known_clubs',
  'stadiums',
  // Match data
  'matches',
  'match_player_stats',
  'match_goals',
  // Season config
  'season_competitions',
  'season_trophies',
  'season_league_qualifications',
  'team_season_qualifications',
  'team_historical_placements',
  // League tables
  'league_table_snapshots',
  'league_table_entries',
  // Knockout brackets
  'knockout_brackets',
  'knockout_ties',
  // Career / meta
  'hall_of_fame',
  'player_transfers',
  'preferences',
  'app_config',
  // User-set overrides
  'team_logos',
  'team_short_names',
  'team_display_names',
  'team_color_overrides',
  'player_photos',
  'player_full_names',
  'trophy_image_overrides',
  'competition_logos',
  // Rivals
  'save_rivals',
  // Managers
  'managers',
  'manager_history',
  // Stadium alias / dedup
  'stadium_aliases',
  // Push notifications
  'push_events',
  'push_subscriptions',
  'push_mutes',
  // Plugin integration
  'plugin_inbox',
  'upcoming_fixtures',
  // Auth sessions
  'sessions',
];

async function listTargetTables(client: PoolClient): Promise<string[]> {
  const r = await client.query(
    `SELECT table_name
     FROM information_schema.tables
     WHERE table_schema = 'public'
       AND table_type = 'BASE TABLE'
     ORDER BY table_name`,
  );
  return r.rows.map((row: any) => row.table_name as string);
}

async function countRows(client: PoolClient, table: string): Promise<number> {
  try {
    const r = await client.query(`SELECT COUNT(*)::bigint AS n FROM "${table}"`);
    return Number(r.rows[0]?.n ?? 0);
  } catch {
    return -1;
  }
}

async function tableColumnNames(client: PoolClient, table: string): Promise<string[]> {
  const r = await client.query(
    `SELECT column_name
     FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = $1
     ORDER BY ordinal_position`,
    [table],
  );
  return r.rows.map((row: any) => row.column_name as string);
}

async function resetSequences(client: PoolClient, table: string): Promise<void> {
  const r = await client.query(
    `SELECT pg_get_serial_sequence($1, column_name) AS seq, column_name
     FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = $1
       AND pg_get_serial_sequence($1, column_name) IS NOT NULL`,
    [table],
  );
  for (const row of r.rows) {
    const seq = row.seq as string;
    const col = row.column_name as string;
    const maxRes = await client.query(`SELECT COALESCE(MAX("${col}"), 0) AS mx FROM "${table}"`);
    const mx = Number(maxRes.rows[0]?.mx ?? 0);
    await client.query(`SELECT setval($1, $2, true)`, [seq, Math.max(mx, 1)]);
  }
}

async function copyTable(
  srcClient: PoolClient,
  dstClient: PoolClient,
  table: string,
): Promise<{ copied: number; skipped: boolean }> {
  const srcPresent = (await srcClient.query(
    `SELECT EXISTS (
       SELECT FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name = $1
     ) AS present`,
    [table],
  )).rows[0]?.present;
  if (!srcPresent) return { copied: 0, skipped: true };

  const srcCount = await countRows(srcClient, table);
  if (srcCount === 0) return { copied: 0, skipped: false };

  const srcCols = await tableColumnNames(srcClient, table);
  const dstCols = new Set(await tableColumnNames(dstClient, table));
  const cols = srcCols.filter((c) => dstCols.has(c));
  if (cols.length === 0) return { copied: 0, skipped: true };
  const colList = cols.map((c) => `"${c}"`).join(', ');

  // Small batch so a wide table (match_player_stats has 20+ columns) doesn't
  // build a 10k-placeholder INSERT that balloons memory on Render Free's
  // 512 MB cap. 100 rows × 20 cols × ~50 B each ≈ 100 KB per statement.
  const BATCH = 100;
  let offset = 0;
  let total = 0;
  while (true) {
    const rowsRes = await srcClient.query(
      `SELECT ${colList} FROM "${table}" ORDER BY 1 LIMIT ${BATCH} OFFSET ${offset}`,
    );
    if (rowsRes.rows.length === 0) break;
    const placeholders: string[] = [];
    const values: any[] = [];
    let p = 1;
    for (const row of rowsRes.rows) {
      const rowPlaceholders: string[] = [];
      for (const col of cols) {
        rowPlaceholders.push(`$${p++}`);
        values.push(row[col]);
      }
      placeholders.push(`(${rowPlaceholders.join(', ')})`);
    }
    await dstClient.query(
      `INSERT INTO "${table}" (${colList}) VALUES ${placeholders.join(', ')} ON CONFLICT DO NOTHING`,
      values,
    );
    total += rowsRes.rows.length;
    offset += BATCH;
    if (rowsRes.rows.length < BATCH) break;
  }
  return { copied: total, skipped: false };
}

/** Run the full migration. Logs are reported through `onLog` so a caller
 *  can stream them (SSE / chunked HTTP). Returns a structured result when
 *  done. Throws only on unrecoverable errors (bad URL, network).
 */
export async function runPgMigration(opts: MigrationOptions): Promise<MigrationResult> {
  const {
    sourceUrl,
    targetUrl,
    dryRun = false,
    force = false,
    onlyTables,
    skipTables,
    skipSchema = false,
    skipTruncate = false,
    onLog,
  } = opts;
  const onlySet = onlyTables && onlyTables.length > 0 ? new Set(onlyTables) : null;
  const skipSet = skipTables && skipTables.length > 0 ? new Set(skipTables) : null;
  const log = onLog ?? (() => {});

  log('── Postgres migration ──');
  log(`SOURCE: ${sourceUrl.replace(/:[^@]+@/, ':***@')}`);
  log(`TARGET: ${targetUrl.replace(/:[^@]+@/, ':***@')}`);
  log(`FORCE:  ${force ? 'YES (will TRUNCATE target tables)' : 'no'}`);
  log(`DRY:    ${dryRun ? 'YES (no writes)' : 'no'}`);
  log('');

  // Recent pg-connection-string treats sslmode=require in the URL as
  // verify-full, which overrides the ssl: { rejectUnauthorized: false }
  // option below and makes Supabase (whose cert chain isn't in Node's
  // default trust store) reject the handshake. Strip both so the
  // explicit option takes effect. Also rewrite the Transaction pooler
  // (port 6543) to the Session pooler (port 5432) — Transaction pooler
  // doesn't support Postgres prepared statements, so pg's default
  // query path hangs on long DDL batches like the initial schema
  // creation. Session pooler on the same host just works.
  const stripUrlSsl = (u: string) =>
    u.replace(/[&?]channel_binding=[^&]*/, '').replace(/[&?]sslmode=[^&]*/, '');
  const promoteToSessionPooler = (u: string) =>
    /pooler\.supabase\.com:6543\//.test(u)
      ? u.replace(/:6543\//, ':5432/')
      : u;
  const normalise = (u: string) => promoteToSessionPooler(stripUrlSsl(u));

  const normalisedTarget = normalise(targetUrl);
  const normalisedSource = normalise(sourceUrl);
  if (normalisedTarget !== targetUrl) log(`  (target normalised: Transaction pooler → Session pooler)`);
  if (normalisedSource !== sourceUrl) log(`  (source normalised)`);

  // 1. Init TARGET schema. We used to call initPgDb() here, which runs
  // the full boot sequence (PG_SCHEMA + ~40 ALTER TABLE migrations +
  // seeding + startup repairs). On a fresh Supabase pooler connection
  // that whole chain hung at step 1 with no error — probably one of
  // the migration ALTERs on an empty database. PG_SCHEMA already has
  // every column (migrations are for existing databases), so run just
  // that; the running app will take care of any boot-time migrations
  // on its own first boot against the target.
  if (skipSchema) {
    log('[1/5] Skipping schema creation (skipSchema=true)');
  } else {
    log('[1/5] Creating target schema (PG_SCHEMA)…');
    const bootPool = new Pool({
      connectionString: normalisedTarget,
      ssl: { rejectUnauthorized: false },
      connectionTimeoutMillis: 10000,
      statement_timeout: 60000,
      max: 1,
    });
    try {
      const bootClient = await bootPool.connect();
      try {
        log('  connected to target');
        await bootClient.query(PG_SCHEMA);
        log('  ✓ target schema created');
      } finally {
        bootClient.release();
      }
    } finally {
      await bootPool.end();
    }
  }

  const srcPool = new Pool({
    connectionString: normalisedSource,
    ssl: { rejectUnauthorized: false },
    max: 1,
  });
  const dstPool = new Pool({
    connectionString: normalisedTarget,
    ssl: { rejectUnauthorized: false },
    max: 1,
  });
  const srcClient = await srcPool.connect();
  const dstClient = await dstPool.connect();

  const copied: Record<string, number> = {};
  const srcCounts: Record<string, number> = {};
  const truncated: string[] = [];
  const mismatches: Array<{ table: string; src: number; dst: number }> = [];

  try {
    // 2. Check target state.
    log('[2/5] Checking target state…');
    const dstTables = await listTargetTables(dstClient);
    const nonEmptyTargets: Array<{ table: string; n: number }> = [];
    for (const t of dstTables) {
      const n = await countRows(dstClient, t);
      if (n > 0) nonEmptyTargets.push({ table: t, n });
    }
    if (skipTruncate) {
      log('  skipping truncation (skipTruncate=true)');
    } else if (nonEmptyTargets.length > 0 && !force) {
      log('  ✖ target already has data — aborting.');
      for (const { table, n } of nonEmptyTargets.slice(0, 10)) {
        log(`    ${table}: ${n} rows`);
      }
      if (nonEmptyTargets.length > 10) log(`    …and ${nonEmptyTargets.length - 10} more`);
      log('  Pass force=true to TRUNCATE every target table before copying.');
      return { ok: false, copied, srcCounts, mismatches, truncated, dryRun };
    } else if (nonEmptyTargets.length > 0 && force) {
      // When continuing a partial run (onlyTables set), only truncate the
      // tables we're actually about to re-copy. Preserves everything else.
      const toTruncate = onlySet
        ? nonEmptyTargets.filter((e) => onlySet.has(e.table))
        : nonEmptyTargets;
      log(`  ⚠ truncating ${toTruncate.length} target table(s)…`);
      if (!dryRun) {
        for (const { table } of toTruncate) {
          await dstClient.query(`TRUNCATE "${table}" RESTART IDENTITY CASCADE`);
          truncated.push(table);
        }
      }
      log('  ✓ truncated');
    } else {
      log('  ✓ target is empty');
    }

    // 3. Snapshot source counts.
    log('[3/5] Counting source rows…');
    const srcTables = (await srcClient.query(
      `SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY table_name`,
    )).rows.map((r: any) => r.table_name as string);
    for (const t of srcTables) srcCounts[t] = await countRows(srcClient, t);
    const totalRows = Object.values(srcCounts).reduce((a, b) => a + b, 0);
    log(`  source has ${srcTables.length} tables, ${totalRows} rows total`);

    // 4. Copy each table in dependency order.
    log('[4/5] Copying tables…');
    const unlisted = srcTables.filter((t) => !COPY_ORDER.includes(t));
    const order = [...COPY_ORDER, ...unlisted];
    for (const t of order) {
      if (!srcTables.includes(t)) continue;
      if (onlySet && !onlySet.has(t)) continue;
      if (skipSet && skipSet.has(t)) {
        log(`  ${t.padEnd(36)} skipped (skipTables)`);
        continue;
      }
      if (dryRun) {
        log(`  ${t.padEnd(36)} would copy ${srcCounts[t] ?? 0} rows`);
        continue;
      }
      const { copied: n, skipped } = await copyTable(srcClient, dstClient, t);
      if (skipped) {
        log(`  ${t.padEnd(36)} skipped (not on target)`);
      } else {
        await resetSequences(dstClient, t);
        copied[t] = n;
        const expected = srcCounts[t] ?? 0;
        const mark = n === expected ? '✓' : '⚠';
        log(`  ${t.padEnd(36)} ${mark} ${n}/${expected}`);
      }
    }

    // 5. Verify.
    log('[5/5] Verifying…');
    for (const t of order) {
      if (!srcTables.includes(t)) continue;
      const src = srcCounts[t] ?? 0;
      const dst = await countRows(dstClient, t);
      if (src !== dst && !dryRun) {
        mismatches.push({ table: t, src, dst });
      }
    }
    if (mismatches.length === 0) {
      log('  ✓ all table row counts match source');
    } else {
      log('  ⚠ row count mismatches:');
      for (const m of mismatches) log(`    ${m.table}: source=${m.src} target=${m.dst}`);
    }

    log('');
    log('── Migration complete ──');
    return { ok: mismatches.length === 0, copied, srcCounts, mismatches, truncated, dryRun };
  } finally {
    srcClient.release();
    dstClient.release();
    await srcPool.end();
    await dstPool.end();
  }
}
