/* ──────────────────────────────────────────────────────────────────────────
   coveragePage — the "missing in-game data" report, served by
   GET /api/matches/missing-data (HTML in a browser, JSON to fetch).

   Same list as the plugin screen's "Missing in-game data": every match of
   a season still lacking ratings, minutes, both teams' stats, the Advanced
   Stats tab or player stats (src/matchCoverage.ts), with the FM screens to
   open for it. Read-only, self-contained, no script — the same style as
   the birth-dates and duplicate-grounds reports.
   ────────────────────────────────────────────────────────────────────── */
import { esc } from './stadiumDuplicatesPage';
import { GAP_LABEL, type CoverageGap } from './matchCoverage';

export interface CoverageMatch {
  id: number;
  date: string | null;
  opponent: string;
  competition: string;
  venue: string;
  goalsFor: number;
  goalsAgainst: number;
  gaps: CoverageGap[];
  screens: string[];
}

export interface CoverageSeason {
  season: { id: number; name: string };
  total: number;
  complete: number;
  playerStatsInUse: boolean;
  matches: CoverageMatch[];
}

export interface CoverageSave {
  saveId: number;
  saveName: string;
  teamName: string | null;
  seasons: CoverageSeason[];
}

function shortDate(d: string | null): string {
  if (!d) return '—';
  const x = new Date(`${d}T00:00:00Z`);
  return Number.isNaN(x.getTime()) ? d : x.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

function matchRow(m: CoverageMatch): string {
  return `<div class="row">
    <div class="rdate">${esc(shortDate(m.date))}</div>
    <div class="rname">
      <span class="n">${m.venue === 'away' ? '@ ' : 'vs '}${esc(m.opponent)} <span class="score">${m.goalsFor}-${m.goalsAgainst}</span></span>
      <span class="s">${esc(m.competition)}</span>
      <span class="chips">${m.gaps.map((g) => `<span class="chip">${esc(GAP_LABEL[g])}</span>`).join('')}</span>
      <span class="s">In FM: ${esc(m.screens.join(' → '))}</span>
    </div>
  </div>`;
}

function seasonSection(save: CoverageSave, s: CoverageSeason): string {
  const pct = s.total > 0 ? Math.round((s.complete / s.total) * 100) : 100;
  return `<section class="card">
    <div class="chead">
      <span class="ctitle">${esc(save.teamName ?? save.saveName)} · ${esc(s.season.name)}</span>
      <span class="conf">${s.complete}/${s.total} complete · ${pct}%</span>
    </div>
    <div class="bar" aria-hidden="true"><span style="width:${pct}%"></span></div>
    <div class="cbody">
      ${s.matches.length === 0
        ? '<p class="dim">Every match has its in-game data. 🎉</p>'
        : `<div class="rows">${s.matches.map(matchRow).join('')}</div>`}
      ${!s.playerStatsInUse ? '<p class="dim small">Player stats aren\'t counted yet — no match this season has them. Once one does, the rest show as missing too.</p>' : ''}
    </div>
  </section>`;
}

export interface CoveragePageOptions {
  allSeasons?: boolean;
  /** The saves to pick from (buttons on top); the current one is selectedSaveId, null = all. */
  saveOptions?: Array<{ id: number; name: string }>;
  selectedSaveId?: number | null;
}

/** "All saves" + one button per save, keeping ?season=all. */
function savePicker(opts: CoveragePageOptions): string {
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

export function renderCoveragePage(saves: CoverageSave[], opts: CoveragePageOptions = {}): string {
  const seasons = saves.flatMap((sv) => sv.seasons.map((s) => ({ sv, s })));
  const missing = seasons.reduce((n, x) => n + x.s.matches.length, 0);
  const total = seasons.reduce((n, x) => n + x.s.total, 0);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Missing match data — FM Stats Tracker</title>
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
</style>
</head>
<body>
<div class="wrap">
  <div class="head">
    <div class="emblem" aria-hidden="true">🧩</div>
    <div style="flex:1;min-width:0">
      <h1>Missing match data</h1>
      <div class="sub">${missing} of ${total} matches to complete${opts.allSeasons ? ' · all seasons' : ' · active season'}</div>
    </div>
  </div>
  ${savePicker(opts)}
  <div class="note">
    Open the match in FM (fixtures → the result), then press the dump key (INS) on each screen listed.
    Only what's missing is filled — nothing saved is overwritten. Reload this page to see the list shrink.
  </div>
  ${seasons.length === 0 ? '<p class="dim">No season found.</p>' : seasons.map(({ sv, s }) => seasonSection(sv, s)).join('')}
  <div class="foot">
    Served by <code>GET /api/matches/missing-data</code> — <code>?season=all</code> for every season,
    <code>?saveId=…</code> for one save, <code>?format=json</code> for the raw data.
  </div>
</div>
</body>
</html>`;
}
