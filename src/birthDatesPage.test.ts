import { describe, it, expect } from 'vitest';
import { possibleDuplicates, renderBirthDatesPage, type BirthDatePlayer } from './birthDatesPage';

const p = (o: Partial<BirthDatePlayer>): BirthDatePlayer => ({
  id: 1, name: 'Glazer', fullName: null, fmId: null, shirtNumber: null, birthDate: '1996-03-23', matches: 10, ...o,
});

describe('possibleDuplicates', () => {
  it('pairs a plugin row with an older same-surname row', () => {
    const old = p({ id: 1, name: 'Glazer' });
    const plug = p({ id: 2, name: 'Omri Glazer', fmId: 42058059, birthDate: null, matches: 0 });
    expect(possibleDuplicates([old, plug])).toEqual([[plug, old]]);
  });
  it('never pairs two FM ids, nor two old rows that only share a surname', () => {
    expect(possibleDuplicates([p({ id: 1, name: 'Dor Cohen', fmId: 1 }), p({ id: 2, name: 'Eden Cohen', fmId: 2 })])).toEqual([]);
    expect(possibleDuplicates([p({ id: 1, name: 'Dor Cohen' }), p({ id: 2, name: 'Eden Cohen' })])).toEqual([]);
  });
  it('pairs the same full name', () => {
    const a = p({ id: 1, name: 'Laurent Abergel' });
    const b = p({ id: 2, name: 'Abergel', fullName: 'Laurent Abergel' });
    expect(possibleDuplicates([a, b])).toHaveLength(1);
  });
});

describe('renderBirthDatesPage', () => {
  it('lists the missing first and escapes names', () => {
    const html = renderBirthDatesPage([{
      saveId: 7, saveName: 'Rebuild', teamName: 'Maccabi Haifa',
      players: [p({ id: 1, name: 'Glazer' }), p({ id: 2, name: '<b>Rayan</b>', birthDate: null })],
    }], new Date('2027-02-21T00:00:00Z'));
    expect(html).toContain('2 players · 1 missing a birth date');
    expect(html).toContain('&lt;b&gt;Rayan&lt;/b&gt;');
    expect(html.indexOf('Rayan')).toBeLessThan(html.indexOf('>Glazer<'));
    expect(html).toContain('<span class="age">30</span>');
  });
});

describe('regens', () => {
  it('never count as missing a birth date', async () => {
    const { missingBirthDate } = await import('./birthDatesPage');
    expect(missingBirthDate(p({ birthDate: null, isRegen: true }))).toBe(false);
    expect(missingBirthDate(p({ birthDate: null }))).toBe(true);
    const html = renderBirthDatesPage([{ saveId: 7, saveName: 'Rebuild', teamName: null, players: [p({ id: 3, name: 'Newgen', birthDate: null, isRegen: true })] }]);
    expect(html).toContain('1 players · 0 missing a birth date');
    expect(html).toContain('<span class="chip">regen</span>');
  });
});
