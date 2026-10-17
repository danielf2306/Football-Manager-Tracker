/* ──────────────────────────────────────────────────────────────────────────
   birthDatesPage — the players-and-birth-dates report, served by
   GET /api/players/birth-dates (HTML in a browser, JSON to fetch).

   A read-only audit: every player of a save (played for it, or in its
   transfer ledger) with FM id, shirt and birth date — the ones still
   missing a date first — plus rows that may be the same person twice
   (shared surname, or one's name is the other's full name), which is how a
   squad / transfer read that failed to recognise a player would show up.
   Same self-contained page style as the duplicate-grounds report; no
   script, so the production CSP has nothing to block.
   ────────────────────────────────────────────────────────────────────── */
import { esc } from './stadiumDuplicatesPage';
import { normPlayerName } from './pluginEnrich';

export type BirthDatePlayer = {
  id: number;
  name: string;
  fullName: string | null;
  fmId: number | null;
  shirtNumber: number | null;
  birthDate: string | null;
  matches: number;
  /** Marked as a regen in the app — no birth date needed. */
  isRegen?: boolean;
};

export type BirthDateSave = {
  saveId: number;
  saveName: string;
  teamName: string | null;
  players: BirthDatePlayer[];
};

const lastToken = (s: string) => normPlayerName(s).split(' ').pop() ?? '';

/** Pairs that may be one person stored twice: the same full name, or the
 *  same surname where one row has an FM id and the other doesn't (a row
 *  the plugin made or linked next to an older one it didn't recognise).
 *  Two different FM ids are always two people. */
export function possibleDuplicates(players: BirthDatePlayer[]): Array<[BirthDatePlayer, BirthDatePlayer]> {
  const out: Array<[BirthDatePlayer, BirthDatePlayer]> = [];
  for (let i = 0; i < players.length; i++) {
    for (let j = i + 1; j < players.length; j++) {
      const a = players[i], b = players[j];
      if (a.fmId != null && b.fmId != null) continue;
      const sameFull = normPlayerName(a.fullName || a.name) === normPlayerName(b.fullName || b.name);
      const t = lastToken(a.fullName || a.name);
      const sameSurname = t.length >= 3 && t === lastToken(b.fullName || b.name) && (a.fmId != null) !== (b.fmId != null);
      if (sameFull || sameSurname) out.push(a.fmId != null ? [a, b] : [b, a]);
    }
  }
  return out;
}

/** Regens don't need a birth date, so they're never "missing" one. */
export function missingBirthDate(p: BirthDatePlayer): boolean {
  return !p.isRegen && (!p.birthDate || !p.birthDate.trim());
}

function age(birthDate: string | null, today: Date): number | null {
  const d = birthDate ? new Date(birthDate) : null;
  if (!d || Number.isNaN(d.getTime())) return null;
  let a = today.getUTCFullYear() - d.getUTCFullYear();
  const m = today.getUTCMonth() - d.getUTCMonth();
  if (m < 0 || (m === 0 && today.getUTCDate() < d.getUTCDate())) a -= 1;
  return a;
}

function playerRow(p: BirthDatePlayer, today: Date): string {
  const meta = [
    p.shirtNumber != null ? `#${p.shirtNumber}` : null,
    p.fmId != null ? `FM id ${p.fmId}` : 'no FM id',
    `${p.matches} match${p.matches === 1 ? '' : 'es'}`,
    `player ${p.id}`,
  ].filter(Boolean).join(' · ');
  const a = age(p.birthDate, today);
  const right = missingBirthDate(p)
    ? '<span class="chip neg">missing</span>'
    : p.isRegen && !p.birthDate
    ? '<span class="chip">regen</span>'
    : `<span class="bd">${esc(p.birthDate)}</span>${a != null ? `<span class="age">${a}</span>` : ''}`;
  return `<div class="row${missingBirthDate(p) ? ' miss' : ''}">
    <div class="rname"><span class="n">${esc(p.name)}</span>${
      p.fullName && p.fullName !== p.name ? `<span class="f">${esc(p.fullName)}</span>` : ''
    }<span class="s">${esc(meta)}</span></div>
    <div class="rbd">${right}</div>
  </div>`;
}

