import * as React from 'react';
import {
  trophyOverrideUrl,
  trophyDefaultUrl,
  useTrophyOverrideVersion,
} from '../lib/trophyImages';

/* ──────────────────────────────────────────────────────────────────────────
   TrophyImage — renders a competition's trophy with a 3-tier fallback:

     1. User-uploaded override at /api/competitions/<name>/trophy?v=<updated>
     2. Bundled default at /trophies/<slug>.webp (shipped in /public/)
     3. 🏆 emoji glyph

   The two image URLs are tried in order via a load-error chain: if the
   override endpoint 404s (nothing uploaded yet) OR the bundled default
   404s (competition has no shipped image), we advance to the next tier.
   The emoji is drawn once both fail, so the tile always has something.

   Subscribes to the trophy override cache so an upload / delete
   re-renders every mounted <TrophyImage /> straight away.
   ────────────────────────────────────────────────────────────────────── */

type Stage = 'override' | 'default' | 'emoji';

export function TrophyImage({
  competition,
  size = 24,
  className,
  style,
  emojiClassName,
}: {
  competition: string | null | undefined;
  size?: number;
  className?: string;
  style?: React.CSSProperties;
  emojiClassName?: string;
}) {
  useTrophyOverrideVersion();

  const override = trophyOverrideUrl(competition);
  const bundled = trophyDefaultUrl(competition);

  // Start at the first tier that has a candidate URL.
  const initial: Stage = override ? 'override' : bundled ? 'default' : 'emoji';
  const [stage, setStage] = React.useState<Stage>(initial);

  // If the competition or its override changes, restart the fallback
  // chain from the top so a fresh upload takes effect immediately.
  React.useEffect(() => {
    setStage(override ? 'override' : bundled ? 'default' : 'emoji');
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

  if (stage === 'emoji' || (!override && !bundled)) {
    return (
      <span
        className={emojiClassName ?? className}
        style={{ ...box, fontSize: Math.round(size * 0.9) }}
        aria-hidden
      >
        🏆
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
          else setStage('emoji');
        }}
      />
    </span>
  );
}
