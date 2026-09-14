import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

/* ──────────────────────────────────────────────────────────────────────────
   /api/hall-of-fame is fetched on every app open (SaveScope needs it for
   shirt numbers). Three of its fields dominated that payload and nothing in
   the app read them:

     - milestones        replays every match_player_stats row the club has,
                         across every season, on every request
     - allPlayers        a full career row per player
     - goldenGeneration  birth-year cohorts, built alongside allPlayers

   They are behind ?include= now. The danger is the opposite of the one the
   change fixed: someone adds a consumer of hof.milestones, sees an empty
   array, and can't tell whether the club has no milestones or the request
   simply didn't ask. These tests make that fail loudly instead.
   ────────────────────────────────────────────────────────────────────── */

const root = join(__dirname, '..');
const server = readFileSync(join(root, 'server.ts'), 'utf8');

const GATED = ['milestones', 'allPlayers', 'goldenGeneration'] as const;

/** Every .ts/.tsx under src/, excluding tests. */
function sources(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) sources(p, out);
    else if (/\.tsx?$/.test(e) && !/\.test\.tsx?$/.test(e)) out.push(p);
  }
  return out;
}

describe('hall-of-fame heavy fields stay opt-in', () => {
  it('gates milestones behind the include flag', () => {
    expect(server).toContain('if (!wantMilestones || seasonIds.length === 0) return [];');
  });

  it('gates allPlayers and goldenGeneration behind the include flag', () => {
    expect(server).toContain("if (!wantAllPlayers) return { allPlayers: [], goldenGeneration: [] };");
  });

  it('still emits all three keys so the response shape never changes', () => {
    // The gated returns supply the empty values rather than dropping the keys.
    expect(server).toMatch(/return \{ allPlayers: \[\], goldenGeneration: \[\] \}/);
    expect(server).toMatch(/milestones: await \(async \(\) => \{/);
  });

  it('accepts "all" as well as the individual names', () => {
    expect(server).toContain("include.has('milestones') || include.has('all')");
    expect(server).toContain("include.has('allPlayers') || include.has('all')");
  });
});

describe('no frontend reads a gated field without asking for it', () => {
  const files = sources(join(root, 'src'));

  it('finds the app sources at all (guards against a silent empty sweep)', () => {
    expect(files.length).toBeGreaterThan(50);
  });

  // A consumer is a file that types the response as HofResponse — that is how
  // all four real consumers are written. It is a guard, not a proof: a file
  // that reads the endpoint without naming the type slips past. Keying on the
  // type is what keeps `milestones` out of it, which is also a section key in
  // Records/Statistics and a field on the unrelated player endpoint.
  const consumers = files.filter((f) => readFileSync(f, 'utf8').includes('HofResponse'));

  it('finds the known hall-of-fame consumers', () => {
    expect(consumers.length).toBeGreaterThanOrEqual(4);
  });

  for (const field of GATED) {
    it(`no hall-of-fame consumer reads .${field}`, () => {
      const offenders = consumers.filter((f) =>
        new RegExp(`\\.${field}\\b`).test(readFileSync(f, 'utf8'))
      );
      expect(
        offenders.map((f) => f.slice(root.length + 1)),
        `reads hof.${field}, which is empty unless the fetch passes ?include=${field}`
      ).toEqual([]);
    });
  }
});
