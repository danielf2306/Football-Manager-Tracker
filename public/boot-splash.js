/* Boot-splash theme reader.
 *
 * Loaded as a SYNCHRONOUS <script> in <head> — it runs before <body>
 * parses, and it injects a <style> block with the theme's colours + crest
 * (as background-image via a data URL). By the time the <body> renders,
 * the CSS is already applied, so the FIRST frame the browser paints
 * already carries the club's colours and crest. No visible transition
 * from an empty/FM box to the crest.
 *
 * Cannot be an inline <script>: production CSP is `script-src 'self'`
 * without `'unsafe-inline'`. A same-origin external script IS allowed,
 * so we live at /boot-splash.js.
 *
 * The write side (src/v2/AppV2.tsx → persistBootTheme) stores this shape
 * in localStorage['fm-v10-boot-theme']:
 *   { teamName, teamColor, teamColor2, crestUrl }
 * where crestUrl is a base64 data URL (preferred) or a bare /api URL.
 * `fm-v10-boot-theme-diag` records the last write for troubleshooting;
 * ?diag=boot on the URL surfaces both as a monospace overlay after the
 * body renders.
 */
(function () {
  var raw, theme, hex, hex2, crestUrl;
  var diagRow = null;
  try {
    raw = localStorage.getItem('fm-v10-boot-theme');
    diagRow = localStorage.getItem('fm-v10-boot-theme-diag');
    if (raw) {
      theme = JSON.parse(raw);
      if (theme && typeof theme === 'object') {
        hex = typeof theme.teamColor === 'string' ? theme.teamColor.trim() : '';
        hex2 = typeof theme.teamColor2 === 'string' ? theme.teamColor2.trim() : '';
        crestUrl = typeof theme.crestUrl === 'string' ? theme.crestUrl.trim() : '';
      }
    }
  } catch (_e) { /* fall through to defaults */ }

  // Server-side theme injection: if the response already includes a
  // <style id="fm-boot-theme-ssr"> block, the server has already picked
  // colours + a crest from the fm_boot_theme cookie and the team_logos
  // table. Nothing to do here except handle the ?diag=boot overlay —
  // touching CSS ourselves risks REVEALING the FM text (when the SSR
  // painted a crest but localStorage is empty).
  var ssr = document.getElementById('fm-boot-theme-ssr');
  if (ssr) {
    if (/(?:^|[?&])diag=boot(?:&|$)/.test(location.search)) {
      renderDiagWithLocals();
    }
    return;
  }
  function renderDiagWithLocals() {
    var diagEl = document.getElementById('fm-boot-diag');
    if (!diagEl) return;
    var lines = [
      'ssr: ' + (ssr ? 'YES (' + ssr.getAttribute('data-team') + ')' : 'NO'),
      'diag: ' + (diagRow == null ? 'NULL' : diagRow),
      'raw: ' + (raw == null ? 'NULL' : raw.slice(0, 300)),
    ];
    diagEl.style.display = 'block';
    diagEl.textContent = lines.join('\n');
  }

  // Expand 3-char hex to 6 so we can safely append an alpha byte for the
  // gradient. 8-char hex (#rrggbbaa) is CSS Color 4 — supported everywhere
  // we run, but only when the base is 6-char.
  function expand(h) {
    if (typeof h !== 'string') return '';
    if (!/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(h)) return '';
    if (h.length === 4) return '#' + h[1] + h[1] + h[2] + h[2] + h[3] + h[3];
    return h;
  }
  hex = expand(hex);
  hex2 = expand(hex2);

  // Only apply CSS with url() when the crest is a same-origin data URL —
  // bare /api URLs still need a live <img> fetch, handled after body
  // parses so onerror can fall back cleanly to the FM identity.
  var isDataCrest = typeof crestUrl === 'string' && crestUrl.slice(0, 5) === 'data:';
  var remoteCrest = crestUrl && !isDataCrest ? crestUrl : '';

  var rules = [];
  if (hex) {
    var base = hex;
    var deep = hex2 || hex;
    rules.push(
      '#fm-boot-splash { background: radial-gradient(120% 80% at 50% 30%, ' +
        base + '55 0%, ' + deep + '22 45%, #07070d 78%) !important; }',
      '#fm-boot-splash .spinner { border-top-color: ' + base + ' !important; }'
    );
    if (!isDataCrest) {
      // No inline crest — colour the FM box with the club palette so the
      // FM text sits on the right background.
      rules.push(
        '#fm-boot-splash .logo { background: linear-gradient(135deg, ' + base +
          ' 0%, ' + deep + ' 100%) !important; box-shadow: 0 14px 36px -10px ' +
          base + '88 !important; }'
      );
    }
  }
  if (isDataCrest) {
    // Paint the crest as the box's background-image. Applied from a <style>
    // element injected before <body> renders, so the FIRST paint already
    // shows the crest — no visible "empty box → crest" transition.
    rules.push(
      '#fm-boot-splash .logo { ' +
        "background: rgba(255,255,255,.06) url('" + crestUrl + "') center / contain no-repeat !important; " +
        'box-shadow: 0 14px 36px -10px rgba(0,0,0,.55) !important; ' +
      '}'
    );
  }
  // No theme (or no colours + no crest) → reveal the FM fallback.
  var revealFM = !hex && !isDataCrest;
  if (revealFM) {
    rules.push('#fm-boot-logo { color: #fff !important; }');
  }

  if (rules.length) {
    var styleEl = document.createElement('style');
    styleEl.id = 'fm-boot-theme-style';
    styleEl.textContent = rules.join('\n');
    document.head.appendChild(styleEl);
  }

  // Remote URL crests: fetch after body renders. If the fetch succeeds
  // we swap the box's background to the loaded image; if it fails we
  // reveal the FM fallback. Colour-only themes above still applied.
  function handleRemoteCrest() {
    if (!remoteCrest) return;
    var logo = document.getElementById('fm-boot-logo');
    if (!logo) return;
    var img = new Image();
    img.onload = function () {
      logo.style.setProperty(
        'background',
        "rgba(255,255,255,.06) url('" + remoteCrest + "') center / contain no-repeat",
        'important'
      );
      logo.style.setProperty('box-shadow', '0 14px 36px -10px rgba(0,0,0,.55)', 'important');
    };
    img.onerror = function () { logo.classList.add('fm-show-fallback'); };
    img.src = remoteCrest;
  }

  // ?diag=boot overlay — surfaces the raw theme + last-write breadcrumb
  // as a monospace strip so a screenshot alone tells us what happened.
  function renderDiag() {
    if (!/(?:^|[?&])diag=boot(?:&|$)/.test(location.search)) return;
    var diagEl = document.getElementById('fm-boot-diag');
    if (!diagEl) return;
    var lines = [
      'diag: ' + (diagRow == null ? 'NULL' : diagRow),
      'raw: ' + (raw == null ? 'NULL' : raw.slice(0, 300)),
      theme ? ('parsed: teamName=' + theme.teamName +
        ' teamColor=' + theme.teamColor +
        ' teamColor2=' + theme.teamColor2 +
        ' crestUrlLen=' + (typeof theme.crestUrl === 'string' ? theme.crestUrl.length : 'null')) : 'no theme parsed',
      'validated: hex=' + hex + ' hex2=' + hex2 + ' isDataCrest=' + isDataCrest,
    ];
    diagEl.style.display = 'block';
    diagEl.textContent = lines.join('\n');
  }

  // The script may run either BEFORE body is parsed (when loaded from
  // <head>) or AFTER (when loaded from bottom of <body>). Support both:
  // if the splash element isn't in the DOM yet, defer the DOM-touching
  // parts to DOMContentLoaded.
  // Club name as the title + its letters in the tile (the server does the
  // same when it had the theme cookie; this covers the localStorage path).
  function applyClubText() {
    if (!theme || typeof theme.teamName !== 'string' || !theme.teamName) return;
    if (!hex && !isDataCrest && !remoteCrest) return;
    var title = document.getElementById('fm-boot-title');
    if (title && !title.classList.contains('club')) {
      title.textContent = theme.teamName.slice(0, 60);
      title.classList.add('club');
      var eb = document.createElement('div');
      eb.className = 'eyebrow';
      eb.textContent = 'FM Stats Tracker';
      title.parentNode.insertBefore(eb, title.nextSibling);
    }
    var logo = document.getElementById('fm-boot-logo');
    if (logo && logo.textContent === 'FM') {
      var words = theme.teamName.split(/\s+/).filter(Boolean);
      var init = words.length === 1 ? words[0].slice(0, 3) : words.map(function (w) { return w[0]; }).join('').slice(0, 3);
      if (init) logo.textContent = init.toUpperCase();
      if (!isDataCrest) logo.style.setProperty('color', '#fff', 'important');
    }
  }

  if (document.getElementById('fm-boot-splash')) {
    handleRemoteCrest();
    applyClubText();
    renderDiag();
  } else {
    document.addEventListener('DOMContentLoaded', function () {
      handleRemoteCrest();
      applyClubText();
      renderDiag();
    });
  }
})();
