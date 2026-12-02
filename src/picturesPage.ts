/* ──────────────────────────────────────────────────────────────────────────
   picturesPage — GET /api/pictures/recent: the player pictures and club
   crests that came into the app lately (from FM through FMTrackerBridge's
   ImageUpload, or added by hand), newest first, each with its thumbnail.
   Pure: server.ts reads the rows; the images load from the app's own
   /api/players/:id/photo and /api/teams/:name/logo.
   ────────────────────────────────────────────────────────────────────── */

export interface RecentPicture { kind: 'face' | 'crest'; name: string; playerId?: number; at: string | null }

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

export function picturesSrc(p: RecentPicture): string {
  return p.kind === 'face' ? `/api/players/${p.playerId}/photo` : `/api/teams/${encodeURIComponent(p.name)}/logo`;
}

export function renderPicturesPage(rows: RecentPicture[], days: number): string {
  const faces = rows.filter((r) => r.kind === 'face');
  const crests = rows.filter((r) => r.kind === 'crest');
  const day = (at: string | null) => (at ? String(at).slice(0, 16).replace('T', ' ') : '');
  const grid = (list: RecentPicture[], round: boolean) => list.length === 0
    ? '<p class="empty">None in this period.</p>'
    : `<div class="grid">${list.map((p) => `<figure><img loading="lazy" class="${round ? 'face' : 'crest'}" src="${esc(picturesSrc(p))}" alt="" /><figcaption>${esc(p.name)}<span>${esc(day(p.at))}</span></figcaption></figure>`).join('')}</div>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>New pictures — FM Stats Tracker</title>
<style>
:root { --bg:#0a0e14; --surface:#111722; --surface-2:#18202e; --line:#29354a; --ink:#f3f6fc; --ink-2:#aab6c9; --ink-3:#6b7993; }
@media (prefers-color-scheme: light) { :root { --bg:#eef1f7; --surface:#fff; --surface-2:#f4f6fb; --line:#dbe1ec; --ink:#0f1622; --ink-2:#44506a; --ink-3:#7c889c; } }
*{box-sizing:border-box} html,body{margin:0}
body{background:var(--bg);color:var(--ink);font-family:system-ui,-apple-system,'Segoe UI',sans-serif;font-size:14px;padding:28px 16px 60px}
.wrap{max-width:860px;margin:0 auto}
h1{font-size:22px;margin:0 0 4px} h2{font-size:15px;margin:26px 0 10px}
.sub{color:var(--ink-3);font-size:12px} .sub a{color:var(--ink-2)}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(110px,1fr));gap:10px}
figure{margin:0;background:var(--surface-2);border:1px solid var(--line);border-radius:12px;padding:10px;text-align:center}
img{width:72px;height:72px;object-fit:contain;display:block;margin:0 auto 6px}
img.face{border-radius:50%;object-fit:cover;background:var(--surface)}
figcaption{font-size:12px;line-height:1.3;word-break:break-word}
figcaption span{display:block;color:var(--ink-3);font-size:10px;margin-top:3px}
.empty{color:var(--ink-3)}
</style>
</head>
<body><div class="wrap">
<h1>New pictures</h1>
<div class="sub">Player pictures and club crests that came into the app in the last ${days} day${days === 1 ? '' : 's'} — ${faces.length} picture${faces.length === 1 ? '' : 's'}, ${crests.length} crest${crests.length === 1 ? '' : 's'}.
Other periods: <a href="?days=1">1 day</a> · <a href="?days=7">7 days</a> · <a href="?days=30">30 days</a></div>
<h2>Player pictures</h2>
${grid(faces, true)}
<h2>Club crests</h2>
${grid(crests, false)}
</div></body></html>`;
}
