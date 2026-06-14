import * as React from 'react';
import { cn } from '@/src/lib/utils';

/* ──────────────────────────────────────────────────────────────────────────
   Toggle — the pill switch from the Settings mockups.

   Uncontrolled by default — pass `checked` + `onChange` to control. The
   knob slides 16px and the track flips to the active team color when on.
   ────────────────────────────────────────────────────────────────────── */

export type ToggleProps = {
  checked: boolean;
  onChange?: (next: boolean) => void;
  disabled?: boolean;
  /** Optional accessible label for screen readers. */
  'aria-label'?: string;
  className?: string;
};

export function Toggle({ checked, onChange, disabled, className, ...aria }: ToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange?.(!checked)}
      className={cn(
        'relative w-9 h-5 rounded-full transition-colors duration-200',
        'disabled:opacity-50 disabled:cursor-not-allowed',
        checked ? 'bg-[var(--accent)]' : 'bg-[var(--surface-3)]',
        className
      )}
      {...aria}
    >
      <span
        className={cn(
          'absolute top-[3px] w-[14px] h-[14px] rounded-full bg-white transition-[left] duration-200',
          checked ? 'left-[19px]' : 'left-[3px]'
        )}
      />
    </button>
  );
}
