import * as React from 'react';
import { cn } from '@/src/lib/utils';

/* ──────────────────────────────────────────────────────────────────────────
   Stepper — the dotted progress bar at the top of multi-step wizards.

   Used in:
   - #30 New Save (3 steps: country → club → manager)
   - #32 Switch Club (2 steps: country → club)
   - any future onboarding flow

   Each step renders as a 24px circle: completed → soft-filled with check,
   active → solid team-bg with the index, future → muted gray.
   ────────────────────────────────────────────────────────────────────── */

export type Step = {
  /** Short label shown under the step (e.g. "Country"). Optional. */
  label?: string;
};

export type StepperProps = {
  steps: Step[];
  /** Zero-based index of the active step. */
  current: number;
  className?: string;
};

export function Stepper({ steps, current, className }: StepperProps) {
  return (
    <div className={className}>
      <div className="flex items-center gap-2">
        {steps.map((_, i) => {
          const isDone = i < current;
          const isActive = i === current;
          return (
            <React.Fragment key={i}>
              <div
                className={cn(
                  'w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold',
                  isDone && 'team-bg-soft team-border team-text border',
                  isActive && 'team-bg text-white',
                  !isDone && !isActive && 'bg-[var(--surface-3)] text-[color:var(--ink-3)]'
                )}
              >
                {isDone ? '✓' : i + 1}
              </div>
              {i < steps.length - 1 && (
                <div
                  className={cn(
                    'flex-1 h-[2px]',
                    i < current ? 'team-bg' : 'bg-[var(--surface-3)]'
                  )}
                />
              )}
            </React.Fragment>
          );
        })}
      </div>
      {steps.some((s) => s.label) && (
        <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-[color:var(--ink-3)] mt-1.5">
          {steps.map((s, i) => (
            <span
              key={i}
              className={cn(
                i === current && 'team-text font-bold',
                i < current && 'team-text'
              )}
            >
              {s.label}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
