import { describe, it, expect } from 'vitest';
import { namesMatch, crossVersionCandidates, fieldsToFill, pairKey, renderUnifyPage, type UnifyPlayer } from './playerUnify';

const P = (id: number, name: string, apps: Record<string, number>, extra: Partial<UnifyPlayer> = {}): UnifyPlayer => ({
  id, name, fullName: null, fmId: null, apps, hasPhoto: false, nation: null, birthDate: null, position: null, shirt: null, ...extra,
});

describe('namesMatch', () => {
  it("ties FM26's shirt name to FM27's initial + surname", () => {
    expect(namesMatch('Brazão', 'Pedro Brazão')).toBe(true);
    expect(namesMatch('P. Brazão', 'Pedro Brazão')).toBe(true);
    expect(namesMatch('Brazao', 'Pedro Brazão')).toBe(true); // accents don't matter
    expect(namesMatch('Mohamed', 'Ali Mohamed')).toBe(true);
  });
  it('a wrong initial or another surname is someone else', () => {
    expect(namesMatch('J. Brazão', 'Pedro Brazão')).toBe(false);
    expect(namesMatch('Silva', 'Silva Kani')).toBe(false); // "Silva" isn't the end of the name
    expect(namesMatch('Brazão', 'Bruninho')).toBe(false);
  });
});

describe('crossVersionCandidates', () => {
  const pedro = P(1, 'Pedro Brazão', { FM26: 35 }, { hasPhoto: true, nation: 'Portugal' });
  const brazao = P(2, 'Brazão', { FM27: 1 }, { fmId: 83261936 });
  const both = P(3, 'Neta Lavi', { FM26: 30, FM27: 2 });
  const glazer26 = P(4, 'Omri Glazer', { FM26: 20 }, { fmId: 42058059 });
  const glazer27 = P(5, 'Glazer', { FM27: 2 }, { fmId: 42058059 });

  it('pairs a FM27-only player with the FM26-only one he is', () => {
    const c = crossVersionCandidates([pedro, brazao, both, glazer26, glazer27], 'FM27', 'FM26');
    // The same FM id first — certain; the name match after it, to check.
    expect(c.map((x) => [x.keep.id, x.merge.id, x.reason, x.sure])).toEqual([
      [4, 5, 'fm_id', true],
      [1, 2, 'name', false],
    ]);
  });
  it('a player already in both versions is left alone, and "not the same" sticks', () => {
    expect(crossVersionCandidates([pedro, brazao], 'FM27', 'FM26', new Set([pairKey(1, 2)]))).toEqual([]);
    expect(crossVersionCandidates([both, P(6, 'Lavi', { FM27: 1 })], 'FM27', 'FM26')).toEqual([]);
  });
  it('a full name ties names that share nothing else', () => {
    const a = P(7, 'Bruninho', { FM26: 30 }, { fullName: 'Bruno Roberto Pereira da Silva' });
    const b = P(8, 'Bruno', { FM27: 1 }, { fullName: 'Bruno Roberto Pereira da Silva' });
    expect(crossVersionCandidates([a, b], 'FM27', 'FM26')[0]).toMatchObject({ reason: 'full_name', sure: true });
  });
});

describe('fieldsToFill', () => {
  it("fills only the kept row's empty fields", () => {
    expect(fieldsToFill({ nation: 'Portugal', birth_date: null, shirt_number: 30 }, { nation: 'Brazil', birth_date: '2003-01-01', shirt_number: 7 }, ['nation', 'birth_date', 'shirt_number']))
      .toEqual({ birth_date: '2003-01-01' });
  });
});

describe('renderUnifyPage', () => {
  it('escapes names and loads its script from a file (the CSP blocks inline ones)', () => {
    const html = renderUnifyPage(crossVersionCandidates([P(1, '<b>Pedro</b> Brazão', { FM26: 1 }), P(2, 'Brazão', { FM27: 1 })], 'FM27', 'FM26'), 'FM27', 'FM26', 0);
    expect(html).not.toContain('<b>Pedro</b>');
    expect(html).toContain('&lt;b&gt;Pedro&lt;/b&gt; Brazão');
    expect(html).toContain('<script src="/api/players/unify.js"></script>');
  });
});
