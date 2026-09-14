import { describe, it, expect } from 'vitest';
import {
  normalizeStadium,
  identityTokens,
  identityKey,
  editDistance,
  similarity,
  findStadiumDuplicates,
  clusterDuplicates,
  pairKey,
  type StadiumEntry,
  type HomeSpell,
} from './stadiumNames';

const spell = (over: Partial<HomeSpell> = {}): HomeSpell => ({
  club: 'Maccabi Haifa',
  saveId: 1,
  matches: 10,
  first: '2025-08-01',
  last: '2026-05-01',
  ...over,
});

const S = (name: string, over: Partial<StadiumEntry> = {}): StadiumEntry => ({
  name,
  matches: 10,
  homeMatches: 0,
  homeSpells: [],
  clubs: [],
  saveIds: [1],
  firstVisit: '2025-08-01',
  lastVisit: '2026-05-01',
  city: null,
  country: null,
  teamName: null,
  ...over,
});

describe('normalizeStadium', () => {
  it('lowercases, strips accents and collapses whitespace', () => {
    expect(normalizeStadium('  Estádio   Do  DRAGÃO ')).toBe('estadio do dragao');
  });

  it('strips punctuation', () => {
    expect(normalizeStadium("St. James' Park")).toBe('st james park');
  });

  it('survives an empty name', () => {
    expect(normalizeStadium('')).toBe('');
  });
});

describe('identityTokens', () => {
  it('drops venue-type words', () => {
    expect(identityTokens('Sammy Ofer Stadium')).toEqual(['sammy', 'ofer']);
    expect(identityTokens('Emirates Stadion')).toEqual(['emirates']);
  });

  it('keeps adjectives that carry identity', () => {
    // Dropping "international" or "city" would merge genuinely different grounds.
    expect(identityTokens('Haifa International Stadium')).toEqual(['haifa', 'international']);
    expect(identityTokens('Manchester City Stadium')).toEqual(['manchester', 'city']);
  });

  it('keeps a non-venue word like "the" rather than emptying the name', () => {
    expect(identityTokens('The Stadium')).toEqual(['the']);
  });

  it('falls back to the full name when EVERY token is a venue word', () => {
    // Stripping these would leave nothing to compare, so the row would
    // match every other empty-core row.
    expect(identityTokens('Stadium')).toEqual(['stadium']);
    expect(identityTokens('Arena Park')).toEqual(['arena', 'park']);
  });
});

describe('identityKey', () => {
  it('ignores token order and venue words', () => {
    expect(identityKey('Sammy Ofer Stadium')).toBe(identityKey('Ofer Sammy'));
  });

  it('keeps different grounds apart', () => {
    expect(identityKey('Sammy Ofer Stadium')).not.toBe(identityKey('Haifa International Stadium'));
  });
});

describe('editDistance / similarity', () => {
  it('measures single-character drift', () => {
    expect(editDistance('bloomfield', 'bloomfeld')).toBe(1);
    expect(similarity('bloomfield', 'bloomfeld')).toBeGreaterThan(0.85);
  });

  it('scores identical strings as 1', () => {
    expect(similarity('anfield', 'anfield')).toBe(1);
  });

  it('scores unrelated strings low', () => {
    expect(similarity('anfield', 'camp nou')).toBeLessThan(0.4);
  });
});

describe('findStadiumDuplicates — name signals', () => {
  it('pairs names that differ only by case and spacing', () => {
    const out = findStadiumDuplicates([S('Sammy Ofer Stadium'), S('sammy  ofer stadium')]);
    expect(out).toHaveLength(1);
    expect(out[0].reasons).toContain('identical-name');
    expect(out[0].confidence).toBe('high');
  });

  it('pairs a name with its "Stadium"-less form', () => {
    const out = findStadiumDuplicates([S('Sammy Ofer Stadium'), S('Sammy Ofer')]);
    expect(out[0].reasons).toContain('same-identity');
    expect(out[0].confidence).toBe('high');
  });

  it('pairs an OCR typo', () => {
    const out = findStadiumDuplicates([S('Bloomfield Stadium'), S('Bloomfeld Stadium')]);
    expect(out[0].reasons).toContain('near-spelling');
  });

  it('pairs when one name contains the other', () => {
    const out = findStadiumDuplicates([S('Allianz Arena'), S('Allianz Arena Munich')]);
    expect(out[0].reasons).toContain('contained-name');
  });

  it('leaves genuinely different grounds alone', () => {
    const out = findStadiumDuplicates([S('Anfield'), S('Camp Nou'), S('San Siro')]);
    expect(out).toHaveLength(0);
  });

  it('does not merge two grounds that differ by a meaningful adjective', () => {
    const out = findStadiumDuplicates([S('Manchester City Stadium'), S('Manchester Stadium')]);
    // "contained-name" is allowed to flag it, but never at high confidence
    // on the name alone — the user still decides.
    if (out.length > 0) expect(out[0].confidence).not.toBe('high');
  });
});

