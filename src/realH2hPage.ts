/* ──────────────────────────────────────────────────────────────────────────
   realH2hPage — the editor for every real-world head-to-head record,
   served by GET /api/real-h2h (HTML in a browser, JSON to fetch).

   Per club you manage: each opponent's real record (W/D/L, goals, scope,
   as-of, confidence), where it comes from (the note + a Source button),
   your FM meetings with them across every save, and Edit / Reset to the
   researched figure / Delete. Below: the clubs you've met in FM that have
   no real record yet, and a form to add one.

   Same self-contained page style as the duplicate-grounds report. Its
   behaviour is a separate same-origin file (GET /api/real-h2h/editor.js):
   the production CSP blocks inline scripts.
   ────────────────────────────────────────────────────────────────────── */
import { esc } from './stadiumDuplicatesPage.ts';
import type { RealH2h, RealWorldCard } from './realH2h.ts';

export interface EditorRecord {
  row: RealH2h & { is_user_edited: number; updated_at?: string | null };
  card: RealWorldCard | null;
  fm: { played: number; wins: number; draws: number; losses: number } | null;
  /** The research has a figure for this pair (Reset restores it). */
  seeded: boolean;
}

export interface EditorClub {
  team: string;
  records: EditorRecord[];
  /** Opponents met in FM with no real record yet, most meetings first;
   *  `european` = met only in UEFA competitions. */
  missing: Array<{ opponent: string; played: number; european?: boolean }>;
}

export interface EditorData {
  clubs: EditorClub[];
  /** Club names for the add form's suggestions. */
  suggestions: string[];
}

const n = (v: number | null | undefined) => (v == null ? '' : String(v));
const confLabel = (c: RealWorldCard['confidence']) =>
  c === 'user' ? 'Your figures' : c === 'high' ? 'High confidence' : c === 'medium' ? 'Medium confidence' : c === 'low' ? 'Low confidence' : 'No confidence set';

function recordForm(team: string, r: EditorRecord['row'] | null, opponent: string | null): string {
  const field = (name: string, label: string, value: string, wide = false, type = 'text') =>
    `<label class="f${wide ? ' wide' : ''}"><span>${esc(label)}</span><input name="${name}" type="${type}" value="${esc(value)}"${type === 'number' ? ' min="0" step="1" inputmode="numeric"' : ''} /></label>`;
  return `<form class="rw-form" data-team="${esc(team)}">
    ${opponent == null ? field('opponent', 'Opponent', '', true) : `<input type="hidden" name="opponent" value="${esc(opponent)}" />`}
    ${field('wins', 'Won', n(r?.wins), false, 'number')}
    ${field('draws', 'Drawn', n(r?.draws), false, 'number')}
    ${field('losses', 'Lost', n(r?.losses), false, 'number')}
    ${field('goals_for', 'Goals for', n(r?.goals_for), false, 'number')}
    ${field('goals_against', 'Goals against', n(r?.goals_against), false, 'number')}
    ${field('scope', 'Scope (league only / all competitions …)', r?.scope ?? '', true)}
    ${field('as_of', 'As of (2026-11 / 2026-11-06)', r?.as_of ?? '', true)}
    ${field('source_url', 'Source link', r?.source_url ?? '', true, 'url')}
    <label class="f wide"><span>Note — where exactly, what's not included</span><textarea name="source_note" rows="2">${esc(r?.source_note ?? '')}</textarea></label>
    <div class="factions"><button type="submit" class="btn pri">Save</button><span class="status" aria-live="polite"></span></div>
  </form>`;
}

