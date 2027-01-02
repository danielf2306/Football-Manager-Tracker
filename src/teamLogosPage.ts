/* ──────────────────────────────────────────────────────────────────────────
   teamLogosPage — a page to put a crest on any club, served by
   GET /api/team-logos/manage (HTML in a browser, JSON to fetch).

   Every club the app knows (opponents in matches, league tables, your own
   spells, clubs that already have a crest), the ones without a crest first.
   Each row takes an image file (or a pasted image), shrinks it in the
   browser to 256 px and stores it through PUT /api/teams/:team/logo — the
   route the club page's own crest picker uses. Remove = DELETE.
   "From FM" (one club, or every club at the top) asks for FM's own crest
   again — POST /api/team-logos/from-fm; it replaces the app's crest on the
   Bridge's next picture upload (every 10 minutes while FM runs).

   Its behaviour is a separate same-origin file (/api/team-logos/manage.js):
   the production CSP blocks inline scripts.
   ────────────────────────────────────────────────────────────────────── */
import { esc } from './stadiumDuplicatesPage.ts';

export interface LogoClub {
  team: string;
  /** Matches against them across every save. */
  matches: number;
  /** When the crest last changed; null = no crest. */
  updatedAt: string | null;
  /** Asked for again from FM, still waiting for the Bridge's next upload (src/crestReplace.ts). */
  fromFm?: boolean;
}

export function logoUrl(team: string, updatedAt: string | null): string {
  return `/api/teams/${encodeURIComponent(team)}/logo${updatedAt ? `?v=${encodeURIComponent(updatedAt)}` : ''}`;
}

/** No crest first, then most matches, then name. */
export function orderLogoClubs(clubs: LogoClub[]): LogoClub[] {
  return [...clubs].sort((a, b) =>
    Number(a.updatedAt != null) - Number(b.updatedAt != null)
    || b.matches - a.matches
    || a.team.localeCompare(b.team));
}

