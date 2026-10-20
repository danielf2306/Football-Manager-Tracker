#!/usr/bin/env tsx
/* ──────────────────────────────────────────────────────────────────────────
   migrate_neon_to_supabase.ts — CLI wrapper around runPgMigration().

   Usage:
     SOURCE_DATABASE_URL="postgresql://user:pass@ep-xxx.neon.tech/neondb?sslmode=require" \
     TARGET_DATABASE_URL="postgresql://postgres:pass@db.xxx.supabase.co:5432/postgres" \
     npx tsx scripts/migrate_neon_to_supabase.ts

   Flags:
     --force    TRUNCATE every non-empty target table before copying
     --dry-run  Print the plan without writing

   For the actual migration logic, see src/pgMigration.ts.
   ────────────────────────────────────────────────────────────────────── */

import { runPgMigration } from '../src/pgMigration.ts';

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

const result = await runPgMigration({
  sourceUrl: SOURCE_URL,
  targetUrl: TARGET_URL,
  force: FORCE,
  dryRun: DRY_RUN,
  onLog: (line) => console.log(line),
});

if (!result.ok) {
  console.error('');
  console.error('Migration did not complete cleanly.');
  process.exit(2);
}

console.log('');
console.log('Next steps:');
console.log('  1. Update DATABASE_URL on Render to the TARGET_DATABASE_URL above');
console.log('  2. Trigger a redeploy on Render');
console.log('  3. Open the app and confirm saves/matches/players appear');
console.log('  4. Cancel the Neon Launch Plan (back to Free, no charge next month)');
