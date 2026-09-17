/* ──────────────────────────────────────────────────────────────────────────
   The "players without a photo" report — GET /api/players/photos/missing.

   Like the duplicate-grounds report, it takes its decision inline: every row
   has an Add photo button that picks a file, downsizes it in the browser and
   PUTs it to /api/players/:id/photo — the same endpoint and the same 128 px
   WEBP the in-app uploader uses, so a photo added here is byte-identical to
   one added from Edit Player.

   The behaviour is served separately (GET .../missing.js) because the
   production CSP is `script-src 'self'` with no 'unsafe-inline'. An inline
   <script> would be blocked outright and every button would go dead — and
   silently, because the CSP is relaxed in development.
   ────────────────────────────────────────────────────────────────────── */

export type MissingPhotoRow = {
  id: number;
  name: string;
  position: string | null;
  shirt_number: number | null;
  is_youth: boolean;
  retired: boolean;
  apps: number;
  goals: number;
  assists: number;
  last_match: string | null;
  /** Saves this player has appeared in. Players are global — one row shared
   *  by every save — so a photo added once covers all of them. */
  saveIds?: number[];
};

export type SaveTally = {
  id: number;
  name: string;
  archived: boolean;
  total: number;
  withPhoto: number;
  missingCount: number;
};

export type MissingPhotosData = {
  scope: string;
  saveId: number | null;
  total: number;
  withPhoto: number;
  missingCount: number;
  missing: MissingPhotoRow[];
  saves?: SaveTally[];
  /** Which chip starts selected. null = All saves. */
  activeSaveId?: number | null;
};

const esc = (v: unknown) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

