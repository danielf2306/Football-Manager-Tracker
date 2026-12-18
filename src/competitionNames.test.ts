import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { COMPETITION_NAME_MAP } from './competitionNames';
import { ALL_KNOWN_COMPETITIONS, CUP_COMPETITIONS, LEAGUE_FORMATS } from './leagues';
import { EURO_SUMMER_QUALIFIER_MAP } from './competitionRules';

// The in-game plugin (plugin/FMMatchData) files competitions the app's way
// from this file, embedded in its DLL.
const FILE = join(__dirname, '..', 'plugin/FMMatchData/Data/competitions.json');

describe('the plugin\'s competitions.json', () => {
  it('matches the app\'s names, cups and summer qualifier rule', () => {
    const expected = {
      names: COMPETITION_NAME_MAP,
      cups: [...CUP_COMPETITIONS].sort(),
      summerQualifiers: EURO_SUMMER_QUALIFIER_MAP,
      known: [...new Set([...ALL_KNOWN_COMPETITIONS, ...Object.keys(LEAGUE_FORMATS)])].sort(),
    };
    if (process.env.UPDATE_GOLDEN === '1') writeFileSync(FILE, JSON.stringify(expected, null, 1) + '\n');
    expect(existsSync(FILE), 'UPDATE_GOLDEN=1 npx vitest run src/competitionNames.test.ts').toBe(true);
    expect(JSON.parse(readFileSync(FILE, 'utf8'))).toEqual(expected);
  });
});