function recordCard(team: string, rec: EditorRecord): string {
  const r = rec.row;
  const c = rec.card;
  const chips = [
    c?.confidence ? `<span class="chip conf-${esc(c.confidence)}">${esc(confLabel(c.confidence))}</span>` : '',
    rec.row.is_user_edited ? '<span class="chip edited">Edited by you</span>' : '',
  ].join('');
  const stats = c
    ? `<div class="stats">
        <span class="big">${c.played}</span>
        <span class="wdl"><b class="w">${c.wins}</b> W · <b class="d">${c.draws}</b> D · <b class="l">${c.losses}</b> L</span>
        <span class="pct">${c.pct.w}% · ${c.pct.d}% · ${c.pct.l}%</span>
        ${c.goals ? `<span class="goals">Goals ${esc(c.goals)}</span>` : '<span class="goals none">No goals in source</span>'}
      </div>
      <div class="bar" aria-hidden="true"><span class="w" style="flex-grow:${c.wins}"></span><span class="d" style="flex-grow:${c.draws}"></span><span class="l" style="flex-grow:${c.losses}"></span></div>`
    : '<div class="stats"><span class="goals none">No W/D/L stored</span></div>';
  const meta = [c?.scope, c?.asOf ? `as of ${c.asOf}` : null].filter(Boolean).map((x) => esc(x)).join(' · ');
  const fm = rec.fm && rec.fm.played > 0
    ? `<div class="fm">Your FM saves: ${rec.fm.played} · W${rec.fm.wins} D${rec.fm.draws} L${rec.fm.losses}${c?.combined ? ` → together ${c.combined.played} · W${c.combined.wins} D${c.combined.draws} L${c.combined.losses}` : ''}</div>`
    : '<div class="fm none">No FM meetings yet</div>';
  const reset = rec.seeded
    ? (r.is_user_edited ? `<button type="button" class="btn ghost" data-action="reset" data-team="${esc(team)}" data-opponent="${esc(r.opponent)}">Reset to research</button>` : '')
    : `<button type="button" class="btn ghost danger" data-action="reset" data-team="${esc(team)}" data-opponent="${esc(r.opponent)}">Delete</button>`;
  return `<article class="card" id="${esc(`rec-${r.opponent}`)}">
    <div class="chead"><h3>${esc(r.opponent)}</h3><div class="chips">${chips}</div></div>
    <div class="cbody">
      ${stats}
      ${meta ? `<div class="meta">${meta}</div>` : ''}
      ${r.source_note ? `<div class="srcnote">${esc(r.source_note)}</div>` : ''}
      ${fm}
      <div class="actions">
        ${r.source_url ? `<a class="btn ghost" href="${esc(r.source_url)}" target="_blank" rel="noreferrer noopener">Source ↗</a>` : '<span class="nosrc">No source</span>'}
        <details class="edit"><summary class="btn ghost">Edit</summary>${recordForm(team, r, r.opponent)}</details>
        ${reset}
      </div>
    </div>
  </article>`;
}

function missingLists(club: EditorClub): string {
  const chip = (m: EditorClub['missing'][number]) =>
    `<button type="button" class="chip fill" data-fill="${esc(m.opponent)}" data-team="${esc(club.team)}">${esc(m.opponent)} <span class="opt">· ${m.played}</span></button>`;
  const home = club.missing.filter((m) => !m.european);
  const away = club.missing.filter((m) => m.european);
  const list = (title: string, items: typeof home) => items.length
    ? `<div class="missing"><div class="mtitle">${esc(title)} <span class="opt">· ${items.length}</span></div><div class="mlist">${items.map(chip).join('')}</div></div>`
    : '';
  return list('Met in FM, no real record yet', home) + list('European opponents, no real record yet', away);
}

