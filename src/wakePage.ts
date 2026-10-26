/* ──────────────────────────────────────────────────────────────────────────
   wakePage — "who keeps the server awake", served by
   GET /api/server/wakes (HTML in a browser, JSON to fetch).

   Render's free instance gets 750 awake hours a month for the workspace;
   this shows where they go (src/wakeTracker.ts): hours per source, the
   hours nobody was using the app, every caller that isn't the app, and
   every start with whoever woke it. Read-only, self-contained, no script —
   the same style as the missing-data report.
   ────────────────────────────────────────────────────────────────────── */
import { esc } from './stadiumDuplicatesPage';
import { WAKE_SOURCE_LABEL, type WakeSummary, type WakeSource } from './wakeTracker';

const TZ = 'Asia/Jerusalem';

function when(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('en-GB', { timeZone: TZ, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

const hours = (h: number) => `${h % 1 === 0 ? h : h.toFixed(2).replace(/0$/, '')} h`;

function card(title: string, meta: string, body: string): string {
  return `<section class="card">
    <div class="chead"><span class="ctitle">${esc(title)}</span><span class="conf">${esc(meta)}</span></div>
    <div class="rows">${body}</div>
  </section>`;
}

function row(left: string, main: string, sub: string, right: string): string {
  return `<div class="row"><div class="rdate">${left}</div><div class="rname"><span class="n">${main}</span>${sub ? `<span class="s">${sub}</span>` : ''}</div><div class="rval">${right}</div></div>`;
}

export function renderWakePage(s: WakeSummary): string {
  const days = s.days.length;
  const bySource = s.bySource.length === 0
    ? '<p class="dim pad">No requests logged yet.</p>'
    : s.bySource.map((x) => row('', esc(x.label), `${x.requests.toLocaleString('en-GB')} requests`, hours(x.hours))).join('');
  const agents = s.agents.length === 0
    ? '<p class="dim pad">Only the app itself has called in.</p>'
    : s.agents.map((a) => row(esc(when(a.lastAt)), `<code>${esc(a.agent)}</code>`, `${esc(WAKE_SOURCE_LABEL[a.source])} · ${esc(a.path)}`, a.count.toLocaleString('en-GB'))).join('');
  const perDay = s.days.map((d) => {
    const parts = (Object.entries(d.bySource) as Array<[WakeSource, number]>)
      .sort((a, b) => b[1] - a[1])
      .map(([src, h]) => `${esc(WAKE_SOURCE_LABEL[src])} ${hours(h)}`).join(' · ');
    return row(esc(d.date.slice(5).split('-').reverse().join('/')), `${hours(d.awakeHours)} awake`, `${d.idleHours > 0 ? `<b class="gold">${hours(d.idleHours)} with nobody using the app</b> · ` : ''}${parts}`, '');
  }).join('');
  const boots = s.boots.length === 0
    ? '<p class="dim pad">No starts logged yet.</p>'
    : s.boots.map((b) => row(
      esc(when(b.at)),
      b.kind === 'deploy' ? 'Deploy (new version)' : b.kind === 'wake' ? 'Woke up' : 'Started',
      b.first ? `first request: ${esc(WAKE_SOURCE_LABEL[b.first.source])} · ${esc(b.first.path)} · <code>${esc(b.first.agent)}</code>` : 'no request yet',
      b.commit ? `<code>${esc(b.commit.slice(0, 7))}</code>` : '',
    )).join('');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Server wake-ups — FM Stats Tracker</title>
<style>
:root {
  --bg:#0a0e14; --surface:#111722; --surface-2:#18202e; --line:#29354a; --field:#0c1019;
  --ink:#f3f6fc; --ink-2:#aab6c9; --ink-3:#6b7993; --ink-4:#47536b;
  --accent:#3b6ff5; --pos:#34d399; --gold:#f5c451; --gold-soft:rgba(245,196,81,.14);
  --r-m:16px;
  --font-exp:'Archivo Expanded','Archivo',system-ui,-apple-system,'Segoe UI',sans-serif;
  --font-sans:'Archivo',system-ui,-apple-system,'Segoe UI',sans-serif;
}
@media (prefers-color-scheme: light) {
  :root { --bg:#eef1f7; --surface:#fff; --surface-2:#f4f6fb; --line:#dbe1ec; --field:#eef1f7; --ink:#0f1622; --ink-2:#44506a; --ink-3:#7c889c; --ink-4:#aab2c2; --gold:#a8730a; }
}
*{box-sizing:border-box}
html,body{margin:0;padding:0}
body{background:var(--bg);color:var(--ink);font-family:var(--font-sans);font-size:14px;line-height:1.5;padding:28px 16px 70px}
.wrap{max-width:760px;margin:0 auto}
h1{font-family:var(--font-exp);font-size:22px;font-weight:800;letter-spacing:-.01em;margin:0}
.sub{font-size:11px;color:var(--ink-3);font-weight:700;letter-spacing:.12em;text-transform:uppercase;margin-top:6px}
.head{display:flex;align-items:center;gap:15px;padding:18px;border-radius:var(--r-m);border:1px solid var(--line);background:linear-gradient(160deg,var(--surface-2),var(--field));margin-bottom:14px}
.emblem{width:60px;height:60px;border-radius:15px;flex:none;display:grid;place-items:center;font-size:28px;background:var(--gold-soft)}
.note{font-size:12px;border-radius:8px;padding:11px 13px;line-height:1.6;color:var(--ink-2);background:var(--field);border:1px solid var(--line);margin-bottom:12px}
.card{border:1px solid var(--line);border-radius:12px;overflow:hidden;background:var(--surface-2);margin-bottom:12px}
.chead{display:flex;align-items:center;gap:9px;padding:10px 13px;border-bottom:1px solid var(--line);border-top:2px solid var(--accent);flex-wrap:wrap}
.ctitle{font-family:var(--font-exp);font-size:11px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:var(--ink-2)}
.conf{margin-left:auto;font-size:10px;color:var(--ink-4);text-transform:uppercase;letter-spacing:.1em;font-weight:700}
.row{display:flex;align-items:flex-start;gap:10px;padding:10px 12px;background:var(--field);border-top:1px solid var(--line)}
.row:first-child{border-top:none}
.rdate{flex:none;width:96px;font-size:11.5px;font-weight:700;color:var(--ink-3)}
.rdate:empty{display:none}
.rname{flex:1;min-width:0;overflow-wrap:anywhere}
.rname .n{display:block;font-size:13.5px;font-weight:700}
.rname .s{display:block;font-size:11px;color:var(--ink-3);margin-top:2px}
.rval{flex:none;font-size:13px;font-weight:800;font-variant-numeric:tabular-nums;color:var(--ink-2)}
.gold{color:var(--gold)}
code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;color:var(--ink-2)}
.dim{color:var(--ink-3);margin:0}
.pad{padding:12px 13px}
.foot{margin-top:22px;font-size:11.5px;color:var(--ink-4);line-height:1.7}
</style>
</head>
<body>
<div class="wrap">
  <div class="head">
    <div class="emblem" aria-hidden="true">⏰</div>
    <div style="flex:1;min-width:0">
      <h1>Who keeps the server awake</h1>
      <div class="sub">${hours(s.awakeHours)} awake over ${days} day${days === 1 ? '' : 's'} · ${hours(s.idleHours)} with nobody using the app</div>
    </div>
  </div>
  <div class="note">
    Render's free plan gives the workspace 750 awake hours a month, and the server sleeps after 15 minutes
    without a request. Each request keeps it up for the next 15 minutes, so every quarter hour is credited
    to whoever called in. The gold hours are the ones kept by nothing but a monitor or a bot: those can be saved.
    Times are Israel time.
  </div>
  ${card('By source', 'hours present', bySource)}
  ${card('Callers other than the app', 'requests', agents)}
  ${card('Per day', 'last 8 days', perDay || '<p class="dim pad">No requests logged yet.</p>')}
  ${card('Starts', 'who woke it', boots)}
  <div class="foot">Served by <code>GET /api/server/wakes</code> — <code>?format=json</code> for the raw data. Logged since this version was deployed.</div>
</div>
</body>
</html>`;
}
