/* ──────────────────────────────────────────────────────────────────────────
   seasonCard — draws a 1080×1080 "share card" PNG of a season's headline
   stats and triggers a download. Ported from V9's Instagram-style share card
   (src/App.tsx) so the output matches what existing users expect: team +
   season, W/D/L record, goals, a six-tile stat grid, top scorer, footer.

   Pure <canvas> — no external library. Everything is computed from the same
   season payload the rest of V10 already has (matches + teamStats + scorer).
   ────────────────────────────────────────────────────────────────────── */

import { playerDisplayName } from './playerDisplay';

export type SeasonCardData = {
  teamName: string;
  seasonName: string;
  /** Club primary colour (hex). Falls back to a neutral blue when absent. */
  accent: string | null;
  matches: Array<{ goals_for: number; goals_against: number }>;
  teamStats: {
    average_possession?: string | number | null;
    xg?: string | number | null;
    avg_pass_accuracy?: string | number | null;
  } | null;
  topScorer: { name: string; goals: number } | null;
};

const DEFAULT_ACCENT = '#3b82f6';

/** Build the card and download it as `<season>_stats_card.png`. Returns true
 *  on success, false if the canvas context is unavailable. */
export function downloadSeasonCard(data: SeasonCardData): boolean {
  const accent = data.accent || DEFAULT_ACCENT;
  const matches = data.matches ?? [];
  const wins = matches.filter((m) => m.goals_for > m.goals_against).length;
  const draws = matches.filter((m) => m.goals_for === m.goals_against).length;
  const losses = matches.filter((m) => m.goals_for < m.goals_against).length;
  const gf = matches.reduce((a, m) => a + m.goals_for, 0);
  const ga = matches.reduce((a, m) => a + m.goals_against, 0);
  const cleanSheets = matches.filter((m) => m.goals_against === 0).length;
  const ts = data.teamStats;

  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1080;
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;

  // Background
  const grad = ctx.createLinearGradient(0, 0, 0, 1080);
  grad.addColorStop(0, '#0a0a15');
  grad.addColorStop(1, '#12121c');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1080, 1080);

  // Accent bar
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, 1080, 8);

  // Team & season
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 48px system-ui, sans-serif';
  ctx.fillText(data.teamName || 'My Team', 540, 100);
  ctx.fillStyle = '#9ca3af';
  ctx.font = '28px system-ui, sans-serif';
  ctx.fillText(data.seasonName, 540, 145);

  // Record
  ctx.fillStyle = accent;
  ctx.font = 'bold 72px system-ui, sans-serif';
  ctx.fillText(`${wins}W  ${draws}D  ${losses}L`, 540, 260);

  // Goals
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 36px system-ui, sans-serif';
  ctx.fillText(`${gf} goals scored · ${ga} conceded`, 540, 330);

  // Stats grid (6 tiles, 3 columns)
  const stats: Array<{ label: string; value: string }> = [
    { label: 'MATCHES', value: String(matches.length) },
    { label: 'WIN RATE', value: matches.length > 0 ? `${((wins / matches.length) * 100).toFixed(0)}%` : '0%' },
    { label: 'CLEAN SHEETS', value: String(cleanSheets) },
    { label: 'AVG POSSESSION', value: fmtStat(ts?.average_possession, '%') },
    { label: 'AVG XG', value: fmtStat(ts?.xg) },
    { label: 'PASS ACCURACY', value: fmtStat(ts?.avg_pass_accuracy, '%') },
  ];
  stats.forEach((s, i) => {
    const col = i % 3;
    const row = Math.floor(i / 3);
    const x = 120 + col * 300;
    const y = 420 + row * 140;
    ctx.fillStyle = '#1e1e30';
    ctx.beginPath();
    roundRect(ctx, x, y, 260, 110, 12);
    ctx.fill();
    ctx.fillStyle = '#6b7280';
    ctx.font = '16px system-ui, sans-serif';
    ctx.fillText(s.label, x + 130, y + 35);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 40px system-ui, sans-serif';
    ctx.fillText(s.value, x + 130, y + 85);
  });

  // Top scorer
  if (data.topScorer && data.topScorer.goals > 0) {
    ctx.fillStyle = '#374151';
    ctx.fillRect(120, 730, 840, 1);
    ctx.fillStyle = '#9ca3af';
    ctx.font = '20px system-ui, sans-serif';
    ctx.fillText('TOP SCORER', 540, 775);
    ctx.fillStyle = '#10b981';
    ctx.font = 'bold 36px system-ui, sans-serif';
    ctx.fillText(`${playerDisplayName(data.topScorer.name)} — ${data.topScorer.goals} goals`, 540, 825);
  }

  // Footer
  ctx.fillStyle = '#374151';
  ctx.font = '18px system-ui, sans-serif';
  ctx.fillText('FM Stats Tracker', 540, 1040);

  canvas.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.download = `${(data.seasonName || 'season').replace(/[^\w-]+/g, '_')}_stats_card.png`;
    link.href = url;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }, 'image/png');
  return true;
}

function fmtStat(v: string | number | null | undefined, suffix = ''): string {
  if (v == null || v === '') return '—';
  return `${v}${suffix}`;
}

// roundRect isn't in every TS lib target — draw it manually for portability.
function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
