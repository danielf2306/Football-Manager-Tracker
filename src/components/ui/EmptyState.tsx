import * as React from 'react';
import { cn } from '@/src/lib/utils';

/* ──────────────────────────────────────────────────────────────────────────
   EmptyState — the illustrated empty/zero state shared by #35-40
   (no seasons, no matches, no players, no stats, no transfers, no rivals).

   Renders a soft radial-tinted icon in the active team color, a headline,
   one description line, and the primary CTA. Pass `secondary` for the
   muted text link below the CTA ("or import from backup").
   ────────────────────────────────────────────────────────────────────── */

export type EmptyStateProps = {
  /** Lucide icon component (will be sized to 30px). */
  icon: React.ReactNode;
  title: React.ReactNode;
  description?: React.ReactNode;
  /** Primary CTA — typically rendered with the team color and an icon. */
  cta?: React.ReactNode;
  /** Optional secondary link/note shown below the CTA. */
  secondary?: React.ReactNode;
  className?: string;
};

export function EmptyState({
  icon,
  title,
  description,
  cta,
  secondary,
  className,
}: EmptyStateProps) {
  return (
    <div className={cn('text-center py-10 px-3', className)}>
      <div
        className="relative w-20 h-20 mx-auto mb-4 flex items-center justify-center rounded-full"
        style={{ background: 'radial-gradient(circle, var(--team-soft) 0%, transparent 70%)' }}
      >
        <span
          className="absolute inset-[-8px] rounded-full border border-dashed"
          style={{ borderColor: 'rgba(255,255,255,0.06)' }}
        />
        <span className="text-[color:var(--accent)] text-3xl">{icon}</span>
      </div>
      <h3 className="text-base font-bold text-[color:var(--ink)] mb-1">{title}</h3>
      {description && (
        <p className="text-xs text-[color:var(--ink-2)] mb-5 px-3 max-w-sm mx-auto">{description}</p>
      )}
      {cta}
      {secondary && <div className="text-[10px] text-[color:var(--ink-3)] mt-3">{secondary}</div>}
    </div>
  );
}
