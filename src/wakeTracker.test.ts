import { describe, expect, it } from 'vitest';
import { classifyRequest, emptyWakeLog, mergeWakeLogs, pruneWakeLog, recordBoot, recordRequest, slotKey, summarizeWakeLog } from './wakeTracker';

const CHROME = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36';
const t = (s: string) => new Date(`2026-10-26T${s}:00Z`);

describe('classifyRequest', () => {
  it('tells the callers apart', () => {
    expect(classifyRequest('/api/keepalive', 'FMTrackerBridge/0.8.4')).toBe('plugin');
    expect(classifyRequest('/api/plugin/activity/latest', CHROME)).toBe('app-live-refresh');
    expect(classifyRequest('/api/seasons/3/stats', CHROME)).toBe('app');
    expect(classifyRequest('/', CHROME)).toBe('app');
    expect(classifyRequest('/api/keepalive', 'Mozilla/5.0+(compatible; UptimeRobot/2.0; http://www.uptimerobot.com/)')).toBe('uptime-monitor');
    expect(classifyRequest('/api/keepalive', 'curl/8.5.0')).toBe('uptime-monitor');
    expect(classifyRequest('/api/version', '')).toBe('uptime-monitor');
    expect(classifyRequest('/push-tick-stale-reminders', 'curl/8.5.0')).toBe('github-actions');
    expect(classifyRequest('/', 'WhatsApp/2.23')).toBe('bot');
    expect(classifyRequest('/api/saves', 'curl/8.5.0')).toBe('other');
  });
});

describe('the log', () => {
  it('slots requests by 15 minutes and credits the first request of a boot as the waker', () => {
    const log = emptyWakeLog();
    recordBoot(log, t('18:01'), 'abc');
    recordRequest(log, t('18:01'), '/api/keepalive', 'UptimeRobot/2.0');
    recordRequest(log, t('18:07'), '/api/seasons/1/stats', CHROME);
    expect(slotKey(t('18:07'))).toBe('2026-10-26T18:00');
    expect(log.slots['2026-10-26T18:00']).toEqual({ 'uptime-monitor': 1, app: 1 });
    expect(log.boots[0].first).toMatchObject({ source: 'uptime-monitor', path: '/api/keepalive' });
    expect(Object.values(log.agents).map((x) => [x.agent, x.source])).toEqual([['UptimeRobot/2.0', 'uptime-monitor']]);
    // One agent, two kinds of call — two rows, each keeps its own source.
    recordRequest(log, t('18:09'), '/api/version', 'curl/8.5.0');
    recordRequest(log, t('18:10'), '/api/saves', 'curl/8.5.0');
    expect(Object.values(log.agents).filter((x) => x.agent === 'curl/8.5.0').map((x) => x.source)).toEqual(['uptime-monitor', 'other']);
  });

  it('counts the slot after a request as awake, and idle hours with no user', () => {
    const log = emptyWakeLog();
    // A monitor every 5 minutes for an hour, a user in the first 15 minutes.
    for (let m = 0; m < 60; m += 5) recordRequest(log, t(`02:${String(m).padStart(2, '0')}`), '/api/keepalive', 'UptimeRobot/2.0');
    recordRequest(log, t('02:03'), '/', CHROME);
    const s = summarizeWakeLog(log, t('05:00'));
    expect(s.awakeHours).toBe(1.25); // 4 slots + the one it lingers into
    expect(s.idleHours).toBe(0.75); // 02:30, 02:45, 03:00 — only the monitor
    expect(s.bySource[0]).toMatchObject({ source: 'uptime-monitor', hours: 1.25, requests: 12 });
    expect(s.days[0]).toMatchObject({ date: '2026-10-26', awakeHours: 1.25, idleHours: 0.75 });
  });

  it('tells a deploy from a wake-up by the commit', () => {
    const log = emptyWakeLog();
    recordBoot(log, t('01:00'), 'a');
    recordBoot(log, t('03:00'), 'a');
    recordBoot(log, t('05:00'), 'b');
    expect(summarizeWakeLog(log, t('06:00')).boots.map((b) => b.kind)).toEqual(['deploy', 'wake', 'start']);
  });

  it('merges what a process tallied before the stored log loaded', () => {
    const stored = emptyWakeLog();
    recordRequest(stored, t('10:00'), '/', CHROME);
    const fresh = emptyWakeLog();
    recordBoot(fresh, t('10:05'), 'x');
    recordRequest(fresh, t('10:05'), '/', CHROME);
    const m = mergeWakeLogs(stored, fresh);
    expect(m.slots['2026-10-26T10:00']).toEqual({ app: 2 });
    expect(m.boots).toHaveLength(1);
    expect(mergeWakeLogs(null, fresh)).toBe(fresh);
  });

  it('keeps eight days', () => {
    const log = emptyWakeLog();
    recordRequest(log, new Date('2026-10-10T10:00:00Z'), '/', CHROME);
    recordRequest(log, t('10:00'), '/', CHROME);
    pruneWakeLog(log, t('12:00'));
    expect(Object.keys(log.slots)).toEqual(['2026-10-26T10:00']);
  });
});
