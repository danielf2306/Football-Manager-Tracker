import * as React from 'react';
import { getPlayerPhoto, usePlayerPhotoVersion } from '../lib/playerPhotos';

/* ──────────────────────────────────────────────────────────────────────────
   PlayerAvatar — the small tile shown next to a player name across the
   app. Mirrors ClubCrest for teams. Renders either:

     - the uploaded headshot if the user set one via
       PUT /api/players/:id/photo, or
     - a soft grey tile with the player's shirt number, or their
       initials if there's no number.

   Subscribes to the playerPhotos cache so it re-renders instantly when
   a photo is saved elsewhere.
   ────────────────────────────────────────────────────────────────────── */

export function PlayerAvatar({
  playerId,
  name,
  shirtNumber,
  size = 40,
  radius,
  className,
  style,
}: {
  playerId: number | null | undefined;
  name?: string | null;
  shirtNumber?: number | null;
  size?: number;
  radius?: number;
  className?: string;
  style?: React.CSSProperties;
}) {
  usePlayerPhotoVersion();
  const photo = playerId ? getPlayerPhoto(playerId) : null;
  const r = radius ?? Math.round(size / 2);

  const cover: React.CSSProperties = {
    width: size,
    height: size,
    borderRadius: r,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    overflow: 'hidden',
    ...style,
  };

  if (photo) {
    return (
      <span className={className} style={cover} aria-hidden>
        <img
          src={photo}
          alt=""
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'cover',
          }}
          draggable={false}
        />
      </span>
    );
  }

  // Fallback: shirt number if we have one, otherwise initials of the
  // last word of the name (matches how the app already shows names —
  // most players are keyed by last name from OCR).
  const fallback =
    shirtNumber != null
      ? String(shirtNumber)
      : (name ?? '')
          .trim()
          .split(/\s+/)
          .filter(Boolean)
          .slice(-1)[0]
          ?.slice(0, 2)
          .toUpperCase() ?? '?';

  return (
    <span
      className={className}
      style={{
        ...cover,
        background: 'var(--surface-3, color-mix(in srgb, var(--ink) 12%, var(--surface)))',
        color: 'var(--ink-2)',
        fontWeight: 800,
        fontSize: Math.max(10, Math.round(size * 0.42)),
        letterSpacing: '.02em',
      }}
      aria-hidden
    >
      {fallback}
    </span>
  );
}
