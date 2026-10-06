import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { cn } from '@/src/lib/utils';

/* ──────────────────────────────────────────────────────────────────────────
   Sheet — the responsive overlay that becomes:
   - a bottom sheet on mobile (slides up from the bottom, scrim above content)
   - a right-side panel on desktop (sticks to the right edge)

   Built on Radix Dialog, so we get focus trap, ESC-to-close, scroll lock,
   and ARIA wiring for free.

   Used throughout the redesign for drill-downs (#10-13), the Stadium dossier
   (#20-22), Notifications (#28), Export/Share (#52-55), Tooltips deep-dives,
   and any place where the user opens contextual detail without losing the
   parent screen.
   ────────────────────────────────────────────────────────────────────── */

export type SheetProps = {
  open: boolean;
  onClose: () => void;
  /** Header content — usually a title + close button. */
  header?: React.ReactNode;
  /** Footer pinned to the bottom (e.g. action buttons). */
  footer?: React.ReactNode;
  /** Desktop side-panel width in pixels. Mobile ignores this. Default: 420. */
  desktopWidth?: number;
  /** Accessible label/title — required by ARIA when no visible title exists. */
  ariaLabel?: string;
  children?: React.ReactNode;
};

export function Sheet({
  open,
  onClose,
  header,
  footer,
  desktopWidth = 420,
  ariaLabel,
  children,
}: SheetProps) {
  // Mobile bottom-sheet height — tap the drag handle to toggle between the
  // default ~90vh and a near-fullscreen mode. Resets every time the sheet
  // re-opens so each new sheet starts at the comfortable default.
  const [expanded, setExpanded] = React.useState(false);
  React.useEffect(() => {
    if (!open) setExpanded(false);
  }, [open]);

  return (
    <DialogPrimitive.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/60 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          aria-label={ariaLabel}
          className={cn(
            'fixed z-50 bg-[var(--surface)] border-[color:var(--line)] shadow-2xl flex flex-col',
            // Mobile: bottom sheet, full width, rounded top.
            'inset-x-0 bottom-0 rounded-t-3xl border-t',
            expanded ? 'max-h-[100dvh] h-[100dvh]' : 'max-h-[90dvh]',
            'transition-[max-height,height] duration-200 ease-out',
            'data-[state=open]:animate-in data-[state=closed]:animate-out',
            'data-[state=closed]:slide-out-to-bottom data-[state=open]:slide-in-from-bottom',
            // Desktop: side panel — anchored right, full height, left border.
            'md:inset-y-0 md:right-0 md:left-auto md:bottom-auto',
            'md:max-h-none md:h-full md:rounded-none md:border-t-0 md:border-l',
            'md:data-[state=closed]:slide-out-to-right md:data-[state=open]:slide-in-from-right'
          )}
          style={{ ['--sheet-w' as never]: `${desktopWidth}px`, color: 'var(--ink)', fontFamily: 'var(--font-sans)' }}
        >
          <style>{`
            @media (min-width: 768px) {
              .sheet-panel { width: var(--sheet-w, 420px); }
            }
          `}</style>
          <div className="sheet-panel flex flex-col flex-1 min-h-0">
            {/* Mobile drag handle — tap to toggle fullscreen. Browser's
                default focus ring (an orange / yellow box on Android
                Chrome) ran the width of the row and bled into the sheet
                content, which users read as "something's broken". Kill
                the native ring here; the inner handle pill still shifts
                colour on focus-visible so keyboard users get a cue. */}
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              aria-label={expanded ? 'Collapse sheet' : 'Expand sheet to fullscreen'}
              className="md:hidden flex justify-center pt-2 pb-1 group focus:outline-none focus-visible:outline-none"
              style={{ WebkitTapHighlightColor: 'transparent' }}
            >
              <div className="w-10 h-1 rounded-full transition-colors group-focus-visible:bg-[var(--accent,var(--team,#2563eb))]" style={{ background: 'var(--surface-3)' }} />
            </button>

            {header && (
              <div className="px-4 py-3 flex items-center justify-between gap-2" style={{ borderBottom: '1px solid var(--line-soft)' }}>
                {header}
              </div>
            )}

            <div className="flex-1 overflow-y-auto">{children}</div>

            {footer && (
              <div className="px-4 py-3" style={{ borderTop: '1px solid var(--line-soft)', background: 'var(--surface-2)' }}>{footer}</div>
            )}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/**
 * Convenience header-title component — pairs with `<SheetCloseButton />`
 * to build the standard header bar without each caller re-writing markup.
 */
export function SheetTitle({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <DialogPrimitive.Title className={cn('text-base font-bold text-[color:var(--ink)]', className)}>
      {children}
    </DialogPrimitive.Title>
  );
}

export function SheetDescription({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <DialogPrimitive.Description className={cn('text-[11px] text-[color:var(--ink-3)]', className)}>
      {children}
    </DialogPrimitive.Description>
  );
}

/**
 * Use this inside the Sheet `header` slot — clicking it closes the sheet,
 * and Radix wires the keyboard / ARIA semantics.
 */
export function SheetCloseButton({ children }: { children: React.ReactNode }) {
  return (
    <DialogPrimitive.Close className="text-[color:var(--ink-3)] hover:text-[color:var(--ink)] shrink-0">
      {children}
    </DialogPrimitive.Close>
  );
}
