/* ──────────────────────────────────────────────────────────────────────────
   playerUnify — one person, two player rows, one per FM version.

   players is global (one row per person across every save), keyed by its
   unique name. A new FM can name a man differently: FM26's report rows
   showed his shirt name ("Pedro Brazão"), FM27's show initial + surname
   ("P. Brazão" → "Brazão", as the plugin keys it). With no FM id on the
   FM26 row to tie them, the FM27 save got a second, empty "Brazão" — no
   photo, no nation, no history.

   This finds those pairs — a player seen only in the newer version's saves
   next to one seen only in the older's — and GET /api/players/unify shows
   them as a page with a button per pair. Merging (POST /api/players/unify,
   server.ts) folds the newer row into the older one, so the person keeps
   his photo, nation, birth date … and gains the new save's matches, and
   remembers the newer name and FM id so the next upload lands on him.

   Nothing merges by itself: a surname match is a guess (two Cohens).
   Pure — tested in playerUnify.test.ts.
   ────────────────────────────────────────────────────────────────────── */

import { esc, escJsonForAttr } from './stadiumDuplicatesPage';

export interface UnifyPlayer {
  id: number;
  name: string;
  fullName: string | null;
  fmId: number | null;
  /** Matches played per FM version ("FM26" → 35). */
  apps: Record<string, number>;
  hasPhoto: boolean;
  nation: string | null;
  birthDate: string | null;
  position: string | null;
  shirt: number | null;
}

export type UnifyReason = 'fm_id' | 'full_name' | 'name';

export interface UnifyCandidate {
  /** The older version's row — the one that stays. */
  keep: UnifyPlayer;
  /** The newer version's row — folded into `keep`. */
  merge: UnifyPlayer;
  reason: UnifyReason;
  /** Same FM id or same full name: as good as certain. A name match isn't. */
  sure: boolean;
}

export const REASON_LABEL: Record<UnifyReason, string> = {
  fm_id: 'Same FM id',
  full_name: 'Same full name',
  name: 'Name match — check it',
};

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const tokens = (s: string) => norm(s).split(' ').filter(Boolean);

/** "Brazão" ~ "Pedro Brazão" ~ "P. Brazão": the shorter name's words end
 *  the longer one's, and a lone initial agrees with the word it stands for. */
export function namesMatch(a: string, b: string): boolean {
  const [x, y] = [tokens(a), tokens(b)].sort((p, q) => p.length - q.length);
  if (x.length === 0) return false;
  if (x.join(' ') === y.join(' ')) return true;
  // The shorter one's surname part must be whole words of the longer one's end.
  const xs = x.filter((t) => t.length > 1);
  if (xs.length === 0) return false;
  const tail = y.slice(y.length - xs.length);
  if (tail.join(' ') !== xs.join(' ')) return false;
  // "P. Brazão" vs "Pedro Brazão": the initial has to fit.
  const initial = x.find((t) => t.length === 1);
  const rest = y.slice(0, y.length - xs.length);
  return !initial || rest.some((t) => t.startsWith(initial));
}

export const pairKey = (keepId: number, mergeId: number) => `${keepId}:${mergeId}`;

/**
 * Every likely pair between a player seen only in `newer`'s saves and one
 * seen only in `older`'s — by FM id, by full name, or by name. Sure pairs
 * first; a ruled-apart pair (`dismissed`, pairKey) isn't offered again.
 */
export function crossVersionCandidates(
  players: UnifyPlayer[],
  newer: string,
  older: string,
  dismissed: Set<string> = new Set(),
): UnifyCandidate[] {
  const only = (p: UnifyPlayer, v: string, not: string) => (p.apps[v] ?? 0) > 0 && !((p.apps[not] ?? 0) > 0);
  const olds = players.filter((p) => only(p, older, newer));
  const news = players.filter((p) => only(p, newer, older));
  const out: UnifyCandidate[] = [];
  for (const n of news) {
    for (const o of olds) {
      if (dismissed.has(pairKey(o.id, n.id))) continue;
      let reason: UnifyReason | null = null;
      if (n.fmId != null && o.fmId != null && n.fmId === o.fmId) reason = 'fm_id';
      else if (n.fullName && o.fullName && norm(n.fullName) === norm(o.fullName)) reason = 'full_name';
      else if (
        namesMatch(n.name, o.name)
        || (o.fullName && namesMatch(n.name, o.fullName))
        || (n.fullName && namesMatch(n.fullName, o.name))
      ) reason = 'name';
      if (reason) out.push({ keep: o, merge: n, reason, sure: reason !== 'name' });
    }
  }
  return out.sort((a, b) => Number(b.sure) - Number(a.sure) || a.merge.name.localeCompare(b.merge.name));
}

/** The keep row's empty fields the merged row can fill — what the merge
 *  will carry over (the photo moves with the stats in server.ts). */
