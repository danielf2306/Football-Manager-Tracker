/* Boot-splash theme reader.
 *
 * Runs BEFORE the React bundle so the splash paints in the current save's
 * club colours + crest with the very first frame. Lives here (not inline in
 * index.html) because the production Content-Security-Policy sets
 * `script-src 'self'` with no `'unsafe-inline'` — an inline <script> in the
 * HTML is blocked and never runs, which is why the theme silently never
 * applied in the deployed APK / web app.
 *
 * The write side (src/v2/AppV2.tsx → persistBootTheme) stores this shape:
 *   { teamName, teamColor, teamColor2, crestUrl }
 * where crestUrl is a base64 data URL (preferred) or a bare /api URL. A
 * `fm-v10-boot-theme-diag` sibling row records what was last written; when
 * the page URL has ?diag=boot we surface both keys as a small monospace
 * overlay so a screenshot alone tells us what happened.
 */
(function () {
  var diagEl = document.getElementById('fm-boot-diag');
  var diag = /(?:^|[?&])diag=boot(?:&|$)/.test(location.search);
  var lines = [];
  function log(s) { if (diag) lines.push(s); }
  function flush() {
    if (!diag || !diagEl) return;
    diagEl.style.display = 'block';
    diagEl.textContent = lines.join('\n');
  }
  var logoEl = document.getElementById('fm-boot-logo');
  // Reveal the FM fallback text unless we successfully paint a themed
  // splash below (in which case we leave it hidden). Default hidden ->
  // returning users with a theme never see the "FM" flash between HTML
  // paint and this script running.
  function revealFallback() {
    if (logoEl) logoEl.classList.add('fm-show-fallback');
  }
  try {
    var raw = localStorage.getItem('fm-v10-boot-theme');
    var diagRow = localStorage.getItem('fm-v10-boot-theme-diag');
    log('diag: ' + (diagRow == null ? 'NULL' : diagRow));
    log('raw: ' + (raw == null ? 'NULL' : raw.slice(0, 300)));
    if (!raw) { log('no theme in localStorage'); revealFallback(); flush(); return; }
    var theme = JSON.parse(raw);
    if (!theme || typeof theme !== 'object') { log('parse failed'); revealFallback(); flush(); return; }
    log('parsed: teamName=' + theme.teamName +
        ' teamColor=' + theme.teamColor +
        ' teamColor2=' + theme.teamColor2 +
        ' crestUrlLen=' + (typeof theme.crestUrl === 'string' ? theme.crestUrl.length : 'null'));
    var hex = typeof theme.teamColor === 'string' ? theme.teamColor.trim() : '';
    var hex2 = typeof theme.teamColor2 === 'string' ? theme.teamColor2.trim() : '';
    var crestUrl = typeof theme.crestUrl === 'string' ? theme.crestUrl.trim() : '';
    // Expand 3-char hex to 6 so we can safely append an alpha byte for the
    // gradient. 8-char hex (#rrggbbaa) is CSS Color 4 — supported everywhere
    // we run, but only when the base is 6-char.
    function expand(h) {
      if (!/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(h)) return '';
      if (h.length === 4) {
        return '#' + h[1] + h[1] + h[2] + h[2] + h[3] + h[3];
      }
      return h;
    }
    hex = expand(hex);
    hex2 = expand(hex2);
    log('validated: hex=' + hex + ' hex2=' + hex2);
    var splash = document.getElementById('fm-boot-splash');
    var logo = logoEl;
    if (!splash) { log('no splash element'); revealFallback(); flush(); return; }
    // When we have colours but no crest, the coloured box needs the FM
    // text to fill it — otherwise it's a blank tile. Reveal the fallback
    // for that case. When we DO have a crest, keep the text hidden so
    // the crest paints without an "FM" flash underneath it.
    if (!crestUrl) revealFallback();
    if (hex) {
      var base = hex;
      var deep = hex2 || hex;
      splash.style.background =
        'radial-gradient(120% 80% at 50% 30%, ' + base + '55 0%, ' + deep + '22 45%, #07070d 78%)';
      // Only apply the coloured-box gradient when there's no crest —
      // otherwise the !important gradient wins over the inline
      // background-image the crest branch tries to set, and the crest
      // never paints.
      var boxRule = crestUrl
        ? ''
        : '#fm-boot-splash .logo { background: linear-gradient(135deg, ' + base + ' 0%, ' + deep + ' 100%) !important; box-shadow: 0 14px 36px -10px ' + base + '88 !important; }';
      var styleEl = document.createElement('style');
      styleEl.textContent =
        '#fm-boot-splash .spinner { border-top-color: ' + base + ' !important; }' +
        boxRule;
      document.head.appendChild(styleEl);
    }
    if (crestUrl && logo) {
      var isDataUrl = crestUrl.slice(0, 5) === 'data:';
      if (isDataUrl) {
        // Data URL crests paint synchronously — no fetch, no decode window.
        // Use them as a background-image so the box already shows the crest
        // on the FIRST paint the script participates in. FM text is
        // hidden by default CSS so nothing peeks through.
        logo.textContent = '';
        logo.style.setProperty('background', 'rgba(255,255,255,.06) url(' + crestUrl + ') center / contain no-repeat', 'important');
        logo.style.boxShadow = '0 14px 36px -10px rgba(0,0,0,.55)';
      } else {
        // Remote URL — needs a network fetch, so use img+onload. The FM
        // text is already hidden by default CSS; if the fetch fails, we
        // reveal it via the fallback class so the box isn't left blank.
        var img = new Image();
        img.decoding = 'async';
        img.alt = '';
        img.style.width = '100%';
        img.style.height = '100%';
        img.style.objectFit = 'contain';
        img.style.padding = '8px';
        img.style.boxSizing = 'border-box';
        img.onload = function () {
          logo.textContent = '';
          logo.appendChild(img);
          logo.style.setProperty('background', 'rgba(255,255,255,.06)', 'important');
          logo.style.boxShadow = '0 14px 36px -10px rgba(0,0,0,.55)';
        };
        img.onerror = function () { revealFallback(); };
        img.src = crestUrl;
      }
    }
  } catch (e) {
    log('EXCEPTION: ' + (e && e.message ? e.message : String(e)));
  }
  flush();
})();
