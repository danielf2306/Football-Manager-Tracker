import { describe, it, expect } from 'vitest';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { SCREEN_LINE_FILTER } from './pluginScreens';
import { buildGolden, fixtureNames, GOLDEN_DIR } from './pluginScreensGolden';

// The in-game plugin (plugin/FMMatchData) reads FM's screens with a C# port of
// pluginScreens.ts; these files are what the TypeScript gives, and its tests
// must give the same.
describe('C# screen parser golden files', () => {
  const update = process.env.UPDATE_GOLDEN === '1';
  if (update) mkdirSync(GOLDEN_DIR, { recursive: true });

  for (const name of fixtureNames()) {
    it(`${name} is up to date`, () => {
      const file = join(GOLDEN_DIR, `${name}.json`);
      const golden = buildGolden(name);
      if (update) writeFileSync(file, JSON.stringify(golden, null, 1) + '\n');
      expect(existsSync(file), `${file} missing — UPDATE_GOLDEN=1 npx vitest run src/pluginScreensGolden.test.ts`).toBe(true);
      expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(golden);
    });
  }

  it('the C# line filter is the same as SCREEN_LINE_FILTER', () => {
    const cs = readFileSync(join(__dirname, '..', 'plugin/FMMatchData/Core/Screens/Bindings.cs'), 'utf8');
    const pattern = cs.match(/LineFilterPattern =\s*@"([^"]+)"/)?.[1];
    expect(pattern).toBe(SCREEN_LINE_FILTER.source.replace(/\\\//g, '/'));
  });
});