export function renderTeamLogosPage(clubs: LogoClub[]): string {
  const ordered = orderLogoClubs(clubs);
  const missing = ordered.filter((c) => !c.updatedAt).length;
  const waiting = ordered.filter((c) => c.fromFm).length;
  const rows = ordered.map((c) => `
    <li class="row${c.updatedAt ? '' : ' none'}" data-team="${esc(c.team)}" data-key="${esc(c.team.toLowerCase())}">
      <div class="crest">${c.updatedAt ? `<img src="${esc(logoUrl(c.team, c.updatedAt))}" alt="">` : '<span>?</span>'}</div>
      <div class="name"><b>${esc(c.team)}</b><small>${c.matches > 0 ? `${c.matches} match${c.matches === 1 ? '' : 'es'}` : 'no matches'}${c.updatedAt ? '' : ' · no crest'}<span class="wait"${c.fromFm ? '' : ' hidden'}> · waiting for FM</span></small></div>
      <div class="acts"><label class="btn">Choose image<input type="file" accept="image/*" hidden></label>
      <button class="btn fm" type="button" title="Take this club's crest again from FM's graphics">From FM</button>
      <button class="btn del" type="button"${c.updatedAt ? '' : ' hidden'}>Remove</button>
      <span class="msg"></span></div>
    </li>`).join('');
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Club crests</title>
<style>
:root{--bg:#0a0e14;--surface:#111722;--surface-2:#18202e;--line:#29354a;--ink:#f3f6fc;--ink-2:#aab6c9;--ink-3:#7d8aa3;--accent:#3b6ff5;--pos:#34d399;--neg:#f4607a;--gold:#f5c451}
@media (prefers-color-scheme: light){:root{--bg:#eef1f7;--surface:#fff;--surface-2:#f4f6fb;--line:#dbe1ec;--ink:#0c1220;--ink-2:#46536b;--ink-3:#6b7890}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.4 system-ui,-apple-system,'Segoe UI',sans-serif}
main{max-width:860px;margin:0 auto;padding:20px 14px 60px}h1{font-size:20px;margin:0 0 4px}p.sub{color:var(--ink-3);margin:0 0 14px}
.bar{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px}
input[type=search],input[type=text]{flex:1;min-width:180px;padding:9px 11px;border-radius:9px;border:1px solid var(--line);background:var(--surface);color:var(--ink);font:inherit}
ul{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px}
.row{display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding:8px 10px;border-radius:11px;background:var(--surface);border:1px solid var(--line)}
.row.none{border-color:color-mix(in srgb,var(--gold) 45%,var(--line))}.row.drop{outline:2px dashed var(--accent)}
.crest{width:44px;height:44px;flex:none;display:grid;place-items:center;border-radius:9px;background:var(--surface-2)}
.crest img{max-width:40px;max-height:40px}.crest span{color:var(--ink-3);font-weight:700}
.name{flex:1 1 200px;min-width:0}.name b{display:block;overflow-wrap:anywhere}
.acts{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
@media (max-width:640px){.name{flex-basis:calc(100% - 60px)}.acts{width:100%;padding-left:54px}}.name small{color:var(--ink-3)}
.btn{cursor:pointer;padding:7px 11px;border-radius:8px;border:1px solid var(--line);background:var(--surface-2);color:var(--ink);font:inherit;font-weight:600;white-space:nowrap}
.btn.del{color:var(--neg)}.msg{font-size:12px;color:var(--ink-3);min-width:60px}.msg.ok{color:var(--pos)}.msg.err{color:var(--neg)}
.hint{color:var(--ink-3);font-size:12px;margin-top:14px}.wait{color:var(--gold)}
.fmbar{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:12px;padding:10px;border-radius:11px;background:var(--surface);border:1px solid var(--line)}.fmbar span{color:var(--ink-3);font-size:12px;flex:1 1 220px}
</style></head><body><main>
<h1>Club crests</h1>
<p class="sub">${ordered.length} clubs · ${missing} without a crest. Choose an image, drop one on a row, or click a row and paste (Ctrl+V).</p>
<div class="bar">
  <input type="search" id="q" placeholder="Search clubs…" autocomplete="off">
  <input type="text" id="newTeam" placeholder="Another club (exact name)…" autocomplete="off">
  <button class="btn" id="add" type="button">Add</button>
</div>
<div class="fmbar">
  <button class="btn" id="allFm" type="button">Take every crest again from FM</button>
  <button class="btn" id="cancelFm" type="button"${waiting ? '' : ' hidden'}>Cancel (${waiting} waiting)</button>
  <span id="fmMsg">A crest taken from FM replaces the one here — your own uploads too. It comes in with FMTrackerBridge's next picture upload (every 10 minutes while FM runs).</span>
</div>
<ul id="list">${rows}</ul>
<p class="hint">Images are shrunk to 256 px in the browser before they are saved. A crest is matched by the club's name as the app shows it.</p>
</main><script src="/api/team-logos/manage.js"></script></body></html>`;
}

export const TEAM_LOGOS_PAGE_SCRIPT = String.raw`(function () {
  var list = document.getElementById('list');
  var selected = null;
  function say(row, text, cls) { var m = row.querySelector('.msg'); m.textContent = text; m.className = 'msg' + (cls ? ' ' + cls : ''); }
  function shrink(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        var max = 256, s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        var c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.naturalWidth * s)); c.height = Math.max(1, Math.round(img.naturalHeight * s));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        var out = c.toDataURL('image/png');
        if (out.length > 290 * 1024) out = c.toDataURL('image/webp', 0.9);
        resolve(out);
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('Not an image')); };
      img.src = url;
    });
  }
  function upload(row, file) {
    if (!file || !/^image\//.test(file.type)) { say(row, 'Not an image', 'err'); return; }
    var team = row.getAttribute('data-team');
    say(row, 'Saving…');
    shrink(file).then(function (dataUrl) {
      return fetch('/api/teams/' + encodeURIComponent(team) + '/logo', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin',
        body: JSON.stringify({ logo_data_url: dataUrl })
      }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (b) { if (!r.ok) throw new Error(b.error || ('HTTP ' + r.status)); }); });
    }).then(function () {
      row.querySelector('.crest').innerHTML = '<img alt="" src="/api/teams/' + encodeURIComponent(team) + '/logo?v=' + Date.now() + '">';
      row.classList.remove('none'); row.querySelector('.del').hidden = false;
      say(row, 'Saved', 'ok');
    }).catch(function (e) { say(row, e.message || 'Failed', 'err'); });
  }
  function remove(row) {
    var team = row.getAttribute('data-team');
    if (!confirm('Remove the crest of ' + team + '?')) return;
    fetch('/api/teams/' + encodeURIComponent(team) + '/logo', { method: 'DELETE', credentials: 'same-origin' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); })
      .then(function () { row.querySelector('.crest').innerHTML = '<span>?</span>'; row.classList.add('none'); row.querySelector('.del').hidden = true; say(row, 'Removed', 'ok'); })
      .catch(function (e) { say(row, e.message || 'Failed', 'err'); });
  }
  function fromFm(body) {
    return fetch('/api/team-logos/from-fm', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify(body)
    }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (b) { if (!r.ok) throw new Error(b.error || ('HTTP ' + r.status)); return b; }); });
  }
  function waiting(n) { var c = document.getElementById('cancelFm'); c.hidden = !n; c.textContent = 'Cancel (' + n + ' waiting)'; }
  function askFm(row) {
    var team = row.getAttribute('data-team');
    say(row, 'Asking…');
    fromFm({ teams: [team] }).then(function (b) { row.querySelector('.wait').hidden = false; say(row, 'Waiting for FM', 'ok'); waiting(b.waiting); })
      .catch(function (e) { say(row, e.message || 'Failed', 'err'); });
  }
  function wire(row) {
    row.querySelector('.fm').addEventListener('click', function (e) { e.stopPropagation(); askFm(row); });
    row.querySelector('input[type=file]').addEventListener('change', function (e) { upload(row, e.target.files[0]); e.target.value = ''; });
    row.querySelector('.del').addEventListener('click', function () { remove(row); });
    row.addEventListener('click', function () { selected = row; });
    row.addEventListener('dragover', function (e) { e.preventDefault(); row.classList.add('drop'); });
    row.addEventListener('dragleave', function () { row.classList.remove('drop'); });
    row.addEventListener('drop', function (e) { e.preventDefault(); row.classList.remove('drop'); upload(row, e.dataTransfer.files[0]); });
  }
  Array.prototype.forEach.call(list.querySelectorAll('.row'), wire);
  document.addEventListener('paste', function (e) {
    if (!selected || !e.clipboardData) return;
    var item = Array.prototype.find.call(e.clipboardData.items, function (i) { return /^image\//.test(i.type); });
    if (item) { e.preventDefault(); upload(selected, item.getAsFile()); }
  });
  document.getElementById('q').addEventListener('input', function (e) {
    var q = e.target.value.trim().toLowerCase();
    Array.prototype.forEach.call(list.querySelectorAll('.row'), function (r) { r.hidden = q && r.getAttribute('data-key').indexOf(q) < 0; });
  });
  document.getElementById('allFm').addEventListener('click', function () {
    if (!confirm('Take every club\'s crest again from FM? Each replaces the crest here, your own uploads too.')) return;
    var msg = document.getElementById('fmMsg');
    msg.textContent = 'Asking…';
    fromFm({ all: true }).then(function (b) {
      Array.prototype.forEach.call(list.querySelectorAll('.wait'), function (w) { w.hidden = false; });
      msg.textContent = b.waiting + ' clubs wait for FM — they come in with FMTrackerBridge\'s next picture upload.'; waiting(b.waiting);
    }).catch(function (e) { msg.textContent = e.message || 'Failed'; });
  });
  document.getElementById('cancelFm').addEventListener('click', function () {
    fetch('/api/team-logos/from-fm', { method: 'DELETE', credentials: 'same-origin' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); })
      .then(function () { Array.prototype.forEach.call(list.querySelectorAll('.wait'), function (w) { w.hidden = true; }); waiting(0); document.getElementById('fmMsg').textContent = 'Cancelled.'; })
      .catch(function (e) { document.getElementById('fmMsg').textContent = e.message || 'Failed'; });
  });
  document.getElementById('add').addEventListener('click', function () {
    var input = document.getElementById('newTeam'), team = input.value.trim();
    if (!team) return;
    var li = document.createElement('li');
    li.className = 'row none'; li.setAttribute('data-team', team); li.setAttribute('data-key', team.toLowerCase());
    li.innerHTML = '<div class="crest"><span>?</span></div><div class="name"><b></b><small>new · no crest</small></div>'
      + '<div class="acts"><label class="btn">Choose image<input type="file" accept="image/*" hidden></label><button class="btn fm" type="button">From FM</button><button class="btn del" type="button" hidden>Remove</button><span class="msg"></span></div>';
    li.querySelector('small').innerHTML = 'new · no crest<span class="wait" hidden> · waiting for FM</span>';
    li.querySelector('b').textContent = team;
    list.insertBefore(li, list.firstChild); wire(li); selected = li; input.value = '';
  });
})();`;
