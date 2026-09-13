import * as React from 'react';
import { clubBrandColors } from '../lib/clubColor';
import { readableForeground } from '../lib/colorNames';
import {
  clubShortLabel,
  getClubLogoOverride,
  useMetaVersion,
} from '../lib/clubMetaOverrides';
import { useOverrideVersion } from '../lib/clubColorOverrides';

/* ──────────────────────────────────────────────────────────────────────────
   ClubCrest — the small tile shown next to a club name across the app
   (Save home, Home hero, Rivals card, etc.). Renders either:

     - the uploaded crest image if the user set one via
       PUT /api/teams/:teamName/logo, or
     - a colour-gradient tile with the club's short label (user-override
       or auto-initials) as fallback.

   Subscribes to both override caches so it re-renders instantly when
   the user saves a new colour, short-name, or logo.
   ────────────────────────────────────────────────────────────────────── */

export function ClubCrest({
  name,
  size = 40,
  radius = 10,
  fontSize,
  className,
  style,
}: {
  name: string | null | undefined;
  size?: number;
  radius?: number;
  fontSize?: number;
  className?: string;
  style?: React.CSSProperties;
}) {
  // Re-render whenever any override changes so the tile picks up
  // colour/short/logo edits without a full remount.
  useOverrideVersion();
  useMetaVersion();

  const logo = getClubLogoOverride(name);
  const label = clubShortLabel(name);

  const cover: React.CSSProperties = {
    width: size,
    height: size,
    borderRadius: radius,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    overflow: 'hidden',
    ...style,
  };

  if (logo) {
    return (
      <span className={className} style={cover} aria-hidden>
        <img
          src={logo}
          alt=""
          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
          draggable={false}
        />
      </span>
    );
  }

  const colours = name ? clubBrandColors(name) : null;
  const primary = colours?.primary ?? '#4a4a4a';
  const secondary = colours?.secondary ?? readableForeground(primary);
  const ink = readableForeground(primary);
  const gradient = `linear-gradient(135deg, ${primary}, ${secondary})`;

  // Base font is proportional to tile size; long user labels (e.g.
  // "B. Sakhnin", 10 chars) get shrunk further so they still fit inside
  // the tile instead of clipping.
  const baseFont = fontSize ?? Math.max(10, Math.round(size * 0.35));
  const chars = label.length;
  const scale = chars <= 4 ? 1 : chars <= 6 ? 0.78 : chars <= 8 ? 0.62 : 0.5;
  const resolvedFont = Math.max(8, Math.round(baseFont * scale));

  return (
    <span
      className={className}
      style={{
        ...cover,
        background: gradient,
        color: ink,
        fontWeight: 800,
        fontSize: resolvedFont,
        letterSpacing: chars <= 4 ? '.03em' : '.01em',
        padding: chars > 4 ? '0 4px' : 0,
        textAlign: 'center',
        lineHeight: 1,
      }}
      aria-hidden
    >
      {label}
    </span>
  );
}
