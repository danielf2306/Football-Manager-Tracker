/* ──────────────────────────────────────────────────────────────────────────
   seasonReviewCard — a 1080×1350 (4:5, Instagram portrait) PNG of the
   Season Review: record + finish, trophies, top scorer, match of the
   season, biggest win, streaks and up to four "did you know" lines.

   Pure <canvas>, same approach and palette as seasonCard.ts (canvas can't
   read CSS custom properties, so the card carries its own fixed colours;
   the club accent is passed in).
   ────────────────────────────────────────────────────────────────────── */

import { playerDisplayName } from './playerDisplay';

export type SeasonReviewCardData = {
  teamName: string;
  seasonName: string;
  /** Club primary colour (hex). */
  accent: string | null;
  record: { w: number; d: number; l: number; gf: number; ga: number };
  position: number | null;
  teams: number | null;
  trophies: string[];
  topScorer: { name: string; goals: number } | null;
  matchOfTheSeason: string | null;
  biggestWin: string | null;
  winStreak: number;
  unbeaten: number;
  facts: string[];
};

const W = 1080;
const H = 1350;
const DEFAULT_ACCENT = '#3b82f6';

function ordinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Shrink the font until `text` fits `maxW`, then draw it. */
function fitText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number, size: number, weight = 'bold'): void {
  let s = size;
  ctx.font = `${weight} ${s}px system-ui, sans-serif`;
  while (ctx.measureText(text).width > maxW && s > 14) {
    s -= 2;
    ctx.font = `${weight} ${s}px system-ui, sans-serif`;
  }
  ctx.fillText(text, x, y);
}

/** Word-wrap `text` into at most `maxLines` lines of `maxW`. */
function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number, maxLines: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (ctx.measureText(next).width > maxW && line) {
      lines.push(line);
      line = w;
      if (lines.length === maxLines) break;
    } else {
      line = next;
    }
  }
  if (lines.length < maxLines && line) lines.push(line);
  return lines;
}

export function downloadSeasonReviewCard(d: SeasonReviewCardData): Promise<boolean> {
  const accent = d.accent || DEFAULT_ACCENT;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.resolve(false);

  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, '#0a0a15');
  grad.addColorStop(1, '#12121c');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, W, 10);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#9ca3af';
  ctx.font = 'bold 22px system-ui, sans-serif';
  ctx.fillText('SEASON REVIEW', W / 2, 70);
  ctx.fillStyle = '#ffffff';
  fitText(ctx, d.teamName, W / 2, 130, 960, 56);
  ctx.fillStyle = '#9ca3af';
  ctx.font = '30px system-ui, sans-serif';
  const finish = d.position != null ? ` · finished ${ordinal(d.position)}${d.teams ? ` of ${d.teams}` : ''}` : '';
  ctx.fillText(`${d.seasonName}${finish}`, W / 2, 178);

  // Record
  ctx.fillStyle = accent;
  ctx.font = 'bold 84px system-ui, sans-serif';
  ctx.fillText(`${d.record.w}W  ${d.record.d}D  ${d.record.l}L`, W / 2, 290);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 34px system-ui, sans-serif';
  ctx.fillText(`${d.record.gf} scored · ${d.record.ga} conceded`, W / 2, 345);

  let y = 400;
  if (d.trophies.length) {
    ctx.fillStyle = '#fbbf24';
    fitText(ctx, `🏆 ${d.trophies.join(' · ')}`, W / 2, y + 20, 960, 34);
    y += 70;
  }

  // Tiles: 2 × 2
  const tiles: Array<{ label: string; value: string }> = [
    { label: 'TOP SCORER', value: d.topScorer ? `${playerDisplayName(d.topScorer.name)} · ${d.topScorer.goals}` : '—' },
    { label: 'BIGGEST WIN', value: d.biggestWin ?? '—' },
    { label: 'LONGEST WIN STREAK', value: String(d.winStreak) },
    { label: 'LONGEST UNBEATEN RUN', value: String(d.unbeaten) },
  ];
  tiles.forEach((t, i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const x = 80 + col * 470;
    const ty = y + row * 150;
    ctx.fillStyle = '#1e1e30';
    roundRect(ctx, x, ty, 450, 130, 16);
    ctx.fill();
    ctx.fillStyle = '#6b7280';
    ctx.font = 'bold 18px system-ui, sans-serif';
    ctx.fillText(t.label, x + 225, ty + 42);
    ctx.fillStyle = '#ffffff';
    fitText(ctx, t.value, x + 225, ty + 98, 410, 40);
  });
  y += 320;

  // Match of the season
  if (d.matchOfTheSeason) {
    ctx.fillStyle = '#1e1e30';
    roundRect(ctx, 80, y, 920, 130, 16);
    ctx.fill();
    ctx.fillStyle = accent;
    ctx.fillRect(80, y + 16, 6, 98);
    ctx.fillStyle = '#fbbf24';
    ctx.font = 'bold 18px system-ui, sans-serif';
    ctx.fillText('🎬 MATCH OF THE SEASON', W / 2, y + 42);
    ctx.fillStyle = '#ffffff';
    fitText(ctx, d.matchOfTheSeason, W / 2, y + 98, 860, 42);
    y += 160;
  }

  // Facts
  ctx.font = '600 26px system-ui, sans-serif';
  for (const f of d.facts) {
    if (y > H - 140) break;
    ctx.fillStyle = '#d1d5db';
    for (const line of wrap(ctx, `💡 ${f}`, 900, 2)) {
      ctx.fillText(line, W / 2, y + 30);
      y += 36;
    }
    y += 14;
  }

  ctx.fillStyle = '#374151';
  ctx.font = '20px system-ui, sans-serif';
  ctx.fillText('FM Stats Tracker', W / 2, H - 40);

  return new Promise<boolean>((resolve) => {
    canvas.toBlob((blob) => {
      if (!blob) { resolve(false); return; }
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.download = `${(d.seasonName || 'season').replace(/[^\w-]+/g, '_')}_season_review.png`;
      link.href = url;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      resolve(true);
    }, 'image/png');
  });
}
