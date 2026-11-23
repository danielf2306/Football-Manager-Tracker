/* ──────────────────────────────────────────────────────────────────────────
   pluginScreensGolden — what src/pluginScreens.ts makes of every real screen
   in src/__fixtures__/plugin-screens, written as JSON for the C# port in
   plugin/FMMatchData (Core/Screens), which reads FM's screens inside the game
   with no server. plugin/FMMatchData.Tests parses the same fixtures and must
   give the same JSON, so the in-game plugin and the app read a report alike.

   src/pluginScreensGolden.test.ts fails when the files are out of date;
   UPDATE_GOLDEN=1 npx vitest run src/pluginScreensGolden.test.ts rewrites
   them (then port the change to C# until `dotnet test` passes).
   ────────────────────────────────────────────────────────────────────── */

import { readFileSync, readdirSync } from 'fs';
import { gunzipSync } from 'zlib';
import { join } from 'path';
import {
  parseBindingLines,
  parseMatchReport,
  reportToMatch,
  reportMinutes,
  reportMatchLength,
  parsePlayerMatchStats,
  statsScreenMinutes,
  parseLeagueTables,
  parseKnockoutRound,
  parseSchedule,
  parseSquad,
  parseTransferHistory,
} from './pluginScreens';
import { knockoutScreenRound } from './knockoutScreen';
import { normalizePluginBracket } from './knockoutBracket';
import { COMPETITION_NAME_MAP } from './competitionNames';

export const FIXTURE_DIR = join(__dirname, '__fixtures__/plugin-screens');
export const GOLDEN_DIR = join(__dirname, '..', 'plugin/FMMatchData.Tests/golden');

/** The match row's scalar stat columns — the C# keeps them in fm_team_stats.us only. */
const SCALAR_COLUMNS = [
  'possession', 'xg', 'oppda', 'pass_accuracy', 'shots_on_target', 'total_shots', 'corners', 'fouls',
  'crosses_completed', 'crosses_total', 'clear_cut_chances', 'woodwork', 'final_third_passes', 'offsides',
];

export function fixtureNames(): string[] {
  return readdirSync(FIXTURE_DIR).filter((f) => f.endsWith('.txt.gz')).map((f) => f.replace(/\.txt\.gz$/, '')).sort();
}

export function buildGolden(name: string): unknown {
  const lines = parseBindingLines(gunzipSync(readFileSync(join(FIXTURE_DIR, `${name}.txt.gz`))).toString('utf8'));
  const report = parseMatchReport(lines);
  const side = (s: 'home' | 'away') => {
    const m = reportToMatch(report!, s);
    for (const k of SCALAR_COLUMNS) delete m[k];
    return m;
  };
  const stats = parsePlayerMatchStats(lines);
  const knockout = parseKnockoutRound(lines);
  const round = knockout ? knockoutScreenRound(knockout, (n) => COMPETITION_NAME_MAP[n] || n) : null;
  return JSON.parse(JSON.stringify({
    report,
    home: report ? side('home') : null,
    away: report ? side('away') : null,
    minutes: report ? report.players.map((p) => reportMinutes(p, reportMatchLength(report))) : null,
    playerStats: stats,
    playerStatsMinutes: stats ? Object.fromEntries(statsScreenMinutes(stats)) : null,
    tables: parseLeagueTables(lines),
    knockout,
    knockoutRound: round,
    bracket: round && 'ties' in round ? normalizePluginBracket({ competition: round.competition, ties: round.ties }) : null,
    squad: parseSquad(lines),
    transfers: parseTransferHistory(lines),
    schedule: parseSchedule(lines),
  }));
}
