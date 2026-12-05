/* ──────────────────────────────────────────────────────────────────────────
   goalCheckPage — the goal check, served by GET /api/matches/goal-check
   (HTML in a browser, JSON to fetch). Why a season's top-scorer counts may
   be short: each player's row vs the match's goal list (src/goalCheck.ts),
   and players who may be one man stored twice. Read-only — the same style
   as the missing-data report.
   ────────────────────────────────────────────────────────────────────── */
import { esc } from './stadiumDuplicatesPage';
import { ISSUE_LABEL, type GcSeasonReport, type GcMatchReport, type GcPlayerTotal } from './goalCheck';

export interface GoalCheckSeason { season: { id: number; name: string }; report: GcSeasonReport }
export interface GoalCheckSave { saveId: number; saveName: string; teamName: string | null; seasons: GoalCheckSeason[] }

export interface GoalCheckPageOptions {
  allSeasons?: boolean;
  saveOptions?: Array<{ id: number; name: string }>;
  selectedSaveId?: number | null;
}

function shortDate(d: string | null): string {
  if (!d) return '—';
  const x = new Date(`${d.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(x.getTime()) ? d : x.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

function matchRow(m: GcMatchReport): string {
  const who = m.players.map((p) => {
    const parts: string[] = [];
    if (p.rowGoals !== p.listGoals) parts.push(`goals ${p.rowGoals} in his row, ${p.listGoals} in the goal list`);
    if (p.rowAssists !== p.listAssists) parts.push(`assists ${p.rowAssists} in his row, ${p.listAssists} in the goal list`);
    return `<span class="s"><b>${esc(p.name)}</b>: ${esc(parts.join(' · '))}</span>`;
  }).join('');
  return `<div class="row">
    <div class="rdate">${esc(shortDate(m.date))}</div>
    <div class="rname">
      <span class="n">${m.venue === 'away' ? '@ ' : 'vs '}${esc(m.opponent)} <span class="score">${m.goalsFor}-${m.goalsAgainst}</span></span>
      <span class="s">${esc(m.competition)} · rows ${m.rowGoals} · goal list ${m.listGoals}${m.ownGoals ? ` · their own goals ${m.ownGoals}` : ''}</span>
      ${m.issues.length ? `<span class="chips">${m.issues.map((i) => `<span class="chip">${esc(ISSUE_LABEL[i])}</span>`).join('')}</span>` : ''}
      ${who}
    </div>
  </div>`;
}

function playerTable(players: GcPlayerTotal[]): string {
  if (players.length === 0) return '<p class="dim">No goals this season.</p>';
  const rows = players.map((p) => {
    const d = p.likelyGoals - p.rowGoals;
    const da = p.likelyAssists - p.rowAssists;
    return `<tr${d !== 0 || da !== 0 ? ' class="hit"' : ''}>
      <td class="nm">${esc(p.name)}</td>
      <td>${p.rowGoals}</td><td>${p.listGoals}</td>
      <td><b>${p.likelyGoals}</b>${d !== 0 ? ` <span class="delta">${signed(d)}</span>` : ''}</td>
      <td>${p.rowAssists}</td>
      <td><b>${p.likelyAssists}</b>${da !== 0 ? ` <span class="delta">${signed(da)}</span>` : ''}</td>
    </tr>`;
  }).join('');
  return `<div class="tbl"><table>
    <thead><tr><th>Player</th><th title="What the app shows today">Shown</th><th title="Goals in the goal lists">In lists</th><th title="The goal list where it adds up to the score, else his row">Likely</th><th>Ast shown</th><th>Ast likely</th></tr></thead>
    <tbody>${rows}</tbody></table></div>`;
}

function seasonSection(save: GoalCheckSave, s: GoalCheckSeason): string {
  const r = s.report;
  const changing = r.players.filter((p) => p.likelyGoals !== p.rowGoals || p.likelyAssists !== p.rowAssists).length;
  return `<section class="card">
    <div class="chead">
      <span class="ctitle">${esc(save.teamName ?? save.saveName)} · ${esc(s.season.name)}</span>
      <span class="conf">${r.matches.length} of ${r.matchesChecked} matches · ${changing} players differ</span>
    </div>
    <div class="cbody">
      <h2>Scorers</h2>
      ${playerTable(r.players)}
      <h2>Matches to look at</h2>
      ${r.matches.length === 0 ? '<p class="dim">Every match agrees with its goal list. 🎉</p>' : `<div class="rows">${r.matches.map(matchRow).join('')}</div>`}
      <h2>Maybe one player stored twice</h2>
      ${r.maybeSame.length === 0 ? '<p class="dim">None found.</p>' : `<div class="rows">${r.maybeSame.map((x) => `<div class="row"><div class="rname">
        <span class="n">${esc(x.a.name)} · ${esc(x.b.name)}</span>
        <span class="s">${esc(x.why)} · ${x.a.rowGoals} + ${x.b.rowGoals} goals shown · never in one match together</span>
      </div></div>`).join('')}</div>
      <p class="dim small">Same man? Merge them in the app: Settings → Data tools → Merge two players.</p>`}
    </div>
  </section>`;
}

function savePicker(opts: GoalCheckPageOptions): string {
  const list = opts.saveOptions ?? [];
  if (list.length < 2) return '';
  const href = (id: number | null) => {
    const q = [id != null ? `saveId=${id}` : null, opts.allSeasons ? 'season=all' : null].filter(Boolean).join('&');
    return q ? `?${q}` : '?';
  };
  const btn = (id: number | null, label: string) => {
    const on = (opts.selectedSaveId ?? null) === id;
    return `<a class="pick${on ? ' on' : ''}" href="${href(id)}"${on ? ' aria-current="page"' : ''}>${esc(label)}</a>`;
  };
  return `<nav class="picker" aria-label="Save">${btn(null, 'All saves')}${list.map((o) => btn(o.id, o.name)).join('')}</nav>`;
}

export function renderGoalCheckPage(saves: GoalCheckSave[], opts: GoalCheckPageOptions = {}): string {
  const seasons = saves.flatMap((sv) => sv.seasons.map((s) => ({ sv, s })));
  const toLook = seasons.reduce((n, x) => n + x.s.report.matches.length, 0);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Goal check — FM Stats Tracker</title>
<style>
/* Tokens lifted from src/index.css (as the duplicate-grounds report). */
:root {
  --bg:#0a0e14; --surface:#111722; --surface-2:#18202e; --line:#29354a; --field:#0c1019;
  --ink:#f3f6fc; --ink-2:#aab6c9; --ink-3:#6b7993; --ink-4:#47536b;
  --accent:#3b6ff5; --pos:#34d399; --gold:#f5c451; --gold-soft:rgba(245,196,81,.14);
  --r-m:16px;
  --font-exp:'Archivo Expanded','Archivo',system-ui,-apple-system,'Segoe UI',sans-serif;
  --font-sans:'Archivo',system-ui,-apple-system,'Segoe UI',sans-serif;
}
@media (prefers-color-scheme: light) {
  :root { --bg:#eef1f7; --surface:#fff; --surface-2:#f4f6fb; --line:#dbe1ec; --field:#eef1f7; --ink:#0f1622; --ink-2:#44506a; --ink-3:#7c889c; --ink-4:#aab2c2; }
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
.bar{height:4px;background:var(--field)}
.bar span{display:block;height:100%;background:var(--pos)}
.cbody{padding:13px;display:flex;flex-direction:column;gap:11px}
.rows{border:1px solid var(--line);border-radius:8px;overflow:hidden}
.row{display:flex;align-items:flex-start;gap:10px;padding:10px 12px;background:var(--field);border-top:1px solid var(--line)}
.row:first-child{border-top:none}
.rdate{flex:none;width:86px;font-size:11.5px;font-weight:700;color:var(--ink-3)}
.rname{flex:1;min-width:0}
.rname .n{display:block;font-size:13.5px;font-weight:700}
.rname .score{color:var(--ink-2);font-variant-numeric:tabular-nums}
.rname .s{display:block;font-size:10.5px;color:var(--ink-3);margin-top:2px}
.chips{display:flex;flex-wrap:wrap;gap:4px;margin-top:5px}
.chip{padding:2px 7px;border-radius:5px;font-size:10px;font-weight:800;background:var(--gold-soft);color:var(--gold)}
.dim{color:var(--ink-3);margin:0}
.small{font-size:11.5px}
.picker{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px}
.pick{padding:6px 12px;border-radius:999px;border:1px solid var(--line);background:var(--surface-2);color:var(--ink-2);font-size:12px;font-weight:700;text-decoration:none}
.pick.on{border-color:var(--accent);color:var(--ink);background:color-mix(in srgb,var(--accent) 18%,var(--surface-2))}
.foot{margin-top:22px;font-size:11.5px;color:var(--ink-4);line-height:1.7}
.foot code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;color:var(--ink-3)}
h2{font-family:var(--font-exp);font-size:11px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:var(--ink-3);margin:6px 0 0}
.tbl{overflow-x:auto;border:1px solid var(--line);border-radius:8px}
table{width:100%;border-collapse:collapse;font-size:12.5px;font-variant-numeric:tabular-nums}
th,td{padding:7px 10px;text-align:right;border-top:1px solid var(--line);white-space:nowrap}
thead th{border-top:none;font-size:10px;letter-spacing:.08em;text-transform:uppercase;color:var(--ink-3);background:var(--field)}
th:first-child,td.nm{text-align:left}
tr.hit td{background:var(--gold-soft)}
.delta{color:var(--gold);font-weight:800;font-size:11px}
</style>
</head>
<body>
<div class="wrap">
  <div class="head">
    <div class="emblem" aria-hidden="true">⚽</div>
    <div style="flex:1;min-width:0">
      <h1>Goal check</h1>
      <div class="sub">${toLook} ${toLook === 1 ? 'match' : 'matches'} to look at${opts.allSeasons ? ' · all seasons' : ' · active season'}</div>
    </div>
  </div>
  ${savePicker(opts)}
  <div class="note">
    The app counts a player's goals from his own row in each match. Each match also keeps a goal list
    (scorer, minute, assister). Where that list adds up to the score it is the likely true count —
    "Likely" uses it, and the player's row elsewhere. Nothing here is changed; it only reports.
  </div>
  ${seasons.length === 0 ? '<p class="dim">No season found.</p>' : seasons.map(({ sv, s }) => seasonSection(sv, s)).join('')}
  <div class="foot">
    Served by <code>GET /api/matches/goal-check</code> — <code>?season=all</code> for every season,
    <code>?saveId=…</code> for one save, <code>?format=json</code> for the raw data.
  </div>
</div>
</body>
</html>`;
}
