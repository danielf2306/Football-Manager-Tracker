import * as React from 'react';

/* ──────────────────────────────────────────────────────────────────────────
   Redesign motion primitives ("fmx").

   Ported from the design prototype's ui.jsx, adapted to the app's React/TS
   stack. Each primitive degrades gracefully under prefers-reduced-motion and
   renders its END state immediately (so SSR / static captures look right).

   Nothing imports these yet — they land with the screen-by-screen port.
   ────────────────────────────────────────────────────────────────────── */

/** True when the user has asked for reduced motion (reactive to changes). */
export function useReducedMotion(): boolean {
  const get = () =>
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const [reduced, setReduced] = React.useState<boolean>(() => !!get());
  React.useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mq) return;
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);
  return reduced;
}

/* ─── CountUp — animates to value on mount / when value changes ──────────── */
export function CountUp({
  value,
  dur = 900,
  decimals = 0,
  prefix = '',
  suffix = '',
  className,
}: {
  value: number;
  dur?: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  className?: string;
}) {
  const reduced = useReducedMotion();
  const [disp, setDisp] = React.useState<number>(reduced ? value : 0);
  const raf = React.useRef(0);
  const prevRef = React.useRef<number>(reduced ? value : 0);

  React.useEffect(() => {
    if (reduced) {
      setDisp(value);
      prevRef.current = value;
      return;
    }
    const start = performance.now();
    const from = prevRef.current;
    const to = Number(value) || 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / dur);
      const e = 1 - Math.pow(1 - p, 3); // easeOutCubic
      setDisp(from + (to - from) * e);
      if (p < 1) raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    const done = window.setTimeout(() => setDisp(to), dur + 120);
    prevRef.current = to;
    return () => {
      cancelAnimationFrame(raf.current);
      window.clearTimeout(done);
    };
  }, [value, dur, reduced]);

  const n = decimals ? disp.toFixed(decimals) : Math.round(disp).toString();
  return (
    <span className={className}>
      {prefix}
      {n}
      {suffix}
    </span>
  );
}

/* ─── Ring — animated SVG progress ring (e.g. win-rate) ─────────────────── */
export function Ring({
  pct,
  size = 64,
  sw = 7,
  tint = 'var(--accent-strong, var(--accent))',
  track = 'var(--surface-3)',
  children,
}: {
  pct: number;
  size?: number;
  sw?: number;
  tint?: string;
  track?: string;
  children?: React.ReactNode;
}) {
  const reduced = useReducedMotion();
  const r = (size - sw) / 2;
  const c = 2 * Math.PI * r;
  const [p, setP] = React.useState<number>(reduced ? pct : 0);

  React.useEffect(() => {
    if (reduced) {
      setP(pct);
      return;
    }
    const id = window.setTimeout(() => setP(pct), 40);
    return () => window.clearTimeout(id);
  }, [pct, reduced]);

  return (
    <div style={{ position: 'relative', width: size, height: size, flex: 'none' }}>
      <svg width={size} height={size} style={{ transform: 'rotate(-90deg)' }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={track} strokeWidth={sw} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={tint}
          strokeWidth={sw}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c - (c * Math.max(0, Math.min(100, p))) / 100}
          style={{
            transition: reduced ? 'none' : 'stroke-dashoffset 1.1s cubic-bezier(.2,.8,.3,1)',
          }}
        />
      </svg>
      <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}>
        {children}
      </div>
    </div>
  );
}

/* ─── GlowField — result-tinted ambient blobs behind a screen header ─────── */
export function GlowField({ tint = 'var(--accent-strong, var(--accent))' }: { tint?: string }) {
  return (
    <div
      aria-hidden="true"
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        height: 380,
        zIndex: 0,
        pointerEvents: 'none',
        overflow: 'hidden',
      }}
    >
      <div
        className="fmx-glow-blob"
        style={{
          position: 'absolute',
          top: -120,
          right: -60,
          width: 280,
          height: 280,
          borderRadius: '50%',
          background: tint,
          opacity: 0.18,
          filter: 'blur(46px)',
        }}
      />
      <div
        className="fmx-glow-blob fmx-glow-blob-2"
        style={{
          position: 'absolute',
          top: -40,
          left: -80,
          width: 240,
          height: 240,
          borderRadius: '50%',
          background: tint,
          opacity: 0.12,
          filter: 'blur(46px)',
        }}
      />
    </div>
  );
}

/* ─── AmbientBackground — global living backdrop ──────────────────────────
   Rendered once at the app root (inside .fmx-app). Two drifting team-tinted
   blobs that show on every screen, in both themes. All the styling/animation
   (and reduced-motion handling) lives in .fmx-ambient* in index.css. */
export function AmbientBackground() {
  return (
    <div aria-hidden="true" className="fmx-ambient">
      <div className="fmx-ambient-blob fmx-ambient-a" />
      <div className="fmx-ambient-blob fmx-ambient-b" />
    </div>
  );
}

/** Tint helper: pick the result-tinted glow colour for a W/D/L. */
export function resultTint(result: 'W' | 'D' | 'L'): string {
  return result === 'W' ? 'var(--pos)' : result === 'L' ? 'var(--neg)' : 'var(--accent-strong, var(--accent))';
}

/**
 * Canonical match-rating colour, used everywhere a rating is tinted by quality.
 * Three bands (kept in one place so the thresholds stay consistent):
 *   ≥ 7.00          → green  (--pos)
 *   6.00 – 6.99     → grey   (--ink-2)
 *   ≤ 5.99          → red    (--neg)
 * An unrated/`null` value renders in the faint ink (--ink-4).
 */
export function ratingColor(rating: number | null | undefined): string {
  if (rating == null || rating <= 0) return 'var(--ink-4)';
  if (rating >= 7) return 'var(--pos)';
  if (rating >= 6) return 'var(--ink-2)';
  return 'var(--neg)';
}
