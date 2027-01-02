import { describe, expect, it } from 'vitest';
import { addReplaceRequests, crestTargets, dropReplaceRequests, parseReplaceRequests } from './crestReplace';

describe('crestReplace', () => {
  const now = new Date('2027-01-02T12:00:00Z');

  it('keeps fresh requests and forgets old or broken ones', () => {
    const raw = JSON.stringify({ Riga: '2027-01-02T10:00:00Z', Celtic: '2026-12-20T10:00:00Z', ' ': '2027-01-02T10:00:00Z', PSV: 5 });
    expect(parseReplaceRequests(raw, now)).toEqual({ Riga: '2027-01-02T10:00:00Z' });
    expect(parseReplaceRequests('nonsense', now)).toEqual({});
    expect(parseReplaceRequests(null, now)).toEqual({});
  });

  it('adds and drops clubs', () => {
    const a = addReplaceRequests({}, ['Riga', ' Celtic ', ''], now);
    expect(Object.keys(a)).toEqual(['Riga', 'Celtic']);
    expect(dropReplaceRequests(a, ['Riga'])).toEqual({ Celtic: now.toISOString() });
  });

  it('lists the missing crests, then the asked-for ones, each once', () => {
    const t = crestTargets(['KV Kortrijk', 'Riga'], { Riga: now.toISOString(), Celtic: now.toISOString() });
    expect(t.crests).toEqual(['KV Kortrijk', 'Riga', 'Celtic']);
    expect(t.replace).toEqual(['Riga', 'Celtic']);
  });
});
