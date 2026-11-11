import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { REAL_H2H_SEED } from './realH2hSeed';

// The standalone in-game plugin (plugin/FMMatchData) ships the researched
// records inside its DLL (Data/realworld.json). Regenerate it whenever the
// seed changes:
//   npx tsx -e "import('./src/realH2hSeed.ts').then(m => require('fs').writeFileSync('plugin/FMMatchData/Data/realworld.json', JSON.stringify(m.REAL_H2H_SEED, null, 1) + '\n'))"
describe('plugin/FMMatchData/Data/realworld.json', () => {
  it('is the same as src/realH2hSeed.ts', () => {
    const json = JSON.parse(readFileSync(new URL('../plugin/FMMatchData/Data/realworld.json', import.meta.url), 'utf8'));
    expect(json).toEqual(REAL_H2H_SEED);
  });
});