function saveSection(s: BirthDateSave, today: Date): string {
  const missing = s.players.filter(missingBirthDate);
  const sorted = [...missing, ...s.players.filter((p) => !missingBirthDate(p))];
  const dups = possibleDuplicates(s.players);
  return `<section class="card">
    <div class="chead">
      <span class="ctitle">${esc(s.saveName)}${s.teamName && s.teamName !== s.saveName ? ` · ${esc(s.teamName)}` : ''}</span>
      <span class="conf">${s.players.length} players · ${missing.length} missing</span>
    </div>
    <div class="cbody">
      ${dups.length > 0 ? `<div class="note warn"><b>Maybe the same player twice</b> — check these and merge in the app if so:<br />${
        dups.map((pair) => pair.map((p) => `${esc(p.name)} <span class="dim">(player ${p.id}${p.fmId != null ? `, FM ${p.fmId}` : ''})</span>`).join(' / ')).join('<br />')
      }</div>` : ''}
      ${sorted.length === 0 ? '<p class="dim">No players in this save yet.</p>' : `<div class="rows">${sorted.map((p) => playerRow(p, today)).join('')}</div>`}
    </div>
  </section>`;
}

export function renderBirthDatesPage(saves: BirthDateSave[], today = new Date()): string {
  const total = saves.reduce((n, s) => n + s.players.length, 0);
  const missing = saves.reduce((n, s) => n + s.players.filter(missingBirthDate).length, 0);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Birth dates — FM Stats Tracker</title>
<style>
/* Tokens lifted from src/index.css (as the duplicate-grounds report). */
:root {
  --bg:#0a0e14; --surface:#111722; --surface-2:#18202e; --line:#29354a; --field:#0c1019;
  --ink:#f3f6fc; --ink-2:#aab6c9; --ink-3:#6b7993; --ink-4:#47536b;
  --accent:#3b6ff5; --pos:#34d399; --neg:#f4607a; --warn:#f5b945; --gold:#f5c451;
  --neg-soft:rgba(244,96,122,.13); --warn-soft:rgba(245,185,69,.14); --gold-soft:rgba(245,196,81,.14);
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
.note{font-size:12px;border-radius:8px;padding:11px 13px;line-height:1.6}
.note.warn{color:var(--gold);background:var(--warn-soft);border:1px solid color-mix(in srgb,var(--warn) 32%,transparent)}
.card{border:1px solid var(--line);border-radius:12px;overflow:hidden;background:var(--surface-2);margin-bottom:12px}
.chead{display:flex;align-items:center;gap:9px;padding:10px 13px;border-bottom:1px solid var(--line);border-top:2px solid var(--accent);flex-wrap:wrap}
.ctitle{font-family:var(--font-exp);font-size:11px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:var(--ink-2)}
.conf{margin-left:auto;font-size:10px;color:var(--ink-4);text-transform:uppercase;letter-spacing:.1em;font-weight:700}
.cbody{padding:13px;display:flex;flex-direction:column;gap:11px}
.rows{border:1px solid var(--line);border-radius:8px;overflow:hidden}
.row{display:flex;align-items:center;gap:10px;padding:9px 12px;background:var(--field);border-top:1px solid var(--line)}
.row:first-child{border-top:none}
.row.miss{background:var(--neg-soft)}
.rname{flex:1;min-width:0}
.rname .n{display:block;font-size:13px;font-weight:700}
.rname .f{display:block;font-size:11px;color:var(--ink-2)}
.rname .s{display:block;font-size:10.5px;color:var(--ink-3);margin-top:1px}
.rbd{flex:none;display:flex;align-items:center;gap:7px;font-size:12px;font-variant-numeric:tabular-nums}
.bd{color:var(--ink-2)}
.age{font-family:var(--font-exp);font-weight:800;font-size:12px;min-width:22px;text-align:right}
.chip{padding:3px 8px;border-radius:5px;font-size:10.5px;font-weight:800;text-transform:uppercase;letter-spacing:.06em}
.chip{background:var(--field);color:var(--ink-3);border:1px solid var(--line)}
.chip.neg{background:var(--neg-soft);color:var(--neg);border:1px solid color-mix(in srgb,var(--neg) 35%,transparent)}
.dim{color:var(--ink-3)}
.foot{margin-top:22px;font-size:11.5px;color:var(--ink-4);line-height:1.7}
.foot code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;color:var(--ink-3)}
</style>
</head>
<body>
<div class="wrap">
  <div class="head">
    <div class="emblem" aria-hidden="true">🎂</div>
    <div style="flex:1;min-width:0">
      <h1>Birth dates</h1>
      <div class="sub">${total} players · ${missing} missing a birth date</div>
    </div>
  </div>
  ${saves.map((s) => saveSection(s, today)).join('')}
  <div class="foot">
    Served by <code>GET /api/players/birth-dates</code> — add <code>?format=json</code> for the raw data,
    <code>?saveId=…</code> for one save. Read-only: add a birth date or merge players in the app.
  </div>
</div>
</body>
</html>`;
}
