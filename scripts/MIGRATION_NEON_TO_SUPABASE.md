# Neon → Supabase migration guide

Step-by-step for moving the FM-Tracker Postgres database from Neon to
Supabase. The actual data copy is one Node command (`migrate_neon_to_supabase.ts`);
most of the work is on the two providers' dashboards.

**Downtime**: ~2-3 minutes while Render redeploys with the new URL.

---

## 0. Prerequisites

- Neon compute is UP (either not over the free quota, or on Launch Plan).
- Node.js installed locally (`node --version` prints something).
- `npm install` has been run in this repo (`pg` and `tsx` need to be available).

---

## 1. Export the current Neon connection string

1. Go to **console.neon.tech** → your project → **Connect** (top-left green button).
2. Pick **Connection pooler** (NOT direct — pooler scales better).
3. Copy the full string. Looks like:
   ```
   postgresql://user:password@ep-xxx-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require
   ```
4. Save it as `NEON_URL=` in your terminal (don't commit).

---

## 2. Create the Supabase project

1. Go to **supabase.com** → **Sign in** (Google / GitHub login works).
2. Click **New project**.
3. Fill in:
   - **Project name**: `fm-tracker`
   - **Database password**: pick a strong one and SAVE IT (you can't recover it).
   - **Region**: `US East` (closest to Render's default region)
   - **Plan**: Free
4. Wait ~2 minutes while Supabase provisions.
5. Once ready, go to **Project Settings** → **Database** → **Connection string** → **Transaction** mode.
6. Copy the string. Looks like:
   ```
   postgresql://postgres.xxxxx:password@aws-0-us-east-1.pooler.supabase.com:6543/postgres
   ```
7. Save it as `SUPABASE_URL=` in your terminal.

---

## 3. Run the migration script (dry-run first)

```bash
SOURCE_DATABASE_URL="$NEON_URL" \
TARGET_DATABASE_URL="$SUPABASE_URL" \
npx tsx scripts/migrate_neon_to_supabase.ts --dry-run
```

You should see:
- `[1/5] Initialising target schema…` — creates every table on Supabase
- `[2/5] Checking target state…` — confirms Supabase is empty
- `[3/5] Counting source rows…` — reads row counts from Neon
- `[4/5] Copying tables…` — lists what WOULD be copied (dry-run skips writes)

If this prints with no errors, you're good.

---

## 4. Run for real

```bash
SOURCE_DATABASE_URL="$NEON_URL" \
TARGET_DATABASE_URL="$SUPABASE_URL" \
npx tsx scripts/migrate_neon_to_supabase.ts
```

Watch for the final verification block — every table should print `✓ copied/source` with the counts matching. If something mismatches, the script lists it under `row count mismatches` at the end.

For a database of ~200 MB this takes 1-3 minutes.

---

## 5. Switch Render over

1. Go to **render.com** → your service → **Environment** tab.
2. Find `DATABASE_URL` and click the pencil.
3. Replace with the `SUPABASE_URL` from step 2.6.
4. Click **Save Changes** — Render will automatically redeploy. Takes ~2 minutes.

---

## 6. Verify the app works

1. Open the app on your phone.
2. Confirm:
   - Saves list loads with the right saves
   - A save opens with its seasons/matches
   - A match opens with its players
   - Push history loads (even if empty)
3. If anything is missing, check the Render logs for errors.

---

## 7. Cancel the Neon Launch Plan

Once the app is confirmed working on Supabase:

1. **console.neon.tech** → **Settings** → **Billing**.
2. Downgrade back to **Free Plan**.
3. (Optional) Delete the Neon project to free up the free-tier slot.

You'll be charged a prorated amount for the Launch Plan days you used — a few shekels at most if you did this within 1-2 days.

---

## Rollback

If something goes wrong after switching Render:

1. Change `DATABASE_URL` on Render back to the Neon URL.
2. Save → Render redeploys.
3. App is back on Neon (as long as the Launch Plan is still active).

The migration doesn't delete anything from Neon, so this is always safe.

---

## Troubleshooting

**"column X does not exist on target"**: Supabase schema is out of date. The script runs `initPgDb()` which should keep schemas in sync, but if a column was added in `src/db.ts` after this guide was written, pull latest `main` and re-run.

**"too many connections"**: Supabase Free limits connections to ~60. The script uses one connection per side; this shouldn't hit the limit. If it does, close other DB clients (pgAdmin / TablePlus / Dbeaver) and retry.

**"relation already exists"**: Target wasn't empty. Pass `--force` to TRUNCATE every table before copying. **This deletes everything on the target — only use when you're sure.**

**Rows mismatch after copy**: Open the Supabase SQL editor and run `SELECT COUNT(*) FROM <table>` on the mismatched table. If the number is non-zero but wrong, the source may have been actively written to during copy; re-run with `--force`.
