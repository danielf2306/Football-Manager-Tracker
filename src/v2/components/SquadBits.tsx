import * as React from 'react';
import { type Line, LINE } from '../lib/squadPositions';

/* ──────────────────────────────────────────────────────────────────────────
   SquadBits — small presentational atoms shared across the redesigned Squad
   screen (pitch tokens, roster cards, swap rows): the rating chip, the shirt
   badge and the U21 pill. Kept in one place so the tiers/sizes stay consistent.
   ────────────────────────────────────────────────────────────────────── */

/** Rating-chip tiers — the same language used across the app. */
export function ratingTier(r: number): { c: string; bg: string } {
  if (r >= 7.4) return { c: '#1f9d6b', bg: 'rgba(52,211,153,.16)' };
  if (r >= 7.0) return { c: '#2f6fe0', bg: 'rgba(59,111,245,.14)' };
  if (r >= 6.85) return { c: '#cf9412', bg: 'rgba(245,185,69,.18)' };
  return { c: 'var(--ink-3)', bg: 'var(--surface-3)' };
}

export function RatingChip({ r, big = false }: { r: number | null; big?: boolean }) {
  const t = r != null && r > 0 ? ratingTier(r) : { c: 'var(--ink-3)', bg: 'var(--surface-3)' };
  return (
    <span
      className="fmx-exp fmx-num text-center"
      style={{
        minWidth: big ? 50 : 40,
        padding: big ? '6px 8px' : '4px 6px',
        borderRadius: 8,
        background: t.bg,
        color: t.c,
        fontWeight: 800,
        fontSize: big ? 15 : 13,
      }}
    >
      {r != null && r > 0 ? r.toFixed(2) : '–'}
    </span>
  );
}

export function ShirtBadge({ shirt, line, size = 34 }: { shirt: number | null; line: Line; size?: number }) {
  const l = LINE[line];
  return (
    <div
      className="fmx-exp fmx-num grid place-items-center shrink-0"
      style={{
        width: size,
        height: size,
        borderRadius: 10,
        background: l.soft,
        color: l.c,
        fontWeight: 800,
        fontSize: size > 30 ? 13 : 11,
      }}
    >
      {shirt != null ? shirt : '–'}
    </div>
  );
}

export function U21Badge() {
  return (
    <span
      className="inline-grid place-items-center font-bold"
      style={{ height: 17, padding: '0 6px', fontSize: 9.5, borderRadius: 999, background: 'var(--sky-soft)', color: 'var(--sky)' }}
    >
      U21
    </span>
  );
}