describe('findStadiumDuplicates — the co-location signal', () => {
  // The case that motivated all of this: same ground, two real names, zero
  // shared tokens. Only the behaviour signal can catch it.
  const sammy = S('Sammy Ofer Stadium', {
    homeMatches: 20,
    homeSpells: [spell({ first: '2025-08-01', last: '2026-05-01' })],
  });
  const haifa = S('Haifa International Stadium', {
    homeMatches: 14,
    homeSpells: [spell({ first: '2025-09-01', last: '2026-04-01' })],
  });

  it('pairs two grounds one club calls home, despite no shared words', () => {
    const out = findStadiumDuplicates([sammy, haifa]);
    expect(out).toHaveLength(1);
    expect(out[0].reasons).toEqual(['same-home-club']);
    expect(out[0].sharedHomeClubs).toEqual(['Maccabi Haifa']);
    expect(out[0].nameSimilarity).toBeLessThan(0.5);
  });

  it('reports overlapping home spells as evidence of one ground, two names', () => {
    const out = findStadiumDuplicates([sammy, haifa]);
    expect(out[0].homeSpellsOverlap).toBe(true);
  });

  it('reports sequential home spells, which look like a real relocation', () => {
    const oldGround = S('Kiryat Eliezer', {
      homeSpells: [spell({ first: '2020-08-01', last: '2021-05-01' })],
    });
    const newGround = S('Sammy Ofer Stadium', {
      homeSpells: [spell({ first: '2022-08-01', last: '2023-05-01' })],
    });
    const out = findStadiumDuplicates([oldGround, newGround]);
    expect(out[0].homeSpellsOverlap).toBe(false);
  });

  it('does not pair grounds whose home clubs differ', () => {
    const a = S('Anfield', { homeSpells: [spell({ club: 'Liverpool' })] });
    const b = S('Goodison Park', { homeSpells: [spell({ club: 'Everton' })] });
    expect(findStadiumDuplicates([a, b])).toHaveLength(0);
  });

  it('ignores away visits — only home matches imply a home ground', () => {
    const a = S('Anfield', { homeSpells: [spell({ club: 'Liverpool' })] });
    const b = S('Camp Nou', { homeSpells: [], clubs: ['Liverpool'] });
    expect(findStadiumDuplicates([a, b])).toHaveLength(0);
  });

  it('returns null overlap when a shared club has no usable dates', () => {
    const a = S('A', { homeSpells: [spell({ first: null, last: null })] });
    const b = S('B', { homeSpells: [spell({ first: null, last: null })] });
    expect(findStadiumDuplicates([a, b])[0].homeSpellsOverlap).toBeNull();
  });
});

describe('findStadiumDuplicates — confidence and ordering', () => {
  it('raises confidence when a name signal is corroborated by behaviour', () => {
    const a = S('Sammy Ofer', { homeSpells: [spell()] });
    const b = S('Samy Ofer', { homeSpells: [spell()] });
    const out = findStadiumDuplicates([a, b]);
    expect(out[0].reasons).toContain('same-home-club');
    expect(out[0].confidence).toBe('high');
  });

  it('pairs on shared club and city from the stadiums table', () => {
    const a = S('Ground One', { teamName: 'Maccabi Haifa', city: 'Haifa' });
    const b = S('Ground Two', { teamName: 'Maccabi Haifa', city: 'Haifa' });
    const out = findStadiumDuplicates([a, b]);
    expect(out[0].reasons).toContain('same-club-and-city');
  });

  it('sorts the most certain pairs first', () => {
    const out = findStadiumDuplicates([
      S('Alpha One', { homeSpells: [spell({ club: 'X' })] }),
      S('Beta Two', { homeSpells: [spell({ club: 'X' })] }),
      S('Anfield'),
      S('anfield'),
    ]);
    expect(out[0].confidence).toBe('high');
    expect(out[0].a.name.toLowerCase()).toBe('anfield');
  });

  it('never pairs a ground with itself and never repeats a pair', () => {
    const out = findStadiumDuplicates([S('Anfield'), S('ANFIELD'), S('anfield ')]);
    expect(out).toHaveLength(3); // 3 choose 2, each once
    for (const c of out) expect(c.a.name).not.toBe(c.b.name);
  });
});

