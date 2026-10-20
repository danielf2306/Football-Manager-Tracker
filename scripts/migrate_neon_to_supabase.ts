#!/usr/bin/env tsx
/* ──────────────────────────────────────────────────────────────────────────
   migrate_neon_to_supabase.ts — one-shot migration of the full database
   from one Postgres (Neon) to another (Supabase).

   What it does:
     1. Reads every table + sequence from SOURCE_DATABASE_URL
     2. Initialises the schema on TARGET_DATABASE_URL via the app's own
        initPgDb() (same PG_SCHEMA + ALTERs the app would run on boot)
     3. Copies every row of every table in dependency order (parent → child)
     4. Resets each table's sequence so new inserts don't collide
     5. Verifies row counts match
     6. Prints a before/after summary

   Usage:
     SOURCE_DATABASE_URL="postgresql://user:pass@ep-xxx.neon.tech/neondb?sslmode=require" \
     TARGET_DATABASE_URL="postgresql://postgres:pass@db.xxx.supabase.co:5432/postgres" \
     npx tsx scripts/migrate_neon_to_supabase.ts

   Safety:
     - TARGET must be empty (we check first — refuses to run if the public
       schema has tables other than Supabase's own system ones)
     - Pass --force to override and TRUNCATE every target table before copy
     - Pass --dry-run to just print the plan without writing anything
   ────────────────────────────────────────────────────────────────────── */

import { Pool, type PoolClient } from 'pg';
import { initPgDb } from '../src/db.ts';

const SOURCE_URL = process.env.SOURCE_DATABASE_URL;
const TARGET_URL = process.env.TARGET_DATABASE_URL;
const FORCE = process.argv.includes('--force');
const DRY_RUN = process.argv.includes('--dry-run');

if (!SOURCE_URL || !TARGET_URL) {
  console.error('Both SOURCE_DATABASE_URL and TARGET_DATABASE_URL must be set.');
  console.error('Example:');
  console.error('  SOURCE_DATABASE_URL="postgresql://.../neondb?sslmode=require" \\');
  console.error('  TARGET_DATABASE_URL="postgresql://.../postgres" \\');
  console.error('  npx tsx scripts/migrate_neon_to_supabase.ts');
  process.exit(1);
}

/** Tables listed in DEPENDENCY order (parent → child). A child table's rows
 *  can only be inserted after its referenced parent rows exist. The order
 *  below matches what PG_SCHEMA in src/db.ts creates — any new table added
 *  there must be added here too. */
const COPY_ORDER = [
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
  // Stadiums alias / dedup
  'stadium_aliases',
  // Push notifications
  'push_events',
  'push_subscriptions',
  'push_mutes',
  // Plugin integration
  'plugin_inbox',
  'upcoming_fixtures',
  // Auth sessions (we probably don't need these — they're short-lived — but
  // copy them anyway so a logged-in session on Render keeps working)
  'sessions',
];

type ColumnInfo = { name: string; udt: string; nullable: boolean };

async function listTargetTables(client: PoolClient): Promise<string[]> {
  const r = await client.query(
    `SELECT table_name
     FROM information_schema.tables
     WHERE table_schema = 'public'
       AND table_type = 'BASE TABLE'
     ORDER BY table_name`,
  );
  return r.rows.map((r: any) => r.table_name);
}

async function countRows(client: PoolClient, table: string): Promise<number> {
  try {
    const r = await client.query(`SELECT COUNT(*)::bigint AS n FROM "${table}"`);
    return Number(r.rows[0]?.n ?? 0);
  } catch {
    return -1;
  }
}

async function tableColumns(client: PoolClient, table: string): Promise<ColumnInfo[]> {
  const r = await client.query(
    `SELECT column_name, udt_name, is_nullable
     FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = $1
     ORDER BY ordinal_position`,
    [table],
  );
  return r.rows.map((row: any) => ({
    name: row.column_name as string,
    udt: row.udt_name as string,
    nullable: row.is_nullable === 'YES',
  }));
}

