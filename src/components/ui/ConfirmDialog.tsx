import * as React from 'react';
import { cn } from '@/src/lib/utils';

/* ──────────────────────────────────────────────────────────────────────────
   ConfirmDialog — centered confirmation modal from the Confirmations design.

   Three tones map to the icon background + primary button color:
   - "destructive": rose. For permanent deletes (#41 Delete season, etc.).
   - "warning":     amber. For unsaved-changes / data-loss warnings (#42).
   - "neutral":     team color. For reversible-but-impactful actions
                    (#43 Reset all filters, etc.).

   For reversible deletes that fit the undo-toast pattern instead, do NOT
   render this dialog — use the inline Toast pattern from #44/45.
   ────────────────────────────────────────────────────────────────────── */

type Tone = 'destructive' | 'warning' | 'neutral';

const TONE_STYLES: Record<Tone, { iconBg: string; iconText: string; btn: string }> = {
  destructive: {
    iconBg: 'bg-rose-500/10 border border-rose-500/40',
    iconText: 'text-rose-400',
    btn: 'bg-rose-500 hover:bg-rose-600 text-white',
  },
  warning: {
    iconBg: 'bg-amber-400/10 border border-amber-400/40',
    iconText: 'text-amber-400',
    btn: 'team-bg text-white',
  },
  neutral: {
    iconBg: 'team-bg-soft team-border border',
    iconText: 'team-text',
    btn: 'team-bg text-white',
  },
};

export type ConfirmDialogProps = {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  /** Lucide icon, sized 'text-xl' to match the design. */
  icon?: React.ReactNode;
  title: React.ReactNode;
  description?: React.ReactNode;
  /** Body content (e.g. a list of items being deleted, a diff summary). */
  children?: React.ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: Tone;
};

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  icon,
  title,
  description,
  children,
  confirmLabel,
  cancelLabel = 'Cancel',
  tone = 'destructive',
}: ConfirmDialogProps) {
  if (!open) return null;
  const styles = TONE_STYLES[tone];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button
        type="button"
        aria-label={cancelLabel}
        className="absolute inset-0 bg-black/60 backdrop-blur-[2px]"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        className="relative bg-[#0c0c14] border border-gray-800 rounded-xl p-5 max-w-sm w-full shadow-2xl"
      >
        {icon && (
          <div
            className={cn(
              'w-12 h-12 rounded-full flex items-center justify-center mx-auto mb-3',
              styles.iconBg
            )}
          >
            <span className={cn('text-xl', styles.iconText)}>{icon}</span>
          </div>
        )}
        <h3
          id="confirm-title"
          className="text-base font-bold text-white text-center mb-1"
        >
          {title}
        </h3>
        {description && (
          <p className="text-xs text-gray-400 text-center mb-4">{description}</p>
        )}
        {children}

        <div className="flex gap-2 mt-4">
          <button
            type="button"
            className="flex-1 text-xs text-gray-400 hover:text-white border border-gray-700 rounded-lg py-2"
            onClick={onClose}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            className={cn('flex-1 text-xs font-semibold py-2 rounded-lg', styles.btn)}
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
