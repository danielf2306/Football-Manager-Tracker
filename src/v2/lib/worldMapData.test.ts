import { describe, expect, it } from 'vitest';
import { countPlayersByMapIso, mapIsoFor } from './worldMapData';
import { DRAWABLE_ISOS } from '../components/WorldMap';
import { countryToIso, knownCountries } from './countryFlags';

describe('countPlayersByMapIso', () => {
  it('counts a player once when both passports land on the UK', () => {
    expect(countPlayersByMapIso([{ nation: 'England', second_nation: 'Wales' }])).toEqual({ GB: 1 });
  });

  it('counts both countries for a genuine dual national', () => {
    expect(countPlayersByMapIso([{ nation: 'Israel', second_nation: 'France' }])).toEqual({ IL: 1, FR: 1 });
  });

  it('skips blank and unknown nations', () => {
    expect(countPlayersByMapIso([{ nation: null, second_nation: 'Atlantis' }])).toEqual({});
  });
});

describe('world map coverage', () => {
  it('can draw every country the nation picker offers', () => {
    const missing = knownCountries().filter((n) => {
      const iso = mapIsoFor(n);
      return iso && !DRAWABLE_ISOS.has(iso);
    });
    expect(missing).toEqual([]);
  });

  it('draws Kosovo', () => {
    expect(DRAWABLE_ISOS.has('XK')).toBe(true);
  });
});

describe('FM-style country names', () => {
  it.each([
    ['Türkiye', 'TR'], ['Bosnia & Herzegovina', 'BA'], ['Trinidad & Tobago', 'TT'],
    ['St. Kitts & Nevis', 'KN'], ['St Lucia', 'LC'], ['Congo DR', 'CD'], ['China PR', 'CN'],
    ['U.S.A.', 'US'], ['U.S. Virgin Islands', 'VI'], ['Cape Verde Islands', 'CV'],
  ])('%s → %s', (name, iso) => {
    expect(countryToIso(name)).toBe(iso);
  });

  it('lists each country once in the picker', () => {
    const isos = knownCountries().map(countryToIso);
    const dup = isos.filter((iso, i) => isos.indexOf(iso) !== i);
    expect(dup).toEqual([]);
  });
});
