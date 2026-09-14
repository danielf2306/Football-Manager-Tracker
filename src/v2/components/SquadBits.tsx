import * as React from 'react';
import { getPlayerPhoto, usePlayerPhotoVersion } from '../lib/playerPhotos';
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

/** The tile to the left of a player's name. Shows their headshot when one
 *  has been uploaded, and the shirt number when not — with the number kept
 *  as a corner pill over the photo, so having a picture never costs you the
 *  number. Callers without a player id (the Best XI swap list) just get the
 *  number tile. */
export function ShirtBadge({
  shirt,
  line,
  size = 34,
  playerId,
}: {
  shirt: number | null;
  line: Line;
  size?: number;
  playerId?: number | null;
}) {
  const l = LINE[line];
  usePlayerPhotoVersion();
  // Remember which src failed rather than a boolean: a boolean would null the
  // photo, which would change the value the reset effect watches, which would
  // clear the boolean and retry the same broken image forever. Keyed on the
  // src, a replaced photo retries by itself and a broken one stays down.
  const [failedSrc, setFailedSrc] = React.useState<string | null>(null);
  const stored = playerId ? getPlayerPhoto(playerId) : null;
  const photo = stored && stored !== failedSrc ? stored : null;

  // ~28% of the tile. At the roster's 36px that is 10px — down from the 15x14
  // it was, which covered most of a shoulder and read as the point of the
  // tile rather than a footnote on it.
  const pill = Math.max(9, Math.round(size * 0.28));

  const box: React.CSSProperties = {
    width: size,
    height: size,
    borderRadius: 10,
    background: l.soft,
    color: l.c,
    fontWeight: 800,
    fontSize: size > 30 ? 13 : 11,
  };

  if (!photo) {
    return (
      <div className="fmx-exp fmx-num grid place-items-center shrink-0" style={box}>
        {shirt != null ? shirt : '–'}
      </div>
    );
  }

  return (
    <div className="shrink-0" style={{ ...box, position: 'relative', overflow: 'hidden' }}>
      <img
        src={photo}
        alt=""
        loading="lazy"
        decoding="async"
        onError={() => setFailedSrc(photo)}
        style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
      />
      {shirt != null && (
        <span
          className="fmx-exp fmx-num"
          style={{
            position: 'absolute', right: 0, bottom: 0,
            // Scales with the tile so it stays a corner mark rather than a
            // badge sitting on the player's face. Two digits still fit: the
            // pill grows sideways from minWidth, it doesn't clip.
            minWidth: pill, height: pill, padding: '0 2px',
            display: 'grid', placeItems: 'center',
            borderRadius: Math.round(pill / 3), background: l.c, color: '#fff',
            fontSize: Math.max(7, Math.round(size * 0.2)), fontWeight: 800, lineHeight: 1,
            boxShadow: '0 0 0 1px var(--surface)',
          }}
        >
          {shirt}
        </span>
      )}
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
