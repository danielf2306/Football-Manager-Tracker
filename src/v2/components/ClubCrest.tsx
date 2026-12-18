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
  // If the crest image fails to load (e.g. blocked or missing), fall back
  // to the letter tile instead of a broken-image placeholder. Reset when
  // the logo URL changes so a fixed crest gets another chance.
  const [logoFailed, setLogoFailed] = React.useState(false);
  React.useEffect(() => {
    setLogoFailed(false);
  }, [logo]);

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

  if (logo && !logoFailed) {
    // objectFit: contain shows the whole crest without cropping (Wikipedia
    // crests bleed to the edges — cover was eating those edges). No scale
    // transform any more: the 1.1x we had was still clipping the tips of
    // shields whose crest touches the file edge. Whole image, no crop.
    return (
      <span className={className} style={cover} aria-hidden>
        <img
          src={logo}
          alt=""
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'contain',
          }}
          draggable={false}
          onError={() => setLogoFailed(true)}
        />
      </span>
    );
  }

  const colours = name ? clubBrandColors(name) : null;
  const primary = colours?.primary ?? '#4a4a4a';
  const secondary = colours?.secondary ?? readableForeground(primary);
  const ink = readableForeground(primary);
  const gradient = `linear-gradient(135deg, ${primary}, ${secondary})`;

  // Tile letters — up to 4 chars. A 4-char label is a touch tighter
  // than 2-3 chars, so shrink slightly at that boundary so it still
  // reads cleanly inside the tile.
  const baseFont = fontSize ?? Math.max(10, Math.round(size * 0.35));
  const chars = label.length;
  const resolvedFont = chars <= 3 ? baseFont : Math.max(8, Math.round(baseFont * 0.85));

  return (
    <span
      className={className}
      style={{
        ...cover,
        background: gradient,
        color: ink,
        fontWeight: 800,
        fontSize: resolvedFont,
        letterSpacing: '.03em',
        textAlign: 'center',
        lineHeight: 1,
      }}
      aria-hidden
    >
      {label}
    </span>
  );
}