export function fieldsToFill(keep: Record<string, unknown>, merge: Record<string, unknown>, fields: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of fields) {
    const empty = (v: unknown) => v == null || v === '';
    if (empty(keep[f]) && !empty(merge[f])) out[f] = merge[f];
  }
  return out;
}

// ── the page ────────────────────────────────────────────────────────────

function facts(p: UnifyPlayer, version: string): string {
  const bits = [
    `${p.apps[version] ?? 0} ${version} match${(p.apps[version] ?? 0) === 1 ? '' : 'es'}`,
    p.hasPhoto ? 'photo' : 'no photo',
    p.nation,
    p.birthDate ? `born ${p.birthDate}` : null,
    p.position,
    p.shirt != null ? `#${p.shirt}` : null,
    p.fmId != null ? `FM id ${p.fmId}` : null,
  ].filter(Boolean);
  return bits.map((b) => esc(b)).join(' · ');
}

export function renderUnifyPage(candidates: UnifyCandidate[], newer: string, older: string, dismissedCount: number): string {
  const cards = candidates.map((c, i) => `
  <div class="card${c.sure ? ' high' : ''}" data-index="${i}">
    <div class="chead">
      <span class="count">${i + 1}</span>
      <span class="ctitle">${esc(c.merge.name)} → ${esc(c.keep.name)}</span>
      <span class="conf">${esc(REASON_LABEL[c.reason])}</span>
    </div>
    <div class="cbody">
      <div class="rows">
        <div class="row keep"><div class="rname"><span class="n">${esc(c.keep.name)} <span class="tag">${esc(older)} · stays</span></span>
          <span class="s">${facts(c.keep, older)}${c.keep.fullName ? ` · ${esc(c.keep.fullName)}` : ''}</span></div></div>
        <div class="row"><div class="rname"><span class="n">${esc(c.merge.name)} <span class="tag">${esc(newer)} · folded in</span></span>
          <span class="s">${facts(c.merge, newer)}${c.merge.fullName ? ` · ${esc(c.merge.fullName)}` : ''}</span></div></div>
      </div>
      <div class="actions">
        <button type="button" class="btn pri" data-action="merge" data-pair='${escJsonForAttr({ keepId: c.keep.id, mergeId: c.merge.id })}'>Same player — merge</button>
        <button type="button" class="btn ghost" data-action="dismiss" data-pair='${escJsonForAttr({ keepId: c.keep.id, mergeId: c.merge.id })}'>Not the same</button>
        <span class="status" data-status="${i}"></span>
      </div>
    </div>
  </div>`).join('');

  const body = candidates.length > 0 ? cards : `
  <div class="empty"><div class="big">Nothing to unify</div>
    <p>No player seen only in ${esc(newer)} looks like one seen only in ${esc(older)}.</p></div>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Unify players ${esc(older)} ↔ ${esc(newer)} — FM Stats Tracker</title>
<style>
:root {
  --bg:#0a0e14; --surface:#111722; --surface-2:#18202e; --line:#29354a; --field:#0c1019;
  --ink:#f3f6fc; --ink-2:#aab6c9; --ink-3:#6b7993; --ink-4:#47536b;
  --accent:#3b6ff5; --accent-soft:rgba(59,111,245,.16); --pos:#34d399; --neg:#f4607a; --gold:#f5c451; --gold-soft:rgba(245,196,81,.14);
  --font-exp:'Archivo Expanded','Archivo',system-ui,-apple-system,'Segoe UI',sans-serif;
  --font-sans:'Archivo',system-ui,-apple-system,'Segoe UI',sans-serif;
}
@media (prefers-color-scheme: light) {
  :root { --bg:#eef1f7; --surface:#fff; --surface-2:#f4f6fb; --line:#dbe1ec; --field:#eef1f7; --ink:#0f1622; --ink-2:#44506a; --ink-3:#7c889c; --ink-4:#aab2c2; }
}
*{box-sizing:border-box} html,body{margin:0;padding:0}
body{background:var(--bg);color:var(--ink);font-family:var(--font-sans);font-size:14px;line-height:1.5;padding:28px 16px 70px}
.wrap{max-width:760px;margin:0 auto}
h1{font-family:var(--font-exp);font-size:22px;font-weight:800;margin:0}
.sub{font-size:11px;color:var(--ink-3);font-weight:700;letter-spacing:.12em;text-transform:uppercase;margin:6px 0 14px}
.note{font-size:12px;border-radius:8px;padding:11px 13px;margin-bottom:12px;color:var(--ink-2);background:var(--field);border:1px solid var(--line)}
.card{border:1px solid var(--line);border-radius:12px;overflow:hidden;background:var(--surface-2);margin-bottom:12px}
.chead{display:flex;align-items:center;gap:9px;padding:10px 13px;border-bottom:1px solid var(--line);border-top:2px solid var(--gold)}
.card.high .chead{border-top-color:var(--accent)}
.count{display:grid;place-items:center;width:20px;height:20px;border-radius:5px;background:var(--gold-soft);color:var(--gold);font-size:11px;font-weight:800;flex:none}
.card.high .count{background:var(--accent-soft);color:var(--accent)}
.ctitle{font-family:var(--font-exp);font-size:11px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--ink-2);min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.conf{margin-left:auto;font-size:10px;color:var(--ink-4);text-transform:uppercase;letter-spacing:.1em;font-weight:700;flex:none}
.cbody{padding:13px;display:flex;flex-direction:column;gap:11px}
.rows{border:1px solid var(--line);border-radius:8px;overflow:hidden}
.row{padding:10px 12px;background:var(--field);border-top:1px solid var(--line)} .row:first-child{border-top:none}
.row.keep{background:var(--surface-2)}
.rname .n{display:block;font-size:13px;font-weight:700}
.rname .s{display:block;font-size:10.5px;color:var(--ink-3);margin-top:2px}
.tag{font-size:10px;font-weight:700;color:var(--ink-3);margin-left:6px}
.actions{display:flex;gap:9px;align-items:center;flex-wrap:wrap}
.btn{height:38px;padding:0 14px;border-radius:6px;border:none;font-family:var(--font-exp);font-weight:800;font-size:12px;cursor:pointer}
.btn.pri{background:var(--accent);color:#fff} .btn.ghost{background:var(--field);border:1px solid var(--line);color:var(--ink-2)}
.btn:disabled{opacity:.55;cursor:not-allowed}
.status{font-size:11.5px;color:var(--ink-3);font-weight:600} .status.ok{color:var(--pos)} .status.err{color:var(--neg)}
.empty{text-align:center;padding:40px 18px;border:1px solid var(--line);border-radius:12px;background:var(--surface-2)}
.empty .big{font-family:var(--font-exp);font-size:17px;font-weight:800} .empty p{color:var(--ink-3);font-size:12.5px;margin:8px 0 0}
.foot{margin-top:22px;font-size:11.5px;color:var(--ink-4);line-height:1.7}
.foot code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;color:var(--ink-3)}
</style>
</head>
<body>
<div class="wrap">
  <h1>Unify players · ${esc(older)} ↔ ${esc(newer)}</h1>
  <div class="sub">${candidates.length} to review${dismissedCount > 0 ? ` · ${dismissedCount} ruled apart` : ''}</div>
  <div class="note">
    The same person can arrive in ${esc(newer)} under another name, as a second, empty player.
    <b>Same player — merge</b> folds the ${esc(newer)} row into the ${esc(older)} one: his photo, nation,
    birth date and history stay, the ${esc(newer)} matches join them, and his ${esc(newer)} name and FM id
    are remembered so the next match lands on him. <b>Not the same</b> is remembered too.
  </div>
  ${body}
  <div class="foot">
    Served by <code>GET /api/players/unify</code> — <code>?newer=FM27&amp;older=FM26</code> picks the versions,
    <code>?format=json</code> gives the raw pairs.
  </div>
</div>
<script src="/api/players/unify.js"></script>
</body>
</html>`;
}

