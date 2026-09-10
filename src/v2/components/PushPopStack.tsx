import * as React from 'react';
import { usePushCenter } from '../hooks/PushCenter';

/* Top-of-screen banner stack. Rendered at app root by PushCenterProvider's
   consumer. When an FCM push lands, it slides in from the top, tinted in
   the active team's colour to match the phone's Edge Lighting. Auto-
   dismisses after a few seconds, or the user swipes it away. */

export function PushPopStack() {
  const { pops, dismissPop } = usePushCenter();
  if (pops.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed left-0 right-0 top-0 z-[80] px-3 pt-[calc(env(safe-area-inset-top,0px)+8px)] pointer-events-none flex flex-col gap-2 items-center"
    >
      {pops.map((p) => (
        <React.Fragment key={p.id}>
          <PushPop
            title={p.title}
            body={p.body}
            teamColor={p.teamColor}
            onDismiss={() => dismissPop(p.id)}
          />
        </React.Fragment>
      ))}
    </div>
  );
}

interface PushPopProps {
  title: string;
  body: string;
  teamColor: string | null;
  onDismiss: () => void;
}

function PushPop({ title, body, teamColor, onDismiss }: PushPopProps) {
  const tint = teamColor && /^#[0-9a-fA-F]{6}$/.test(teamColor)
    ? teamColor
    : 'var(--team, #2563eb)';

  return (
    <button
      type="button"
      onClick={onDismiss}
      className="pointer-events-auto text-left w-full max-w-[440px] rounded-xl relative overflow-hidden"
      style={{
        background: 'color-mix(in srgb, var(--surface, #0a0a15) 88%, transparent)',
        border: `1px solid color-mix(in srgb, ${tint} 55%, var(--line))`,
        boxShadow: `0 12px 32px -12px color-mix(in srgb, ${tint} 60%, transparent), 0 2px 10px rgba(0,0,0,0.35)`,
        backdropFilter: 'blur(14px)',
        WebkitBackdropFilter: 'blur(14px)',
        animation: 'fmPushPopIn 320ms cubic-bezier(.16,1,.3,1) both',
      }}
    >
      {/* Team-colour glow along the top and left, echoes Samsung's Edge Lighting */}
      <span
        aria-hidden
        className="absolute top-0 left-0 right-0 h-[3px]"
        style={{
          background: `linear-gradient(90deg, transparent 0%, ${tint} 20%, ${tint} 80%, transparent 100%)`,
        }}
      />
      <span
        aria-hidden
        className="absolute -inset-x-8 -top-8 h-16 pointer-events-none"
        style={{
          background: `radial-gradient(closest-side, color-mix(in srgb, ${tint} 45%, transparent), transparent 70%)`,
          filter: 'blur(6px)',
        }}
      />

      <div className="relative flex items-start gap-3 px-3.5 py-3">
        <span
          aria-hidden
          className="mt-1 grid place-items-center shrink-0 rounded-lg"
          style={{
            width: 28, height: 28,
            background: `color-mix(in srgb, ${tint} 22%, transparent)`,
            border: `1px solid color-mix(in srgb, ${tint} 50%, transparent)`,
            color: tint,
          }}
        >
          <FootballGlyph />
        </span>
        <div className="min-w-0 flex-1">
          <p
            className="text-[13px] font-bold tracking-tight leading-snug"
            style={{ color: 'var(--ink, #fff)' }}
          >
            {title}
          </p>
          {body && (
            <p
              className="text-[12px] leading-snug mt-0.5"
              style={{ color: 'var(--ink-2)' }}
            >
              {body}
            </p>
          )}
        </div>
      </div>

      <span
        aria-hidden
        className="absolute bottom-0 left-0 h-[2px]"
        style={{
          width: '100%',
          background: tint,
          transformOrigin: 'left center',
          animation: 'fmPushPopBar 6300ms linear forwards',
        }}
      />
    </button>
  );
}

/** Small football-themed glyph — matches the app's ambient renderer without
 *  pulling a large icon dependency. */
function FootballGlyph() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 3 L15 8 L21 9" />
      <path d="M12 3 L9 8 L3 9" />
      <path d="M15 8 L12 12 L9 8" />
      <path d="M12 12 L9 17 L3 15" />
      <path d="M12 12 L15 17 L21 15" />
      <path d="M9 17 L12 21 L15 17" />
    </svg>
  );
}
