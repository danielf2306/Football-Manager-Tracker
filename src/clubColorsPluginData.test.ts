import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { clubColorTable, clubBrandColors } from './v2/lib/clubColor';

// The in-game plugin (plugin/FMMatchData) paints each club in the colour the
// app does, from this file, embedded in its DLL (Core/ClubColors.cs ports the
// lookup — its tests pin the samples below).
const FILE = join(__dirname, '..', 'plugin/FMMatchData/Data/clubcolors.json');

describe('the plugin\'s clubcolors.json', () => {
  it('holds the app\'s club colour registries', () => {
    const expected = clubColorTable();
    if (process.env.UPDATE_GOLDEN === '1') writeFileSync(FILE, JSON.stringify(expected, null, 1) + '\n');
    expect(existsSync(FILE), 'UPDATE_GOLDEN=1 npx vitest run src/clubColorsPluginData.test.ts').toBe(true);
    expect(JSON.parse(readFileSync(FILE, 'utf8'))).toEqual(expected);
  });

  // The same names in plugin/FMMatchData.Tests/ClubColorTests.cs.
  it.each([
    ['Maccabi Haifa', '#179244', '#FFFFFF'],
    ['Man Utd', '#DA291C', '#FFFFFF'],
    ['Charlton Athletic', '#D4021D', '#FFFFFF'],
    ['Maccabi Tel-Aviv', '#FFE500', '#005BAC'],
    ['Beitar Jerusalem', '#FCD200', '#000000'],
    ['Juventus', '#000000', '#FFFFFF'],
    ['Nowhere United Rovers', null, null],
  ])('%s', (name, primary, secondary) => {
    const c = clubBrandColors(name);
    expect(c?.primary ?? null).toBe(primary);
    expect(c?.secondary ?? null).toBe(secondary);
  });
});
