/* ──────────────────────────────────────────────────────────────────────────
   stadiumDuplicatesPage — renders the duplicate-grounds report as a
   standalone HTML page, served by GET /api/stadiums/duplicates.

   Same idea as /api/stadiums/used: a URL you open in a browser for a one-off
   audit, rather than a screen inside the app. The page is self-contained
   (tokens inlined from src/index.css, no bundle, no build step) and posts
   back to the same API for the two decisions — merge, or "not the same".

   Everything interpolated here — stadium names, club names, cities — is free
   OCR text, so every single value goes through esc(). The names are also
   embedded as JSON for the action buttons, which needs its own escaping:
   see escJsonForAttr().
   ────────────────────────────────────────────────────────────────────── */

export type PageMember = {
  name: string;
  matches: number;
  homeMatches: number;
  clubs: string[];
  firstVisit: string | null;
  lastVisit: string | null;
  city: string | null;
  country: string | null;
  /** False when only behaviour — not the name — ties this to the survivor.
   *  Those start unticked, so "Merge selected" can never quietly swallow a
   *  genuinely different ground that happens to share a home club. */
  nameLinked?: boolean;
};

export type PagePair = {
  a: string;
  b: string;
  sharedHomeClubs: string[];
  homeSpellsOverlap: boolean | null;
};

export type PageGroup = {
  suggested: string;
  confidence: 'high' | 'medium' | 'low';
  members: PageMember[];
  reasons: string[];
  pairs: PagePair[];
};

export type PageData = {
  scanned: number;
  groupCount: number;
  dismissed: number;
  reasonLabels: Record<string, string>;
  groups: PageGroup[];
};

/** HTML-escape a text value. */
export function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * JSON for embedding in a single-quoted HTML attribute.
 *
 * JSON.stringify alone is not enough: a stadium name containing a quote or a
 * "</script>" would break out of the attribute. Escaping the HTML specials
 * after stringifying keeps the value both valid JSON and inert markup.
 */
