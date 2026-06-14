import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { cn } from '@/src/lib/utils';

/* ──────────────────────────────────────────────────────────────────────────
   ConfirmDialog — centered confirmation modal from the Confirmations design.

   Built on Radix Dialog, so ESC / focus trap / scroll lock / ARIA come for
   free. Three tones map to the icon background + primary button color:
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
  const styles = TONE_STYLES[tone];

  return (
    <DialogPrimitive.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content className="fixed z-50 left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 bg-[var(--surface)] border border-[color:var(--line)] rounded-xl p-5 max-w-sm w-[calc(100%-2rem)] shadow-2xl data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[state=closed]:zoom-out-95">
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
          <DialogPrimitive.Title className="text-base font-bold text-[color:var(--ink)] text-center mb-1">
            {title}
          </DialogPrimitive.Title>
          {description && (
            <DialogPrimitive.Description className="text-xs text-[color:var(--ink-2)] text-center mb-4">
              {description}
            </DialogPrimitive.Description>
          )}
          {children}

          <div className="flex gap-2 mt-4">
            <DialogPrimitive.Close asChild>
              <button
                type="button"
                className="flex-1 text-xs text-[color:var(--ink-2)] hover:text-[color:var(--ink)] border border-[color:var(--line)] rounded-lg py-2"
              >
                {cancelLabel}
              </button>
            </DialogPrimitive.Close>
            <button
              type="button"
              className={cn('flex-1 text-xs font-semibold py-2 rounded-lg', styles.btn)}
              onClick={onConfirm}
            >
              {confirmLabel}
            </button>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