export function renderMissingPhotosPage(p: MissingPhotosData): string {
  const pct = p.total > 0 ? Math.round((p.withPhoto / p.total) * 100) : 0;

  // Save filter. Only worth showing when there is more than one save to
  // choose between — with a single save every chip would say the same thing.
  const tallies = p.saves ?? [];
  const active = p.activeSaveId ?? null;
  const chips =
    tallies.length > 1
      ? `<div class="chips" data-chips>
          <button type="button" data-save="" data-total="${p.total}" class="${active === null ? 'on' : ''}">
            All saves<i>${p.missingCount}</i>
          </button>
          ${tallies
            .map(
              (s) => `<button type="button" data-save="${s.id}" data-total="${s.total}" class="${active === s.id ? 'on' : ''}">
                ${esc(s.name)}${s.archived ? ' <em>archived</em>' : ''}<i>${s.missingCount}</i>
              </button>`,
            )
            .join('')}
        </div>`
      : '';

  const rows = p.missing
    .map(
      (m, i) => `
    <tr data-row="${m.id}" data-saves="${(m.saveIds ?? []).join(',')}">
      <td class="n idx">${i + 1}</td>
      <td class="who">
        <span class="thumb" data-thumb="${m.id}"></span>
        <span>
          <span class="nm">${esc(m.name)}</span>${m.is_youth ? '<span class="tag u21">U21</span>' : ''}${m.retired ? '<span class="tag ret">retired</span>' : ''}
          <span class="meta">${esc(m.position ?? '–')}${m.shirt_number != null ? ` · #${m.shirt_number}` : ''}</span>
        </span>
      </td>
      <td class="n strong">${m.apps}</td>
      <td class="n opt">${m.goals}</td>
      <td class="n opt">${m.assists}</td>
      <td class="dt opt">${esc(m.last_match ?? '–')}</td>
      <td class="act">
        <button type="button" data-add="${m.id}">Add photo</button>
        <span class="status" data-status="${m.id}"></span>
      </td>
    </tr>`,
    )
    .join('');

  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Players without a photo</title>
<style>
  :root { color-scheme: light dark; --bg:#f6f7f9; --card:#fff; --ink:#14181f; --ink2:#5b6472;
          --line:#e4e7ec; --accent:#0a7d3e; --ok:#12864a; --err:#c0392b; --chip:#eef0f3; }
  @media (prefers-color-scheme: dark) {
    :root { --bg:#0e1116; --card:#161b22; --ink:#e6edf3; --ink2:#8b949e;
            --line:#272e38; --accent:#3fb950; --ok:#3fb950; --err:#f85149; --chip:#21262d; }
  }
  * { box-sizing: border-box; }
  body { margin:0; padding:24px 16px 64px; background:var(--bg); color:var(--ink);
         font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif; }
  .wrap { max-width: 900px; margin: 0 auto; }
  h1 { font-size:21px; margin:0 0 4px; letter-spacing:-.01em; }
  .sub { color:var(--ink2); margin:0 0 20px; font-size:13px; }
  .chips { display:flex; flex-wrap:wrap; gap:7px; margin-bottom:16px; }
  .chips button { font:inherit; font-size:12.5px; font-weight:650; padding:6px 12px; border-radius:999px;
                  border:1px solid var(--line); background:var(--card); color:var(--ink2); cursor:pointer;
                  display:inline-flex; align-items:center; gap:7px; }
  .chips button:hover { border-color:var(--accent); color:var(--ink); }
  .chips button.on { border-color:var(--accent); background:var(--accent); color:#fff; }
  .chips button i { font-style:normal; font-variant-numeric:tabular-nums; font-size:11px; font-weight:800;
                    padding:0 6px; border-radius:999px; background:var(--chip); color:var(--ink2); }
  .chips button.on i { background:rgba(255,255,255,.22); color:#fff; }
  .chips button em { font-style:normal; font-size:10px; opacity:.65; font-weight:600; }
  tr.hidden { display:none; }
  .kpis { display:flex; flex-wrap:wrap; gap:10px; margin-bottom:20px; }
  .kpi { flex:1 1 140px; background:var(--card); border:1px solid var(--line); border-radius:10px; padding:12px 14px; }
  .kpi b { display:block; font-size:22px; font-weight:800; letter-spacing:-.02em; }
  .kpi span { color:var(--ink2); font-size:11px; text-transform:uppercase; letter-spacing:.06em; }
  .bar { height:6px; border-radius:99px; background:var(--line); overflow:hidden; margin-top:8px; }
  .bar i { display:block; height:100%; background:var(--accent); transition:width .3s; }
  .card { background:var(--card); border:1px solid var(--line); border-radius:10px; overflow:hidden; }
  .scroll { overflow-x:auto; }
  table { border-collapse:collapse; width:100%; min-width:640px; }
  th, td { padding:9px 12px; border-bottom:1px solid var(--line); text-align:left; vertical-align:middle; }
  th { font-size:10.5px; text-transform:uppercase; letter-spacing:.06em; color:var(--ink2); font-weight:700;
       position:sticky; top:0; background:var(--card); z-index:1; }
  tr:last-child td { border-bottom:none; }
  tr.done { opacity:.5; }
  .n { text-align:right; font-variant-numeric:tabular-nums; }
  .strong { font-weight:800; }
  .idx { color:var(--ink2); width:1%; }
  .who { display:flex; align-items:center; gap:10px; }
  .thumb { flex:none; width:30px; height:30px; border-radius:7px; background:var(--chip);
           display:block; background-size:cover; background-position:center; }
  .nm { font-weight:650; }
  .meta { display:block; color:var(--ink2); font-size:11.5px; margin-top:1px; }
  .dt { color:var(--ink2); font-variant-numeric:tabular-nums; font-size:12.5px; }
  .tag { display:inline-block; margin-left:6px; padding:1px 6px; border-radius:99px; font-size:9.5px;
         font-weight:800; letter-spacing:.03em; vertical-align:middle; }
  .u21 { background:rgba(56,139,253,.16); color:#3b82f6; }
  .ret { background:rgba(139,148,158,.18); color:var(--ink2); }
  .act { white-space:nowrap; text-align:right; }
  .act button { font:inherit; font-size:12.5px; font-weight:650; padding:5px 11px; border-radius:7px;
                border:1px solid var(--line); background:var(--chip); color:var(--ink); cursor:pointer; }
  .act button:hover:not(:disabled) { border-color:var(--accent); color:var(--accent); }
  .act button:disabled { opacity:.5; cursor:default; }
  .status { display:inline-block; margin-left:8px; font-size:12px; color:var(--ink2); }
  .status.ok { color:var(--ok); font-weight:650; }
  .status.err { color:var(--err); font-weight:650; }
  .done-msg { padding:40px 16px; text-align:center; color:var(--ink2); }
  .how { margin-top:18px; color:var(--ink2); font-size:12.5px; line-height:1.65; }
  /* On a phone the Add photo button is the whole point of the page, and a
     640px-wide table puts it behind a sideways scroll. Drop the columns you
     can live without instead — goals, assists and the last-match date are
     context, not the task. */
  @media (max-width: 620px) {
    body { padding-left:12px; padding-right:12px; }
    table { min-width:0; }
    .opt { display:none; }
    th, td { padding:9px 8px; }
    .act button { padding:5px 9px; }
    .idx { display:none; }
  }
  code { background:var(--line); padding:1px 5px; border-radius:4px; font-size:12px; }
  .copybar { display:flex; align-items:center; gap:10px; margin:0 0 12px; }
  .copybar button { font:inherit; font-size:12.5px; font-weight:650; padding:6px 12px; border-radius:8px;
                    border:1px solid var(--line); background:var(--card); color:var(--ink); cursor:pointer; }
  .copybar button:hover { border-color:var(--accent); color:var(--accent); }
  .copy-status { font-size:12px; color:var(--ink2); }
  .copy-status.ok { color:var(--ok); font-weight:650; }
</style></head><body><div class="wrap">
<h1>Players without a photo</h1>
<p class="sub">Only players who have actually appeared in a match · most appearances first</p>
${chips}
<div class="kpis">
  <div class="kpi"><b data-kpi="missing">${p.missingCount}</b><span>Missing</span></div>
  <div class="kpi"><b data-kpi="have">${p.withPhoto}</b><span>Have one</span></div>
  <div class="kpi"><b data-kpi="pct">${pct}%</b><span>Covered</span><div class="bar"><i data-kpi="bar" style="width:${pct}%"></i></div></div>
</div>
${
  p.missingCount === 0
    ? '<div class="card"><div class="done-msg">Every player who has played a match has a photo.</div></div>'
    : `<div class="copybar">
        <button type="button" data-copy>Copy list (name + shirt)</button>
        <span class="copy-status" data-copy-status></span>
      </div>
      <div class="card scroll"><table>
      <thead><tr><th class="n idx">#</th><th>Player</th><th class="n">Apps</th><th class="n opt">G</th><th class="n opt">A</th><th class="opt">Last match</th><th class="act">Photo</th></tr></thead>
      <tbody data-total="${p.total}">${rows}</tbody></table></div>`
}
<p class="how">Pick a file and it's saved straight onto the player — resized to 128&nbsp;px in your browser first,
exactly like <b>Squad &rarr; Edit &rarr; Photo</b> does, so it costs the same and looks the same.
${tallies.length > 1
  ? 'A player is shared by every save, so one photo covers all of them — a name in two saves only needs doing once. '
  : ''}Add <code>?format=json</code> to get this list as JSON.</p>
<input type="file" accept="image/*" data-picker style="display:none">
</div>
<script src="/api/players/photos/missing.js"></script>
</body></html>`;
}

/**
 * Behaviour for the page above, served from
 * GET /api/players/photos/missing.js.
 *
 * Plain ES5-ish script, no bundler: it is sent as-is. Kept in a String.raw
 * template so backslashes and ${ survive the trip out.
 */
export const MISSING_PHOTOS_PAGE_SCRIPT = String.raw`(function () {
  var MAX_DIM = 128; // matches EditPlayerSheet's downsizeImage(file, 128)
  var picker = document.querySelector('[data-picker]');
  var pending = null;

  function statusFor(id) { return document.querySelector('[data-status="' + id + '"]'); }
  function rowFor(id) { return document.querySelector('[data-row="' + id + '"]'); }
  function buttonFor(id) { return document.querySelector('[data-add="' + id + '"]'); }

  function setStatus(id, text, cls) {
    var el = statusFor(id);
    if (el) { el.textContent = text; el.className = 'status' + (cls ? ' ' + cls : ''); }
  }

  // Which save is selected, or null for all of them. The rows carry every
  // save they appear in, so switching is a class change rather than a
  // reload — the photos you just added stay on screen.
  var activeSave = null;

  function rowsInScope() {
    var rows = Array.prototype.slice.call(document.querySelectorAll('tr[data-row]'));
    if (activeSave === null) return rows;
    return rows.filter(function (tr) {
      var ids = (tr.getAttribute('data-saves') || '').split(',').filter(Boolean);
      return ids.indexOf(String(activeSave)) !== -1;
    });
  }

  function scopeTotal() {
    var chip = document.querySelector('[data-chips] button.on');
    if (chip) return Number(chip.getAttribute('data-total')) || 0;
    var body = document.querySelector('tbody[data-total]');
    return body ? Number(body.getAttribute('data-total')) || 0 : 0;
  }

  function recount() {
    var scope = rowsInScope();
    var total = scopeTotal();
    var left = scope.filter(function (tr) { return tr.className.indexOf('done') === -1; }).length;
    var have = total - left;
    var pct = total > 0 ? Math.round((have / total) * 100) : 0;
    var set = function (k, v) {
      var el = document.querySelector('[data-kpi="' + k + '"]');
      if (el) el.textContent = v;
    };
    set('missing', String(left));
    set('have', String(have));
    set('pct', pct + '%');
    var bar = document.querySelector('[data-kpi="bar"]');
    if (bar) bar.style.width = pct + '%';

    // Renumber the visible rows so the list reads 1..n in every scope.
    var i = 0;
    scope.forEach(function (tr) {
      var cell = tr.querySelector('.idx');
      if (cell) cell.textContent = String(++i);
    });
  }

  function applyFilter() {
    var inScope = rowsInScope();
    Array.prototype.slice.call(document.querySelectorAll('tr[data-row]')).forEach(function (tr) {
      var show = inScope.indexOf(tr) !== -1;
      tr.classList.toggle('hidden', !show);
    });
    recount();
  }

  function selectSave(value) {
    activeSave = value === '' || value === null ? null : Number(value);
    Array.prototype.slice.call(document.querySelectorAll('[data-chips] button')).forEach(function (b) {
      b.classList.toggle('on', (b.getAttribute('data-save') || '') === (activeSave === null ? '' : String(activeSave)));
    });
    // Keep the URL honest so a refresh — or a shared link — lands on the
    // same filter, and ?format=json on it returns that same scope.
    try {
      var url = new URL(window.location.href);
      if (activeSave === null) url.searchParams.delete('saveId');
      else url.searchParams.set('saveId', String(activeSave));
      window.history.replaceState(null, '', url.toString());
    } catch (e) { /* ignore */ }
    applyFilter();
  }

  document.addEventListener('click', function (ev) {
    var chip = ev.target.closest('[data-chips] button');
    if (!chip) return;
    selectSave(chip.getAttribute('data-save') || '');
  });

  // Start on whatever ?saveId= asked for.
  (function () {
    var start = document.querySelector('[data-chips] button.on');
    selectSave(start ? (start.getAttribute('data-save') || '') : '');
  })();

  // Same downsize the app does: longest side to MAX_DIM, WEBP where the
  // browser supports it, JPEG on Safari.
  function downsize(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        try {
          var scale = Math.min(1, MAX_DIM / Math.max(img.width, img.height));
          var w = Math.max(1, Math.round(img.width * scale));
          var h = Math.max(1, Math.round(img.height * scale));
          var canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          var ctx = canvas.getContext('2d');
          if (!ctx) throw new Error('canvas unavailable');
          ctx.drawImage(img, 0, 0, w, h);
          var out = canvas.toDataURL('image/webp', 0.82);
          if (out.indexOf('data:image/webp') !== 0) out = canvas.toDataURL('image/jpeg', 0.82);
          resolve(out);
        } catch (e) {
          reject(e);
        } finally {
          URL.revokeObjectURL(url);
        }
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error('could not read that image'));
      };
      img.src = url;
    });
  }

  document.addEventListener('click', function (ev) {
    var btn = ev.target.closest('button[data-add]');
    if (!btn) return;
    pending = btn.getAttribute('data-add');
    setStatus(pending, '', '');
    // Reset so picking the same file twice still fires a change event.
    picker.value = '';
    picker.click();
  });

  picker.addEventListener('change', function () {
    var file = picker.files && picker.files[0];
    var id = pending;
    pending = null;
    if (!file || !id) return;

    var btn = buttonFor(id);
    if (btn) btn.disabled = true;
    setStatus(id, 'Saving…', '');

    downsize(file)
      .then(function (dataUrl) {
        return fetch('/api/players/' + encodeURIComponent(id) + '/photo', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ photo_data_url: dataUrl }),
        }).then(function (r) {
          return r.json().catch(function () { return {}; }).then(function (j) {
            if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status));
            return dataUrl;
          });
        });
      })
      .then(function (dataUrl) {
        var thumb = document.querySelector('[data-thumb="' + id + '"]');
        if (thumb) thumb.style.backgroundImage = 'url("' + dataUrl + '")';
        var row = rowFor(id);
        if (row) row.className = 'done';
        setStatus(id, 'Saved', 'ok');
        if (btn) btn.textContent = 'Replace';
        if (btn) btn.disabled = false;
        recount();
      })
      .catch(function (e) {
        setStatus(id, e.message || 'Failed', 'err');
        if (btn) btn.disabled = false;
      });
  });

  // Copy list — builds a plain-text list of the visible (in-scope,
  // not-yet-done) rows as "shirt\tname". Tab-separated so it pastes
  // straight into a spreadsheet or a facepack script that takes
  // stdin lines. Fills the clipboard via navigator.clipboard when
  // available, falling back to a hidden <textarea> + execCommand for
  // older WebViews.
  var copyBtn = document.querySelector('[data-copy]');
  var copyStatus = document.querySelector('[data-copy-status]');
  function setCopyStatus(text, cls) {
    if (!copyStatus) return;
    copyStatus.textContent = text;
    copyStatus.className = 'copy-status' + (cls ? ' ' + cls : '');
  }
  function buildList() {
    var lines = [];
    rowsInScope().forEach(function (tr) {
      if (tr.className.indexOf('done') !== -1) return;
      var nm = tr.querySelector('.nm');
      var meta = tr.querySelector('.meta');
      var name = nm ? nm.textContent.trim() : '';
      var shirt = '';
      if (meta) {
        var m = /#(\d+)/.exec(meta.textContent || '');
        if (m) shirt = m[1];
      }
      if (name) lines.push((shirt || '-') + '\t' + name);
    });
    return lines.join('\n');
  }
  if (copyBtn) {
    copyBtn.addEventListener('click', function () {
      var text = buildList();
      if (!text) { setCopyStatus('Nothing to copy', ''); return; }
      var done = function () { setCopyStatus('Copied ' + text.split('\n').length + ' players', 'ok'); };
      var failed = function () { setCopyStatus('Copy failed — select the list manually', ''); };
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(done, failed);
          return;
        }
      } catch (_e) { /* fall through */ }
      try {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        var ok = document.execCommand('copy');
        document.body.removeChild(ta);
        if (ok) done(); else failed();
      } catch (_e) { failed(); }
    });
  }
})();
`;