export function escJsonForAttr(value: unknown): string {
  return JSON.stringify(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function dateSpan(m: PageMember): string {
  const span = [m.firstVisit, m.lastVisit].filter(Boolean).map((d) => String(d).slice(0, 7));
  if (span.length === 2 && span[0] !== span[1]) return `${span[0]} → ${span[1]}`;
  return span[0] ?? '';
}

function describe(m: PageMember): string {
  const bits: string[] = [`${m.matches} ${m.matches === 1 ? 'match' : 'matches'}`];
  if (m.homeMatches > 0) bits.push(`${m.homeMatches} home`);
  const place = [m.city, m.country].filter(Boolean).join(', ');
  if (place) bits.push(place);
  const span = dateSpan(m);
  if (span) bits.push(span);
  return bits.join(' · ');
}

function renderGroup(g: PageGroup, index: number, labels: Record<string, string>): string {
  const sharedClubs = Array.from(new Set(g.pairs.flatMap((p) => p.sharedHomeClubs)));
  const overlap = g.pairs.find((p) => p.homeSpellsOverlap !== null)?.homeSpellsOverlap ?? null;
  const names = g.members.map((m) => m.name);

  const evidence = sharedClubs.length > 0
    ? `<div class="note ${overlap ? 'warn' : 'info'}">
         <b>${esc(sharedClubs.join(', '))}</b> played home matches at
         ${g.members.length === 2 ? 'both' : 'several'} of these.
         ${overlap === true
           ? 'Their home spells <b>overlap in time</b>, which usually means one ground recorded under two names.'
           : overlap === false
             ? 'Their home spells <b>do not overlap</b> — that can just as easily be a real move to a new ground.'
             : ''}
       </div>`
    : '';

  const weakCount = g.members.filter((m) => m.nameLinked === false).length;
  const rows = g.members.map((m) => {
    const isSuggested = m.name === g.suggested;
    // Only a name match pre-ticks the box. A behaviour-only link is a
    // hypothesis about two grounds, so it is opt-in.
    const preTick = m.nameLinked !== false;
    return `
      <label class="row${isSuggested ? ' keep' : ''}${preTick ? '' : ' weak'}">
        <input type="radio" name="survivor-${index}" value="${esc(m.name)}"${isSuggested ? ' checked' : ''}
               aria-label="Keep ${esc(m.name)}" />
        <span class="rname">
          <span class="n">${esc(m.name)}</span>
          <span class="s">${esc(describe(m))}${preTick ? '' : ' · different name — linked only by a shared home club'}</span>
        </span>
        <span class="rinc">
          <input type="checkbox" class="inc" data-name="${esc(m.name)}"${preTick ? ' checked' : ''}
                 aria-label="Include ${esc(m.name)} in the merge" />
          <span class="s">merge</span>
        </span>
      </label>`;
  }).join('');

  const weakNote = weakCount > 0
    ? `<div class="note info">${weakCount} name${weakCount === 1 ? '' : 's'} here
         ${weakCount === 1 ? 'is' : 'are'} tied to the rest only by a shared home club, not by the
         name — so ${weakCount === 1 ? 'it starts' : 'they start'} unticked. Tick
         ${weakCount === 1 ? 'it' : 'them'} only if you know it is the same ground.</div>`
    : '';

  return `
  <section class="card ${g.confidence}" data-group="${index}">
    <div class="chead">
      <span class="count">${g.members.length}</span>
      <span class="ctitle">${g.confidence === 'high' ? 'Almost certainly one ground' : 'Possibly one ground'}</span>
      <span class="conf">${esc(g.confidence)}</span>
    </div>
    <div class="cbody">
      <div class="chips">
        ${g.reasons.map((r) => `<span class="chip">${esc(labels[r] ?? r)}</span>`).join('')}
      </div>
      ${evidence}
      ${weakNote}
      <div class="rows">${rows}</div>
      <div class="actions">
        <button type="button" class="btn pri" data-action="merge" data-group="${index}">Merge selected</button>
        <button type="button" class="btn ghost" data-action="dismiss"
                data-pairs="${escJsonForAttr(g.pairs.map((p) => [p.a, p.b]))}">Not the same</button>
        <span class="status" data-status="${index}"></span>
      </div>
      <input type="hidden" class="members" value="${escJsonForAttr(names)}" />
    </div>
  </section>`;
}

export function renderDuplicatesPage(data: PageData): string {
  const body = data.groups.length === 0
    ? `<div class="empty">
         <div class="big">No duplicate grounds found</div>
         <p>${data.scanned} ground${data.scanned === 1 ? '' : 's'} scanned.${
           data.dismissed > 0
             ? ` ${data.dismissed} pair${data.dismissed === 1 ? '' : 's'} previously marked as different.`
             : ''
         }</p>
       </div>`
    : data.groups.map((g, i) => renderGroup(g, i, data.reasonLabels)).join('');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Duplicate grounds — FM Stats Tracker</title>
<style>
/* Tokens lifted from src/index.css so the page matches the app without
   pulling in the bundle. */
:root {
  --bg:#0a0e14; --surface:#111722; --surface-2:#18202e; --surface-3:#202a3a;
  --line:#29354a; --line-soft:#1d2737; --field:#0c1019;
  --ink:#f3f6fc; --ink-2:#aab6c9; --ink-3:#6b7993; --ink-4:#47536b;
  --accent:#3b6ff5; --accent-soft:rgba(59,111,245,.16);
  --pos:#34d399; --neg:#f4607a; --warn:#f5b945; --gold:#f5c451;
  --pos-soft:rgba(52,211,153,.13); --neg-soft:rgba(244,96,122,.13);
  --gold-soft:rgba(245,196,81,.14); --warn-soft:rgba(245,185,69,.14);
  --r-m:16px;
  /* No webfont link: the production CSP allows stylesheets and fonts from
     'self' only, so a Google Fonts <link> is blocked and silently falls back.
     Ask for the same stack the fallback would land on. */
  --font-exp:'Archivo Expanded','Archivo',system-ui,-apple-system,'Segoe UI',sans-serif;
  --font-sans:'Archivo',system-ui,-apple-system,'Segoe UI',sans-serif;
}
@media (prefers-color-scheme: light) {
  :root {
    --bg:#eef1f7; --surface:#fff; --surface-2:#f4f6fb; --surface-3:#e9edf5;
    --line:#dbe1ec; --line-soft:#e7ebf2; --field:#eef1f7;
    --ink:#0f1622; --ink-2:#44506a; --ink-3:#7c889c; --ink-4:#aab2c2;
  }
}
*{box-sizing:border-box}
html,body{margin:0;padding:0}
body{background:var(--bg);color:var(--ink);font-family:var(--font-sans);font-size:14px;line-height:1.5;padding:28px 16px 70px}
.wrap{max-width:760px;margin:0 auto}
h1{font-family:var(--font-exp);font-size:22px;font-weight:800;letter-spacing:-.01em;margin:0}
.sub{font-size:11px;color:var(--ink-3);font-weight:700;letter-spacing:.12em;text-transform:uppercase;margin-top:6px}
.head{display:flex;align-items:center;gap:15px;padding:18px;border-radius:var(--r-m);border:1px solid color-mix(in srgb,var(--gold) 28%,var(--line));
  background:radial-gradient(120% 100% at 14% -10%,var(--gold-soft),transparent 60%),linear-gradient(160deg,var(--surface-2),var(--field));margin-bottom:14px}
.emblem{width:60px;height:60px;border-radius:15px;flex:none;display:grid;place-items:center;font-size:28px;background:var(--gold-soft);border:1px solid color-mix(in srgb,var(--gold) 35%,transparent)}
.note{font-size:12px;border-radius:8px;padding:11px 13px;line-height:1.5;margin-bottom:12px}
.note.info{color:var(--ink-2);background:var(--field);border:1px solid var(--line)}
.note.warn{color:var(--gold);background:var(--warn-soft);border:1px solid color-mix(in srgb,var(--warn) 32%,transparent)}
.card{border:1px solid var(--line);border-radius:12px;overflow:hidden;background:var(--surface-2);margin-bottom:12px}
.chead{display:flex;align-items:center;gap:9px;padding:10px 13px;border-bottom:1px solid var(--line);border-top:2px solid var(--gold)}
.card.high .chead{border-top-color:var(--accent)}
.count{display:grid;place-items:center;width:20px;height:20px;border-radius:5px;background:var(--gold-soft);color:var(--gold);font-family:var(--font-exp);font-size:11px;font-weight:800;flex:none}
.card.high .count{background:var(--accent-soft);color:var(--accent)}
.ctitle{font-family:var(--font-exp);font-size:11px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:var(--ink-2)}
.conf{margin-left:auto;font-size:10px;color:var(--ink-4);text-transform:uppercase;letter-spacing:.1em;font-weight:700}
.cbody{padding:13px;display:flex;flex-direction:column;gap:11px}
.chips{display:flex;flex-wrap:wrap;gap:5px}
.chip{padding:5px 9px;border-radius:5px;font-size:10.5px;font-weight:700;background:var(--field);border:1px solid var(--line);color:var(--ink-3)}
.rows{border:1px solid var(--line);border-radius:8px;overflow:hidden}
.row{display:flex;align-items:center;gap:10px;padding:10px 12px;background:var(--field);border-top:1px solid var(--line);cursor:pointer}
.row:first-child{border-top:none}
.row.keep{background:var(--surface-2)}
.row.weak .rname .n{color:var(--ink-2)}
.row.weak .rname .s{color:var(--warn)}
.rname{flex:1;min-width:0}
.rname .n{display:block;font-size:13px;font-weight:700}
.rname .s{display:block;font-size:10.5px;color:var(--ink-3);margin-top:2px}
.rinc{display:flex;align-items:center;gap:5px;flex:none}
.rinc .s{font-size:10.5px;color:var(--ink-3)}
.row.keep .rinc{visibility:hidden}
.actions{display:flex;gap:9px;align-items:center;flex-wrap:wrap}
.btn{height:38px;padding:0 14px;border-radius:6px;border:none;font-family:var(--font-exp);font-weight:800;font-size:12px;letter-spacing:.04em;cursor:pointer}
.btn.pri{background:var(--accent);color:#fff}
.btn.ghost{background:var(--field);border:1px solid var(--line);color:var(--ink-2)}
.btn:disabled{opacity:.55;cursor:not-allowed}
.status{font-size:11.5px;color:var(--ink-3);font-weight:600}
.status.ok{color:var(--pos)}
.status.err{color:var(--neg)}
.empty{text-align:center;padding:40px 18px;border:1px solid var(--line);border-radius:12px;background:var(--surface-2)}
.empty .big{font-family:var(--font-exp);font-size:17px;font-weight:800}
.empty p{color:var(--ink-3);font-size:12.5px;margin:8px 0 0}
.foot{margin-top:22px;font-size:11.5px;color:var(--ink-4);line-height:1.7}
.foot code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;color:var(--ink-3)}
</style>
</head>
<body>
<div class="wrap">
  <div class="head">
    <div class="emblem" aria-hidden="true">🔎</div>
    <div style="flex:1;min-width:0">
      <h1>Duplicate grounds</h1>
      <div class="sub">${data.groupCount} to review · ${data.scanned} grounds scanned${
        data.dismissed > 0 ? ` · ${data.dismissed} ruled apart` : ''
      }</div>
    </div>
  </div>

  <div class="note info">
    Nothing is merged until you say so. A club really can have two home grounds — a
    relocation, or European nights at a bigger stadium — so check the evidence first.
    <b>Not the same</b> is remembered, so the scan stops asking about that pair.
  </div>

  ${body}

  <div class="foot">
    Served by <code>GET /api/stadiums/duplicates</code> — add <code>?format=json</code> for the raw data,
    <code>?includeDismissed=true</code> to replay pairs you already ruled apart.<br />
    Merging rewrites <code>matches.stadium</code> and records the retired name, so a later
    upload that reads as the old name lands on the surviving one.
  </div>
</div>

<script src="/api/stadiums/duplicates.js"></script>
</body>
</html>`;
}

/**
 * The page's behaviour, served as a SEPARATE same-origin file by
 * GET /api/stadiums/duplicates.js.
 *
 * It cannot be inlined: the production CSP (src/securityHeaders.ts) sets
 * `script-src 'self'` with no 'unsafe-inline', so an inline <script> is
 * silently blocked and every button on the page does nothing. Development
 * relaxes the CSP, which is exactly why that failure only shows up once
 * deployed — test this page with NODE_ENV=production.
 */
export const DUPLICATES_PAGE_SCRIPT = String.raw`(function () {
  function post(url, body) {
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status));
        return j;
      });
    });
  }

  function setStatus(index, text, cls) {
    var el = document.querySelector('[data-status="' + index + '"]');
    if (el) { el.textContent = text; el.className = 'status' + (cls ? ' ' + cls : ''); }
  }

  function setBusy(card, busy) {
    card.querySelectorAll('button').forEach(function (b) { b.disabled = busy; });
  }

  document.addEventListener('click', function (ev) {
    var btn = ev.target.closest('button[data-action]');
    if (!btn) return;
    var card = btn.closest('.card');
    var index = card.getAttribute('data-group');

    if (btn.getAttribute('data-action') === 'merge') {
      var survivorEl = card.querySelector('input[type=radio]:checked');
      if (!survivorEl) return;
      var survivor = survivorEl.value;
      var from = Array.prototype.slice
        .call(card.querySelectorAll('input.inc:checked'))
        .map(function (c) { return c.getAttribute('data-name'); })
        .filter(function (n) { return n !== survivor; });
      if (from.length === 0) { setStatus(index, 'Nothing selected', 'err'); return; }

      setBusy(card, true);
      setStatus(index, 'Merging…', '');
      // One call per retired name, so a failure part-way leaves the merges
      // that already landed intact.
      var moved = 0;
      from.reduce(function (chain, name) {
        return chain.then(function () {
          return post('/api/stadiums/merge', { from: name, into: survivor }).then(function (j) {
            moved += Number(j.matchesMoved) || 0;
          });
        });
      }, Promise.resolve())
        .then(function () {
          setStatus(index, 'Merged into ' + survivor + ' · ' + moved + ' matches moved', 'ok');
          setTimeout(function () { location.reload(); }, 900);
        })
        .catch(function (e) {
          setBusy(card, false);
          setStatus(index, e.message || 'Could not merge', 'err');
        });
      return;
    }

    if (btn.getAttribute('data-action') === 'dismiss') {
      var pairs = JSON.parse(btn.getAttribute('data-pairs'));
      setBusy(card, true);
      setStatus(index, 'Saving…', '');
      // Every pair holding the group together has to be ruled apart, or the
      // scan re-forms the group on the next run.
      pairs.reduce(function (chain, p) {
        return chain.then(function () {
          return post('/api/stadiums/duplicates/dismiss', { a: p[0], b: p[1] });
        });
      }, Promise.resolve())
        .then(function () {
          setStatus(index, 'Kept as separate grounds', 'ok');
          setTimeout(function () { location.reload(); }, 700);
        })
        .catch(function (e) {
          setBusy(card, false);
          setStatus(index, e.message || 'Could not save that', 'err');
        });
    }
  });

  // Keeping a name means it can't also be merged away.
  document.addEventListener('change', function (ev) {
    if (ev.target.type !== 'radio') return;
    var card = ev.target.closest('.card');
    card.querySelectorAll('.row').forEach(function (row) {
      row.classList.toggle('keep', row.querySelector('input[type=radio]').checked);
    });
  });
})();`;
