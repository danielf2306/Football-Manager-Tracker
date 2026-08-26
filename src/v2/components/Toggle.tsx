import * as React from 'react';

/* ──────────────────────────────────────────────────────────────────────────
   Toggle — iOS-style on/off switch. The "on" track uses the active club
   colour (var(--accent)); "off" is neutral grey.
   ────────────────────────────────────────────────────────────────────── */

export function Toggle({
  checked,
  onChange,
  size = 'md',
  disabled = false,
  ariaLabel,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  size?: 'sm' | 'md';
  disabled?: boolean;
  ariaLabel?: string;
}) {
  const w = size === 'sm' ? 38 : 46;
  const h = size === 'sm' ? 23 : 28;
  const knob = size === 'sm' ? 19 : 24;
  const travel = w - knob - 4;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
      className="relative inline-flex shrink-0 rounded-full transition-colors disabled:opacity-50"
      style={{
        width: w,
        height: h,
        background: checked ? 'var(--accent-strong, var(--accent))' : '#3a3a46',
      }}
    >
      <span
        className="absolute rounded-full bg-white"
        style={{
          top: 2,
          left: 2,
          width: knob,
          height: knob,
          boxShadow: '0 1px 3px rgba(0,0,0,.45)',
          transform: checked ? `translateX(${travel}px)` : 'none',
          transition: 'transform .2s cubic-bezier(.3,1.3,.5,1)',
        }}
      />
    </button>
  );
}