export function renderRealH2hPage(data: EditorData): string {
  const total = data.clubs.reduce((s, c) => s + c.records.length, 0);
  const edited = data.clubs.reduce((s, c) => s + c.records.filter((r) => r.row.is_user_edited).length, 0);
  const body = data.clubs.length === 0
    ? '<div class="empty"><div class="big">No clubs yet</div><p>Start a save in the app — its club shows up here.</p></div>'
    : data.clubs.map((club) => `
      <section class="club">
        <h2>${esc(club.team)} <span class="opt">· ${club.records.length} ${club.records.length === 1 ? 'record' : 'records'}</span></h2>
        ${club.records.map((r) => recordCard(club.team, r)).join('')}
        ${missingLists(club)}
        <details class="add" data-team="${esc(club.team)}"><summary class="btn pri">Add a record for ${esc(club.team)}</summary>${recordForm(club.team, null, null)}</details>
      </section>`).join('');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Real-world records — FM Stats Tracker</title>
<style>
:root {
  --bg:#0a0e14; --surface:#111722; --surface-2:#18202e; --surface-3:#202a3a;
  --line:#29354a; --line-soft:#1d2737; --field:#0c1019;
  --ink:#f3f6fc; --ink-2:#aab6c9; --ink-3:#7d8aa3; --ink-4:#56627a;
  --accent:#3b6ff5; --accent-soft:rgba(59,111,245,.16);
  --pos:#34d399; --neg:#f4607a; --gold:#f5c451;
  --pos-soft:rgba(52,211,153,.13); --neg-soft:rgba(244,96,122,.13); --gold-soft:rgba(245,196,81,.14);
  --font-exp:'Archivo Expanded','Archivo',system-ui,-apple-system,'Segoe UI',sans-serif;
  --font-sans:'Archivo',system-ui,-apple-system,'Segoe UI',sans-serif;
}
@media (prefers-color-scheme: light) {
  :root { --bg:#eef1f7; --surface:#fff; --surface-2:#f4f6fb; --surface-3:#e9edf5; --line:#dbe1ec; --line-soft:#e7ebf2; --field:#eef1f7;
    --ink:#0f1622; --ink-2:#44506a; --ink-3:#5f6b82; --ink-4:#8a94a8;
    --gold:#8a5a00; --pos:#0b7a52; --neg:#c22d4a; --gold-soft:rgba(245,196,81,.22); }
}
*{box-sizing:border-box}
html,body{margin:0;padding:0}
body{background:var(--bg);color:var(--ink);font-family:var(--font-sans);font-size:14px;line-height:1.5;padding:28px 16px 70px}
.wrap{max-width:760px;margin:0 auto}
h1{font-family:var(--font-exp);font-size:22px;font-weight:800;margin:0}
h2{font-family:var(--font-exp);font-size:16px;font-weight:800;margin:26px 0 12px}
h3{font-family:var(--font-exp);font-size:15px;font-weight:800;margin:0}
.opt{color:var(--ink-3);font-weight:600}
.sub{font-size:11px;color:var(--ink-3);font-weight:700;letter-spacing:.12em;text-transform:uppercase;margin-top:6px}
.head{padding:18px;border-radius:16px;border:1px solid color-mix(in srgb,var(--gold) 28%,var(--line));
  background:radial-gradient(120% 100% at 14% -10%,var(--gold-soft),transparent 60%),var(--surface-2);margin-bottom:14px}
.note{font-size:12.5px;border-radius:8px;padding:11px 13px;color:var(--ink-2);background:var(--field);border:1px solid var(--line)}
.card{border:1px solid var(--line);border-radius:12px;overflow:hidden;background:var(--surface-2);margin-bottom:12px}
.chead{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:11px 14px;border-bottom:1px solid var(--line);border-top:2px solid var(--gold)}
.chips{display:flex;gap:6px;flex-wrap:wrap;margin-left:auto}
.chip{padding:4px 9px;border-radius:999px;font-size:11px;font-weight:700;background:var(--field);border:1px solid var(--line);color:var(--ink-2)}
.chip.conf-high{color:var(--pos)} .chip.conf-medium{color:var(--gold)} .chip.conf-low{color:var(--neg)}
.chip.edited,.chip.conf-user{color:var(--accent);border-color:color-mix(in srgb,var(--accent) 40%,var(--line))}
.chip.fill{cursor:pointer}
.cbody{padding:13px 14px;display:flex;flex-direction:column;gap:9px}
.stats{display:flex;align-items:baseline;gap:12px;flex-wrap:wrap}
.big{font-family:var(--font-exp);font-size:28px;font-weight:800;line-height:1}
.wdl b.w{color:var(--pos)} .wdl b.d{color:var(--ink-2)} .wdl b.l{color:var(--neg)}
.pct,.goals{font-size:12px;color:var(--ink-3)} .goals.none{font-style:italic}
.bar{display:flex;height:8px;gap:2px;border-radius:4px;overflow:hidden}
.bar span{flex-basis:0;min-width:2px} .bar .w{background:var(--pos)} .bar .d{background:var(--ink-4)} .bar .l{background:var(--neg)}
.meta{font-size:12.5px;color:var(--ink-2)}
.srcnote{font-size:12px;color:var(--ink-3);line-height:1.45}
.fm{font-size:12px;color:var(--gold)} .fm.none{color:var(--ink-4)}
.actions{display:flex;gap:8px;align-items:flex-start;flex-wrap:wrap}
.nosrc{font-size:12px;color:var(--ink-4);padding:9px 0}
.btn{display:inline-flex;align-items:center;justify-content:center;min-height:38px;padding:0 14px;border-radius:6px;border:none;font-family:var(--font-exp);font-weight:800;font-size:12px;letter-spacing:.04em;cursor:pointer;text-decoration:none;list-style:none}
.btn::-webkit-details-marker{display:none}
.btn.pri{background:var(--accent);color:#fff}
.btn.ghost{background:var(--field);border:1px solid var(--line);color:var(--ink-2)}
.btn.danger{color:var(--neg)}
details.edit{flex:1 1 auto} details.edit[open]{flex-basis:100%}
details.add{margin-top:12px}
.rw-form{display:flex;flex-wrap:wrap;gap:10px;margin-top:10px;padding:12px;border:1px solid var(--line);border-radius:10px;background:var(--surface)}
.f{display:flex;flex-direction:column;gap:4px;flex:1 1 90px;font-size:11px;color:var(--ink-3)}
.f.wide{flex-basis:100%}
.f input,.f textarea{background:var(--field);border:1px solid var(--line);border-radius:8px;padding:8px 10px;color:var(--ink);font:14px var(--font-sans)}
.factions{display:flex;align-items:center;gap:10px;width:100%}
.status{font-size:12px;color:var(--ink-3)} .status.ok{color:var(--pos)} .status.err{color:var(--neg)}
.missing{margin-top:10px;padding:12px 14px;border:1px dashed var(--line);border-radius:12px}
.mtitle{font-size:11px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:var(--ink-3);margin-bottom:8px}
.mlist{display:flex;flex-wrap:wrap;gap:6px}
.empty{text-align:center;padding:40px 18px;border:1px solid var(--line);border-radius:12px;background:var(--surface-2)}
.empty .big{font-size:17px}
.foot{margin-top:22px;font-size:11.5px;color:var(--ink-4);line-height:1.7}
.foot code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;color:var(--ink-3)}
</style>
</head>
<body>
<div class="wrap">
  <div class="head">
    <h1>Real-world records</h1>
    <div class="sub">${total} records · ${edited} edited by you</div>
  </div>
  <div class="note">
    The real all-time head-to-head of your club against each opponent — shown in the app's club page,
    the pre-match report and FM's Match Data panel, with your FM meetings added on top.
    Figures you save here are kept; research updates never overwrite them. <b>Reset to research</b>
    brings back the researched figure.
  </div>
  <datalist id="clubs">${data.suggestions.map((s) => `<option value="${esc(s)}"></option>`).join('')}</datalist>
  ${body}
  <div class="foot">
    Served by <code>GET /api/real-h2h</code> — <code>?format=json</code> for the raw rows.
    Saving uses <code>PUT /api/real-h2h</code>; reset / delete <code>POST /api/real-h2h/reset</code>.
  </div>
</div>
<script src="/api/real-h2h/editor.js"></script>
</body>
</html>`;
}

/** The page's behaviour (a separate file: the production CSP blocks inline scripts). */
export const REAL_H2H_PAGE_SCRIPT = String.raw`(function () {
  function send(method, url, body) {
    return fetch(url, { method: method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (j) {
          if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status));
          return j;
        });
      });
  }
  document.querySelectorAll('input[name="opponent"]:not([type="hidden"])').forEach(function (i) { i.setAttribute('list', 'clubs'); });
  document.addEventListener('submit', function (e) {
    var form = e.target;
    if (!form.classList || !form.classList.contains('rw-form')) return;
    e.preventDefault();
    var status = form.querySelector('.status');
    var body = { team_name: form.getAttribute('data-team') };
    new FormData(form).forEach(function (v, k) { body[k] = typeof v === 'string' ? v.trim() : v; });
    status.className = 'status'; status.textContent = 'Saving…';
    send('PUT', '/api/real-h2h', body).then(function () {
      status.className = 'status ok'; status.textContent = 'Saved';
      setTimeout(function () { location.reload(); }, 400);
    }).catch(function (err) { status.className = 'status err'; status.textContent = err.message; });
  });
  document.addEventListener('click', function (e) {
    var t = e.target.closest ? e.target.closest('[data-action="reset"],[data-fill]') : null;
    if (!t) return;
    if (t.hasAttribute('data-fill')) {
      var team = t.getAttribute('data-team');
      var add = Array.prototype.find.call(document.querySelectorAll('details.add'), function (d) { return d.getAttribute('data-team') === team; });
      if (!add) return;
      add.open = true;
      var input = add.querySelector('input[name="opponent"]');
      input.value = t.getAttribute('data-fill');
      add.scrollIntoView({ behavior: 'smooth', block: 'center' });
      var w = add.querySelector('input[name="wins"]'); if (w) w.focus();
      return;
    }
    var what = t.textContent.trim();
    if (!confirm(what + ' — ' + t.getAttribute('data-opponent') + '?')) return;
    t.disabled = true;
    send('POST', '/api/real-h2h/reset', { team_name: t.getAttribute('data-team'), opponent: t.getAttribute('data-opponent') })
      .then(function () { location.reload(); })
      .catch(function (err) { t.disabled = false; alert(err.message); });
  });
})();`;
