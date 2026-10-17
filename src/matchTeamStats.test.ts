import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { gunzipSync } from 'zlib';
import { join } from 'path';
import { sanitizeTeamStats, mergeTeamStats, comparisonRows } from './matchTeamStats';
import { parseBindingLines, parseMatchReport, reportTeamStats } from './pluginScreens';

const report = (name: string) => parseMatchReport(parseBindingLines(
  gunzipSync(readFileSync(join(__dirname, '__fixtures__/plugin-screens', `${name}.txt.gz`))).toString('utf8')))!;

describe('sanitizeTeamStats', () => {
  it('keeps known keys and sane numbers, parses JSON', () => {
    expect(sanitizeTeamStats('{"us":{"xg":4.0459,"shots":36,"bogus":1},"them":{"shots":-3}}')).toEqual({ us: { xg: 4.05, shots: 36 }, them: {} });
    expect(sanitizeTeamStats({ us: {}, them: {} })).toBeNull();
    expect(sanitizeTeamStats('nope')).toBeNull();
  });
});

describe('mergeTeamStats', () => {
  it('the Advanced Stats tab fills what the Full-Time Report lacked, never overwriting', () => {
    const ft = reportTeamStats(report('report-hapoel-jerusalem'), 'home');
    const adv = reportTeamStats(report('advanced-stats-hapoel-jerusalem'), 'home');
    const first = mergeTeamStats(null, ft);
    expect(first.merged).toMatchObject({ us: { possession: 62, shots: 36, passesCompleted: 421 }, them: { shots: 2 } });
    const second = mergeTeamStats(first.merged, adv);
    expect(second.added).toBeGreaterThan(10);
    expect(second.merged).toMatchObject({ us: { passesAttempted: 480, progressivePasses: 70, possession: 62 }, them: { passesAttempted: 324 } });
    expect(mergeTeamStats(second.merged, { us: { possession: 99 }, them: {} })).toMatchObject({ added: 0, merged: { us: { possession: 62 } } });
  });
  it('an away match puts our side in "us"', () => {
    const s = reportTeamStats(report('report-vardar-old'), 'away');
    expect(s.us).toMatchObject({ possession: 57, shots: 34 });
    expect(s.them).toMatchObject({ possession: 43, shots: 9 });
  });
});

describe('comparisonRows', () => {
  it('draws only stats one side has, with attempts and shares', () => {
    const s = mergeTeamStats(reportTeamStats(report('report-hapoel-jerusalem'), 'home'), reportTeamStats(report('advanced-stats-hapoel-jerusalem'), 'home')).merged!;
    const rows = comparisonRows(s);
    const row = (k: string) => rows.find((r) => r.key === k)!;
    expect(row('passes')).toMatchObject({ us: '421/480 · 88%', them: '260/324 · 80%', headline: true });
    expect(row('possession')).toMatchObject({ us: '62%', them: '38%' });
    expect(row('shots').usShare).toBeCloseTo(36 / 38, 3);
    expect(row('oppda').usShare).toBeNull();
    expect(rows.find((r) => r.key === 'tackles')).toBeUndefined();
  });
});