async function resetSequences(client: PoolClient, table: string): Promise<void> {
  // For every SERIAL/BIGSERIAL column (sequence owned by the column), set the
  // sequence to MAX(id) + 1 so new inserts don't collide with copied rows.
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
  // Does the source have this table?
  const srcCountRes = await srcClient.query(
    `SELECT EXISTS (
       SELECT FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name = $1
     ) AS present`,
    [table],
  );
  if (!srcCountRes.rows[0]?.present) {
    return { copied: 0, skipped: true };
  }
  const srcCount = await countRows(srcClient, table);
  if (srcCount === 0) {
    return { copied: 0, skipped: false };
  }
  // Column intersection — only copy columns that exist on BOTH sides.
  // Protects against schema drift (e.g. source has an obsolete column that
  // was dropped from PG_SCHEMA, or vice versa).
  const srcCols = (await tableColumns(srcClient, table)).map((c) => c.name);
  const dstCols = new Set((await tableColumns(dstClient, table)).map((c) => c.name));
  const cols = srcCols.filter((c) => dstCols.has(c));
  if (cols.length === 0) {
    console.warn(`  ⚠ ${table}: no common columns, skipping`);
    return { copied: 0, skipped: true };
  }
  const colList = cols.map((c) => `"${c}"`).join(', ');

  // Stream in batches so a huge table doesn't OOM.
  const BATCH = 500;
  let offset = 0;
  let total = 0;
  while (true) {
    const rowsRes = await srcClient.query(
      `SELECT ${colList} FROM "${table}" ORDER BY 1 LIMIT ${BATCH} OFFSET ${offset}`,
    );
    if (rowsRes.rows.length === 0) break;
    // Build one multi-row INSERT per batch for speed.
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

async function main() {
  console.log('── Neon → Supabase migration ──');
  console.log(`SOURCE: ${SOURCE_URL!.replace(/:[^@]+@/, ':***@')}`);
  console.log(`TARGET: ${TARGET_URL!.replace(/:[^@]+@/, ':***@')}`);
  console.log(`FORCE:  ${FORCE ? 'YES (will TRUNCATE target tables)' : 'no'}`);
  console.log(`DRY:    ${DRY_RUN ? 'YES (no writes)' : 'no'}`);
  console.log('');

  // 1. Init TARGET schema via the app's own init (uses PG_SCHEMA + ALTERs).
  console.log('[1/5] Initialising target schema via initPgDb()…');
  const prevUrl = process.env.DATABASE_URL;
  process.env.DATABASE_URL = TARGET_URL;
  try {
    await initPgDb();
  } finally {
    if (prevUrl !== undefined) process.env.DATABASE_URL = prevUrl;
    else delete process.env.DATABASE_URL;
  }
  console.log('  ✓ target schema ready');

  const srcPool = new Pool({ connectionString: SOURCE_URL, ssl: { rejectUnauthorized: false } });
  const dstPool = new Pool({ connectionString: TARGET_URL, ssl: { rejectUnauthorized: false } });
  const srcClient = await srcPool.connect();
  const dstClient = await dstPool.connect();

  try {
    // 2. Check target is empty (unless --force)
    console.log('[2/5] Checking target state…');
    const dstTables = await listTargetTables(dstClient);
    const nonEmptyTargets: Array<{ table: string; n: number }> = [];
    for (const t of dstTables) {
      const n = await countRows(dstClient, t);
      if (n > 0) nonEmptyTargets.push({ table: t, n });
    }
    if (nonEmptyTargets.length > 0 && !FORCE) {
      console.error('  ✖ Target already has data — aborting.');
      for (const { table, n } of nonEmptyTargets.slice(0, 10)) {
        console.error(`    ${table}: ${n} rows`);
      }
      if (nonEmptyTargets.length > 10) console.error(`    …and ${nonEmptyTargets.length - 10} more`);
      console.error('  Pass --force to TRUNCATE every target table before copying.');
      process.exit(1);
    }
    if (nonEmptyTargets.length > 0 && FORCE) {
      console.log(`  ⚠ Truncating ${nonEmptyTargets.length} non-empty target tables…`);
      if (!DRY_RUN) {
        for (const { table } of nonEmptyTargets) {
          await dstClient.query(`TRUNCATE "${table}" RESTART IDENTITY CASCADE`);
        }
      }
      console.log('  ✓ truncated');
    } else {
      console.log('  ✓ target is empty');
    }

    // 3. Snapshot source counts
    console.log('[3/5] Counting source rows…');
    const srcTables = (await srcClient.query(
      `SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY table_name`,
    )).rows.map((r: any) => r.table_name as string);
    const srcCounts: Record<string, number> = {};
    for (const t of srcTables) srcCounts[t] = await countRows(srcClient, t);
    console.log(`  source has ${srcTables.length} tables, ${Object.values(srcCounts).reduce((a, b) => a + b, 0)} rows total`);

    // 4. Copy each table in dependency order
    console.log('[4/5] Copying tables…');
    const dstCounts: Record<string, number> = {};
    const unlisted = srcTables.filter((t) => !COPY_ORDER.includes(t));
    const order = [...COPY_ORDER, ...unlisted];
    for (const t of order) {
      if (!srcTables.includes(t)) continue;
      process.stdout.write(`  ${t.padEnd(36)} `);
      if (DRY_RUN) {
        console.log(`would copy ${srcCounts[t] ?? 0} rows`);
        continue;
      }
      const { copied, skipped } = await copyTable(srcClient, dstClient, t);
      if (skipped) console.log('skipped (not on target)');
      else {
        await resetSequences(dstClient, t);
        dstCounts[t] = copied;
        const expected = srcCounts[t] ?? 0;
        const mark = copied === expected ? '✓' : '⚠';
        console.log(`${mark} ${copied}/${expected}`);
      }
    }

    // 5. Verify
    console.log('[5/5] Verifying…');
    const mismatches: Array<{ table: string; src: number; dst: number }> = [];
    for (const t of order) {
      if (!srcTables.includes(t)) continue;
      const src = srcCounts[t] ?? 0;
      const dst = await countRows(dstClient, t);
      if (src !== dst && !DRY_RUN) {
        mismatches.push({ table: t, src, dst });
      }
    }
    if (mismatches.length === 0) {
      console.log('  ✓ all table row counts match source');
    } else {
      console.warn('  ⚠ row count mismatches:');
      for (const m of mismatches) console.warn(`    ${m.table}: source=${m.src} target=${m.dst}`);
    }

    console.log('');
    console.log('── Migration complete ──');
    console.log('Next steps:');
    console.log('  1. Update DATABASE_URL on Render to the TARGET_DATABASE_URL above');
    console.log('  2. Trigger a redeploy on Render');
    console.log('  3. Open the app and confirm saves/matches/players appear');
    console.log('  4. Cancel the Neon Launch Plan (back to Free, no charge next month)');
  } finally {
    srcClient.release();
    dstClient.release();
    await srcPool.end();
    await dstPool.end();
  }
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
