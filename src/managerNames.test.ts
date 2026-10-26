import { describe, expect, it } from 'vitest';
import { managerKey, managerRenames, managerSpelling } from './managerNames';

describe('managerKey', () => {
  it('ignores accents, case, punctuation and spacing', () => {
    expect(managerKey('I. Štimac')).toBe('i stimac');
    expect(managerKey('i.  stimac ')).toBe('i stimac');
    expect(managerKey('Ø. Solskjær')).toBe(managerKey('O. Solskjaer'));
    expect(managerKey('R. Kozuch')).not.toBe(managerKey('R. Kozich'));
  });
});

describe('managerRenames', () => {
  it("a plugin's accented spelling replaces the OCR's", () => {
    expect(managerRenames([{ name: 'I. Stimac', count: 3 }], 'I. Štimac')).toEqual([{ from: 'I. Stimac', to: 'I. Štimac' }]);
  });
  it('an unaccented upload keeps the accented spelling already stored', () => {
    expect(managerRenames([{ name: 'I. Štimac', count: 1 }, { name: 'I. Stimac', count: 4 }], 'I. Stimac'))
      .toEqual([{ from: 'I. Stimac', to: 'I. Štimac' }]);
  });
  it('without accents the most used spelling wins', () => {
    expect(managerRenames([{ name: 'R. Kozuch', count: 5 }, { name: 'r. kozuch', count: 1 }]))
      .toEqual([{ from: 'r. kozuch', to: 'R. Kozuch' }]);
  });
  it('only touches the incoming manager\'s group', () => {
    const stored = [{ name: 'I. Stimac', count: 1 }, { name: 'I. Štimac', count: 1 }, { name: 'B. Levy', count: 1 }, { name: 'B. Lévy', count: 1 }];
    expect(managerRenames(stored, 'I. Stimac')).toEqual([{ from: 'I. Stimac', to: 'I. Štimac' }]);
    expect(managerRenames(stored)).toHaveLength(2);
  });
  it('nothing to do for one spelling, or different managers', () => {
    expect(managerRenames([{ name: 'I. Štimac', count: 2 }], 'I. Štimac')).toEqual([]);
    expect(managerRenames([{ name: 'I. Štimac', count: 2 }, { name: 'D. Štimac', count: 1 }])).toEqual([]);
    expect(managerRenames([], 'I. Štimac')).toEqual([]);
  });
  it('folds a copy with stray spaces onto the trimmed name', () => {
    expect(managerRenames([{ name: 'I. Štimac ', count: 1 }, { name: 'I. Štimac', count: 2 }])).toEqual([{ from: 'I. Štimac ', to: 'I. Štimac' }]);
  });
});

describe('managerSpelling', () => {
  it('stores the accented spelling whichever arrives', () => {
    expect(managerSpelling([{ name: 'I. Štimac', count: 1 }], 'I. Stimac')).toBe('I. Štimac');
    expect(managerSpelling([{ name: 'I. Stimac', count: 9 }], 'I. Štimac')).toBe('I. Štimac');
  });
  it('a new manager keeps his own (trimmed) name', () => {
    expect(managerSpelling([{ name: 'R. Kozuch', count: 2 }], ' I. Stimac ')).toBe('I. Stimac');
  });
});
