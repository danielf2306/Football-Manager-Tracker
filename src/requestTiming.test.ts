import { describe, it, expect } from 'vitest';
import { newTally, runWithTiming, timed, summarizeTiming, describeTiming, noteFiredPush } from './requestTiming';

describe('requestTiming', () => {
  it('tallies database and push time inside a request only', async () => {
    const t = newTally();
    await timed('db', async () => 1); // outside: not counted anywhere
    await runWithTiming(t, async () => {
      await timed('db', async () => 1);
      await timed('db', async () => 2);
      await timed('push', () => timed('db', async () => 3));
    });
    expect(t).toMatchObject({ dbQueries: 3, pushes: 1 });
  });
  it('summarizes, with the wait since the capture', () => {
    const t = { startedAt: Date.parse('2026-10-19T10:00:05Z'), dbMs: 1612.4, dbQueries: 85, pushMs: 600, pushes: 2, fired: [] };
    const s = summarizeTiming(t, '2026-10-19T10:00:02Z', t.startedAt + 2400);
    expect(s).toEqual({ serverMs: 2400, dbMs: 1612, dbQueries: 85, pushMs: 600, pushes: 2, waitMs: 3000 });
    expect(describeTiming(s)).toBe('⏱ 2.4 s on the server — database 1.6 s (85 queries), pushes 0.6 s (2) · 3.0 s before it arrived');
  });
  it('without a capture time, and with a PC clock ahead of the server', () => {
    const t = { startedAt: 1_000_000, dbMs: 40, dbQueries: 1, pushMs: 0, pushes: 0, fired: [] };
    expect(summarizeTiming(t, undefined, 1_000_300).waitMs).toBeNull();
    expect(summarizeTiming(t, new Date(1_000_500).toISOString(), 1_000_300).waitMs).toBe(0);
    expect(describeTiming(summarizeTiming(t, undefined, 1_000_300))).toBe('⏱ 0.3 s on the server — database 0.0 s (1 query)');
    expect(describeTiming(null)).toBeNull();
  });
  it('collects the pushes the running request sent, and nothing outside one', () => {
    noteFiredPush({ category: 'hattrick', title: 'outside', body: '' });
    const t = newTally();
    runWithTiming(t, () => noteFiredPush({ category: 'hattrick', title: 'Hat-trick!', body: 'Ratner' }));
    expect(t.fired).toEqual([{ category: 'hattrick', title: 'Hat-trick!', body: 'Ratner' }]);
  });
});