/** Served as its own file (GET /api/players/unify.js): the production CSP
 *  blocks inline scripts — see DUPLICATES_PAGE_SCRIPT. */
export const UNIFY_PAGE_SCRIPT = String.raw`(function () {
  function post(url, body) {
    return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (j) {
          if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status));
          return j;
        });
      });
  }
  document.addEventListener('click', function (ev) {
    var btn = ev.target.closest('button[data-action]');
    if (!btn) return;
    var card = btn.closest('.card');
    var status = card.querySelector('.status');
    var pair = JSON.parse(btn.getAttribute('data-pair'));
    var merge = btn.getAttribute('data-action') === 'merge';
    card.querySelectorAll('button').forEach(function (b) { b.disabled = true; });
    status.textContent = merge ? 'Merging…' : 'Saving…';
    status.className = 'status';
    post(merge ? '/api/players/unify' : '/api/players/unify/dismiss', pair)
      .then(function (j) {
        status.textContent = merge ? ('Merged · ' + (j.matchesMoved || 0) + ' matches moved' + (j.filled && j.filled.length ? ' · filled ' + j.filled.join(', ') : '')) : 'Kept apart';
        status.className = 'status ok';
        setTimeout(function () { location.reload(); }, 1100);
      })
      .catch(function (e) {
        card.querySelectorAll('button').forEach(function (b) { b.disabled = false; });
        status.textContent = e.message || 'Something went wrong';
        status.className = 'status err';
      });
  });
})();`;
