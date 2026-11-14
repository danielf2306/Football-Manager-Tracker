import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { LEAGUE_FORMATS } from './leagues';

// The in-game plugin (plugin/FMMatchData) marks a league table's places —
// title, Europe, relegation — from this file, embedded in its DLL
// (Core/LeagueZones.cs): every league's defaultRules, place → label.
const FILE = join(__dirname, '..', 'plugin/FMMatchData/Data/leaguerules.json');

describe("the plugin's leaguerules.json", () => {
  it("holds the app's per-place league rules", () => {
    const expected: Record<string, Record<string, string>> = {};
    for (const f of Object.values(LEAGUE_FORMATS)) {
      expected[f.league] = Object.fromEntries(Object.entries(f.defaultRules).map(([place, label]) => [String(place), label]));
    }
    if (process.env.UPDATE_GOLDEN === '1') writeFileSync(FILE, JSON.stringify(expected, null, 1) + '\n');
    expect(existsSync(FILE), 'UPDATE_GOLDEN=1 npx vitest run src/leagueRulesPluginData.test.ts').toBe(true);
    expect(JSON.parse(readFileSync(FILE, 'utf8'))).toEqual(expected);
  });
});
