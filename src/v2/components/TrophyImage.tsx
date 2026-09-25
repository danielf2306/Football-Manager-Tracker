import * as React from 'react';
import {
  trophyOverrideUrl,
  trophyDefaultUrl,
  useTrophyOverrideVersion,
} from '../lib/trophyImages';
import { competitionAccent } from '../lib/competitionColor';

/* ──────────────────────────────────────────────────────────────────────────
   TrophyImage — renders a competition's trophy with a 3-tier fallback:

     1. User-uploaded override at /api/competitions/<name>/trophy?v=<updated>
     2. Bundled default at /trophies/<slug>.webp (shipped in /public/)
     3. Inline SVG silhouette in the competition's accent colour

   The two image URLs are tried in order via a load-error chain: if the
   override endpoint 404s (nothing uploaded yet) OR the bundled default
   404s (competition has no shipped image), we advance to the next tier.
   The SVG is drawn once both fail, so the tile always has something —
   no more grey "🏆 emoji" fallback that reads worse than the shape it
   replaces on Windows / older Androids.

   The SVG is a classic two-handled cup on a stem, filled with the
   competition's own accent hue (`competitionAccent()`), so unset
   competitions land on a warm gold and known ones (CL indigo, Europa
   orange, State Cup red, …) get their own colour without shipping a
   single asset. Users can still upload a real photo any time via the
   TrophyUploader to override the silhouette.

   Subscribes to the trophy override cache so an upload / delete
   re-renders every mounted <TrophyImage /> straight away.
   ────────────────────────────────────────────────────────────────────── */

type Stage = 'override' | 'default' | 'svg';

/** Standalone SVG trophy — sized by the caller via width/height on the
 *  <svg> tag. Kept inline so the fill can pick up the caller's colour
 *  directly and there's no extra HTTP request per trophy. */
function TrophySilhouette({ color, size }: { color: string; size: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden
    >
      {/* Left + right handle arcs, drawn behind the cup so they read as loops */}
      <path
        d="M13 12 Q4 12 4 20 Q4 28 13 28"
        fill="none"
        stroke={color}
        strokeWidth="3"
        strokeLinecap="round"
      />
      <path
        d="M35 12 Q44 12 44 20 Q44 28 35 28"
        fill="none"
        stroke={color}
        strokeWidth="3"
        strokeLinecap="round"
      />
      {/* Cup bowl — bell curve tapering from the wide rim to a rounded base */}
      <path
        d="M11 8 L37 8 L35 28 Q35 33 30 33 L18 33 Q13 33 13 28 Z"
        fill={color}
      />
      {/* Inner rim highlight so the bowl doesn't read as flat */}
      <path
        d="M13 10 L35 10"
        stroke="rgba(255,255,255,0.35)"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      {/* Stem */}
      <rect x="21.5" y="33" width="5" height="6" fill={color} />
      {/* Base — a small plinth under the stem */}
      <rect x="13" y="39" width="22" height="4" rx="1.5" fill={color} />
      {/* Base shadow strip so the plinth doesn't blur into the stem */}
      <rect
        x="13"
        y="39"
        width="22"
        height="1.5"
        rx="0.75"
        fill="rgba(0,0,0,0.18)"
      />
    </svg>
  );
}

export function TrophyImage({
  competition,
  size = 24,
  className,
  style,
}: {
  competition: string | null | undefined;
  size?: number;
  className?: string;
  style?: React.CSSProperties;
}) {
  useTrophyOverrideVersion();

  const override = trophyOverrideUrl(competition);
  const bundled = trophyDefaultUrl(competition);

  // Start at the first tier that has a candidate URL; skip straight to
  // the SVG silhouette when neither an override nor a bundled asset
  // exists (the vast majority of competitions today).
  const initial: Stage = override ? 'override' : bundled ? 'default' : 'svg';
  const [stage, setStage] = React.useState<Stage>(initial);

  // If the competition or its override changes, restart the fallback
  // chain from the top so a fresh upload takes effect immediately.
  React.useEffect(() => {
    setStage(override ? 'override' : bundled ? 'default' : 'svg');
  }, [override, bundled]);

  const box: React.CSSProperties = {
    width: size,
    height: size,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    lineHeight: 1,
    ...style,
  };

  if (stage === 'svg' || (!override && !bundled)) {
    const colour = competition ? competitionAccent(competition) : '#f59e0b';
    return (
      <span className={className} style={box} aria-hidden>
        <TrophySilhouette color={colour} size={size} />
      </span>
    );
  }

  const src = stage === 'override' ? (override as string) : (bundled as string);

  return (
    <span className={className} style={box} aria-hidden>
      <img
        src={src}
        alt=""
        style={{ width: '100%', height: '100%', objectFit: 'contain' }}
        draggable={false}
        onError={() => {
          if (stage === 'override' && bundled) setStage('default');
          else setStage('svg');
        }}
      />
    </span>
  );
}