describe('dismissals', () => {
  it('drops a pair the user has ruled as genuinely different', () => {
    const a = S('Sammy Ofer Stadium');
    const b = S('Sammy Ofer');
    expect(findStadiumDuplicates([a, b])).toHaveLength(1);
    const dismissed = new Set([pairKey(a.name, b.name)]);
    expect(findStadiumDuplicates([a, b], dismissed)).toHaveLength(0);
  });

  it('keys a pair the same regardless of the order it is given in', () => {
    expect(pairKey('Sammy Ofer', 'Haifa International'))
      .toBe(pairKey('Haifa International', 'Sammy Ofer'));
  });

  it('keys a pair the same regardless of case and accents', () => {
    expect(pairKey('Estádio do Dragão', 'Anfield'))
      .toBe(pairKey('estadio do dragao', 'ANFIELD'));
  });
});

describe('clusterDuplicates', () => {
  const withMatches = (name: string, matches: number, over: Partial<StadiumEntry> = {}) =>
    S(name, { matches, homeSpells: [spell()], ...over });

  it('folds every spelling of one ground into a single group', () => {
    const entries = [
      withMatches('Sammy Ofer Stadium', 9),
      withMatches('sammy ofer stadium', 2),
      withMatches('Sammy Ofer', 3),
      withMatches('Haifa International Stadium', 4),
    ];
    const groups = clusterDuplicates(findStadiumDuplicates(entries));
    expect(groups).toHaveLength(1);
    expect(groups[0].members.map((m) => m.name).sort()).toEqual([
      'Haifa International Stadium',
      'Sammy Ofer',
      'Sammy Ofer Stadium',
      'sammy ofer stadium',
    ]);
  });

  it('suggests a spelling the stadiums table knows over a typo recorded more often', () => {
    // The whole point: "Bloomfeld" appearing twice must not beat the real
    // "Bloomfield" appearing once.
    const groups = clusterDuplicates(
      findStadiumDuplicates([
        withMatches('Bloomfeld Stadium', 2),
        withMatches('Bloomfield Stadium', 1, { knownGround: true }),
      ]),
    );
    expect(groups[0].suggested).toBe('Bloomfield Stadium');
  });

  it('falls back to the most-recorded spelling when neither is a known ground', () => {
    const groups = clusterDuplicates(
      findStadiumDuplicates([
        withMatches('Sammy Ofer', 3),
        withMatches('Sammy Ofer Stadium', 9),
      ]),
    );
    expect(groups[0].suggested).toBe('Sammy Ofer Stadium');
  });

  it('reports the WEAKEST pair as the group confidence', () => {
    // The two spellings are certain; the third name only shares a home club.
    const groups = clusterDuplicates(
      findStadiumDuplicates([
        withMatches('Sammy Ofer Stadium', 9),
        withMatches('sammy ofer stadium', 2),
        withMatches('Haifa International Stadium', 4),
      ]),
    );
    expect(groups[0].confidence).toBe('medium');
  });

  it('keeps unrelated grounds in separate groups', () => {
    const groups = clusterDuplicates(
      findStadiumDuplicates([
        S('Anfield', { homeSpells: [spell({ club: 'Liverpool' })] }),
        S('anfield', { homeSpells: [spell({ club: 'Liverpool' })] }),
        S('Camp Nou', { homeSpells: [spell({ club: 'Barcelona' })] }),
        S('camp nou', { homeSpells: [spell({ club: 'Barcelona' })] }),
      ]),
    );
    expect(groups).toHaveLength(2);
    for (const g of groups) expect(g.members).toHaveLength(2);
  });

  it('returns nothing when there are no candidates', () => {
    expect(clusterDuplicates([])).toEqual([]);
  });

  it('carries the evidence trail on the group', () => {
    const groups = clusterDuplicates(
      findStadiumDuplicates([withMatches('Sammy Ofer Stadium', 9), withMatches('Sammy Ofer', 3)]),
    );
    expect(groups[0].pairs).toHaveLength(1);
    expect(groups[0].pairs[0].reasons.length).toBeGreaterThan(0);
  });
});

