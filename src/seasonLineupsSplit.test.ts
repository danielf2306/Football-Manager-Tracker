import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/* ──────────────────────────────────────────────────────────────────────────
   matches[].player_stats — the full XI repeated for every match — used to
   ride along in /api/seasons/:id/stats, where it grew past everything else
   in the payload as a season filled up. It comes from
   GET /api/seasons/:id/lineups now, and SaveScope merges it back on.

   So the same row shape is built in two places, and the failure mode is
   them DRIFTING: someone adds a field to the embedded copy (still reachable
   via ?include=lineups) and the split endpoint keeps serving the old shape,
   so the Stats tab silently loses a column that the single-request path
   still has. Neither route tested alone would catch that.
   ────────────────────────────────────────────────────────────────────── */

const server = readFileSync(join(__dirname, '..', 'server.ts'), 'utf8');

/** The keys of the object literal that starts at `marker`. */
function literalKeys(marker: string): string[] {
  const at = server.indexOf(marker);
  expect(at, `could not find ${marker} in server.ts`).toBeGreaterThan(-1);
  const open = server.indexOf('{', at);
  let depth = 0;
  let end = open;
  for (let i = open; i < server.length; i++) {
    if (server[i] === '{') depth++;
    else if (server[i] === '}') {
      depth--;
      if (depth === 0) { end = i; break; }
    }
  }
  return [...server.slice(open, end).matchAll(/^\s*([a-z_][a-z0-9_]*):/gim)].map((m) => m[1]).sort();
}

describe('the season stats / lineups split stays in sync', () => {
  const embedded = literalKeys('const player_stats = (mpsByMatch.get(match.id) ?? []).map');
  const split = literalKeys('(lineups[r.match_id] ??= []).push');

  it('reads a real field list from both places', () => {
    expect(embedded.length).toBeGreaterThanOrEqual(7);
    expect(split.length).toBeGreaterThanOrEqual(7);
  });

  it('serves the identical row shape from both paths', () => {
    expect(split).toEqual(embedded);
  });
});

describe('the split actually splits', () => {
  it('omits player_stats from the default stats payload', () => {
    expect(server).toContain('? { ...match, scorers, motm, player_stats, goal_events, opposition_goal_events }');
    expect(server).toContain(': { ...match, scorers, motm, goal_events, opposition_goal_events }');
  });

  it('keeps goal_events and scorers in it — the Dashboard match cards need them', () => {
    // Both branches carry them (and their scorers, for the match timeline);
    // only player_stats is conditional.
    const ternary = server.slice(server.indexOf('return wantLineups'), server.indexOf('return wantLineups') + 240);
    expect(ternary.match(/[^_]goal_events/g) ?? []).toHaveLength(2);
    expect(ternary.match(/opposition_goal_events/g) ?? []).toHaveLength(2);
    expect(ternary.match(/scorers/g) ?? []).toHaveLength(2);
  });

  it('still honours ?include=lineups for the single-request shape', () => {
    expect(server).toContain(".includes('lineups')");
  });

  it('exposes the split endpoint', () => {
    expect(server).toContain("app.get('/api/seasons/:id/lineups'");
  });
});
