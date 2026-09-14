import { describe, it, expect } from 'vitest';
import { normalizeStadium } from './stadiumNames';

/* ──────────────────────────────────────────────────────────────────────────
   The invariants server.ts's stadium_aliases table relies on.

   The table answers one question at ingest: "has the user merged this name
   away, and into what?" Reads key on normalizeStadium(), so writes must key
   on it too — otherwise two rows differing only in spacing or punctuation
   can sit there pointing at DIFFERENT survivors, and which one wins comes
   down to row order.
   ────────────────────────────────────────────────────────────────────── */

/** The lookup server.ts performs, in miniature. */
function resolve(aliases: Array<[string, string]>, ocrRead: string): string {
  const map = new Map(
    aliases
      .map(([alias, canonical]) => [normalizeStadium(alias), canonical] as const)
      .filter(([key]) => key.length > 0),
  );
  const key = normalizeStadium(ocrRead.trim());
  return (key && map.get(key)) || ocrRead.trim();
}

describe('alias resolution is direction-faithful', () => {
  // Merging A into B and merging B into A are both legitimate choices; the
  // table records whichever the user picked.
  it('resolves towards the survivor the user kept', () => {
    const keptHaifa: Array<[string, string]> = [['Sammy Ofer Stadium', 'Haifa International Stadium']];
    expect(resolve(keptHaifa, 'SAMMY OFER STADIUM')).toBe('Haifa International Stadium');

    const keptSammy: Array<[string, string]> = [['Haifa International Stadium', 'Sammy Ofer Stadium']];
    expect(resolve(keptSammy, 'HAIFA INTERNATIONAL STADIUM')).toBe('Sammy Ofer Stadium');
  });

  it('folds every OCR variant of the retired name', () => {
    const aliases: Array<[string, string]> = [['Sammy Ofer Stadium', 'Haifa International Stadium']];
    for (const read of [
      'SAMMY OFER STADIUM',
      'sammy ofer stadium',
      'Sammy  Ofer  Stadium',
      '  Sammy Ofer Stadium  ',
      'Sammy Ofer Stadium.',
      'Sámmy Ófer Stadium',
    ]) {
      expect(resolve(aliases, read)).toBe('Haifa International Stadium');
    }
  });

  it('leaves a name nobody merged exactly as it was read', () => {
    const aliases: Array<[string, string]> = [['Sammy Ofer Stadium', 'Haifa International Stadium']];
    expect(resolve(aliases, 'Anfield')).toBe('Anfield');
    // An extra word makes it a different name — a candidate for the scan to
    // raise, not something to fold away silently.
    expect(resolve(aliases, 'Estádio Sammy Ofer Stadium')).toBe('Estádio Sammy Ofer Stadium');
  });

  it('canonicalises a case variant of the survivor, which is load-bearing', () => {
    // matches.stadium groups on the exact string, so without this row a
    // lower-case reading would split off as its own ground again.
    const aliases: Array<[string, string]> = [['sammy ofer stadium', 'Sammy Ofer Stadium']];
    expect(resolve(aliases, 'sammy ofer stadium')).toBe('Sammy Ofer Stadium');
  });

  it('never chases a second hop, so a flipped pair cannot loop', () => {
    // A→B and B→A can coexist after a change of mind; resolution is one hop.
    const aliases: Array<[string, string]> = [['A Stadium', 'B Stadium'], ['B Stadium', 'A Stadium']];
    expect(resolve(aliases, 'A Stadium')).toBe('B Stadium');
    expect(resolve(aliases, 'B Stadium')).toBe('A Stadium');
  });

  it('ignores a punctuation-only alias rather than letting it swallow everything', () => {
    // normalizeStadium('---') is '', and an empty key would match every
    // name whose key is also empty.
    const aliases: Array<[string, string]> = [['---', 'Nonsense']];
    expect(resolve(aliases, 'Anfield')).toBe('Anfield');
    expect(resolve(aliases, '***')).toBe('***');
  });
});

describe('alias keys collapse the variants writes must dedupe on', () => {
  it('treats spacing variants as one key, so they cannot point at two targets', () => {
    expect(normalizeStadium('Sammy Ofer')).toBe(normalizeStadium('Sammy  Ofer'));
  });

  it('treats case and punctuation variants as one key', () => {
    expect(normalizeStadium('SAMMY OFER.')).toBe(normalizeStadium('sammy ofer'));
  });

  it('keeps genuinely different names on different keys', () => {
    expect(normalizeStadium('Sammy Ofer')).not.toBe(normalizeStadium('Sammy Ofer Park East'));
  });
});