describe('pairKey separator', () => {
  it('holds no NUL byte — the key is stored in TEXT and Postgres rejects NUL there', () => {
    expect(pairKey('Sammy Ofer', 'Anfield')).not.toContain(String.fromCharCode(0));
  });

  it('cannot collide across a word boundary', () => {
    expect(pairKey('a b', 'c')).not.toBe(pairKey('a', 'b c'));
  });
});

describe('clusterDuplicates — behaviour links are opt-in, never transitive', () => {
  const home = (club: string) => [spell({ club })];

  it('marks a name variant as nameLinked', () => {
    const groups = clusterDuplicates(
      findStadiumDuplicates([
        S('Sammy Ofer Stadium', { matches: 9, knownGround: true, homeSpells: home('Maccabi Haifa') }),
        S('Sammy Ofer', { matches: 3, homeSpells: home('Maccabi Haifa') }),
      ]),
    );
    expect(groups[0].members.every((m) => m.nameLinked)).toBe(true);
  });

  it('marks a behaviour-only member as NOT nameLinked', () => {
    // Same club plays home at both, but the names share nothing.
    const groups = clusterDuplicates(
      findStadiumDuplicates([
        S('Sammy Ofer Stadium', { matches: 9, homeSpells: home('Maccabi Haifa') }),
        S('Haifa International Stadium', { matches: 4, homeSpells: home('Maccabi Haifa') }),
      ]),
    );
    const weak = groups[0].members.find((m) => m.name === 'Haifa International Stadium');
    expect(weak?.nameLinked).toBe(false);
  });

  it('does not let a shared home club chain a genuinely different ground in', () => {
    // The bug this guards: a club with home matches at several grounds used
    // to pull Anfield into the Sammy Ofer family, pre-ticked for merging.
    const groups = clusterDuplicates(
      findStadiumDuplicates([
        S('Sammy Ofer Stadium', { matches: 9, homeSpells: home('Maccabi Haifa') }),
        S('sammy ofer stadium', { matches: 2, homeSpells: home('Maccabi Haifa') }),
        S('Anfield', { matches: 1, homeSpells: home('Maccabi Haifa') }),
      ]),
    );
    const anfield = groups[0].members.find((m) => m.name === 'Anfield');
    expect(anfield).toBeDefined();
    // It may still be SHOWN — the shared home club is real evidence — but it
    // must not be treated as part of the name family.
    expect(anfield?.nameLinked).toBe(false);
    const variants = groups[0].members.filter((m) => m.name.toLowerCase() === 'sammy ofer stadium');
    expect(variants.every((m) => m.nameLinked)).toBe(true);
  });

  it('keeps nameLinked true across a chain of name variants', () => {
    const groups = clusterDuplicates(
      findStadiumDuplicates([
        S('Sammy Ofer Stadium', { matches: 9 }),
        S('sammy ofer stadium', { matches: 4 }),
        S('Sammy Ofer', { matches: 2 }),
      ]),
    );
    expect(groups[0].members.every((m) => m.nameLinked)).toBe(true);
  });
});

// server.ts keys the merged-away stadium names on this function, so that a
// later upload which OCRs the retired name folds into the survivor instead
// of recreating the duplicate the user just resolved. An exact lower-case
// match is not enough — OCR is the very thing that produces the variants.
describe('normalizeStadium as the alias key', () => {
  const key = 'haifa international stadium';

  it('folds case', () => {
    expect(normalizeStadium('HAIFA INTERNATIONAL STADIUM')).toBe(key);
  });

  it('folds surrounding and repeated whitespace', () => {
    expect(normalizeStadium('  Haifa  International   Stadium ')).toBe(key);
  });

  it('folds trailing punctuation', () => {
    expect(normalizeStadium('Haifa International Stadium.')).toBe(key);
    expect(normalizeStadium('"Haifa International Stadium"')).toBe(key);
  });

  it('folds accents', () => {
    expect(normalizeStadium('Háifa Internatiónal Stadium')).toBe(key);
  });

  it('does NOT fold a name carrying an extra word', () => {
    // A different name is a new candidate for the scan to raise, not
    // something to merge away silently behind the user's back.
    expect(normalizeStadium('Estadio Haifa International Stadium')).not.toBe(key);
  });

  it('does NOT fold two genuinely different grounds', () => {
    expect(normalizeStadium('Anfield')).not.toBe(normalizeStadium('Camp Nou'));
  });

  it('yields an empty key for a name that is only punctuation, so it is skipped', () => {
    // server.ts drops empty keys on load and on lookup; if it did not, every
    // punctuation-only name would collide into one alias.
    expect(normalizeStadium('---')).toBe('');
  });
});
