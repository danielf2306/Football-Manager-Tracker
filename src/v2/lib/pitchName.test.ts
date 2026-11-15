import { describe, it, expect } from 'vitest';
import { pitchName } from './pitchName';

describe('pitchName', () => {
  it.each([
    ['Idan Toklomati', 'Toklomati'],
    ['Sagiv Jehezkel', 'Jehezkel'],
    ['Pedro Brazão', 'Brazão'],
    ['Cédric Don', 'Don'],
    ['Tsunami', 'Tsunami'],
    ['Virgil van Dijk', 'van Dijk'],
    ['Kevin De Bruyne', 'De Bruyne'],
    ['Giovani dos Santos', 'dos Santos'],
    ['Ayi Silva Kangani Sucpa', 'Sucpa'],
    ['De Paul', 'Paul'],          // two words: the first is the given name
    ['  Omri   Glazer ', 'Glazer'],
    ['', ''],
    [null, ''],
  ])('%s → %s', (name, out) => expect(pitchName(name)).toBe(out));
});
