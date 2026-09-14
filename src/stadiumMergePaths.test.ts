import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/* ──────────────────────────────────────────────────────────────────────────
   There are two ways to merge a stadium: the duplicates report
   (/api/stadiums/merge) and the Settings data tool (/api/stadium-merge).

   The Settings one predates the duplicate scan and only rewrote
   matches.stadium — it never recorded the retired name. A stadium merged
   there stayed merged only until the OCR read the old name again, and then
   quietly came back, which is exactly the problem the alias exists to stop.

   They share an implementation now. These are structural tests over
   server.ts because the failure mode is the two paths DRIFTING, which no
   test of either one alone would catch.
   ────────────────────────────────────────────────────────────────────── */

const server = readFileSync(join(__dirname, '..', 'server.ts'), 'utf8');

describe('both stadium-merge paths share one implementation', () => {
  it('rewrites matches.stadium in exactly one place', () => {
    const rewrites = server.match(/UPDATE matches SET stadium = \? WHERE stadium = \?/g) ?? [];
    expect(rewrites).toHaveLength(1);
  });

  it('puts that rewrite inside the shared helper', () => {
    const helper = server.indexOf('async function mergeStadiumNames(');
    expect(helper).toBeGreaterThan(-1);
    const rewrite = server.indexOf('UPDATE matches SET stadium = ? WHERE stadium = ?');
    // The rewrite must come after the helper opens, not in a route above it.
    expect(rewrite).toBeGreaterThan(helper);
  });

  it('routes both endpoints through the helper', () => {
    const calls = server.match(/await mergeStadiumNames\(/g) ?? [];
    expect(calls.length).toBeGreaterThanOrEqual(2);
  });

  it('keeps the Settings tool response field it reads', () => {
    // src/v2/views/SettingsSheet.tsx reads `matchesUpdated`.
    expect(server).toContain('matchesUpdated');
  });

  it('records the retired name inside the shared helper', () => {
    const helper = server.slice(server.indexOf('async function mergeStadiumNames('));
    const body = helper.slice(0, helper.indexOf('\n}\n'));
    expect(body).toContain('stadium_aliases');
    expect(body).toContain('loadStadiumAliases');
  });
});
