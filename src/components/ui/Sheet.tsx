import * as React from 'react';
import { cn } from '@/src/lib/utils';

/* ──────────────────────────────────────────────────────────────────────────
   Sheet — the responsive overlay that becomes:
   - a bottom sheet on mobile (slides up from the bottom, scrim above content)
   - a right-side panel on desktop (sticks to the right edge)

   Used throughout the redesign for drill-downs (#10-13), the Stadium dossier
   (#20-22), Notifications (#28), Export/Share (#52-55), Tooltips deep-dives,
   and any place where the user opens contextual detail without losing the
   parent screen.

   This is a presentational shell — accessibility (focus trap, ESC handler,
   route integration) should be layered on by the caller or via a Radix
   primitive when we wire real routes.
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
  children?: React.ReactNode;
};

export function Sheet({
  open,
  onClose,
  header,
  footer,
  desktopWidth = 420,
  children,
}: SheetProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex md:items-stretch md:justify-end items-end">
      {/* Scrim */}
      <button
        type="button"
        aria-label="Close"
        className="absolute inset-0 bg-black/60 backdrop-blur-[2px]"
        onClick={onClose}
      />

      {/* Panel */}
      <div
        className={cn(
          'relative bg-[#0c0c14] border-gray-800 shadow-2xl flex flex-col',
          // Mobile: bottom sheet, full width, rounded top, capped at 90vh.
          'w-full max-h-[90vh] rounded-t-3xl border-t',
          // Desktop: side panel — fixed width, full height, left border.
          'md:max-h-none md:h-full md:rounded-none md:border-t-0 md:border-l'
        )}
        style={{ ['--sheet-w' as never]: `${desktopWidth}px` }}
      >
        {/* Width override only applies at md+. Tailwind's arbitrary value can't
            consume a CSS var directly, so we set width via inline style there. */}
        <style>{`
          @media (min-width: 768px) {
            .sheet-panel { width: var(--sheet-w, 420px); }
          }
        `}</style>
        <div className="sheet-panel flex flex-col flex-1 min-h-0">
          {/* Mobile drag handle */}
          <div className="md:hidden flex justify-center pt-2 pb-1">
            <div className="w-10 h-1 rounded-full bg-gray-700" />
          </div>

          {header && (
            <div className="px-4 py-3 border-b border-gray-800 flex items-center justify-between gap-2">
              {header}
            </div>
          )}

          <div className="flex-1 overflow-y-auto">{children}</div>

          {footer && (
            <div className="px-4 py-3 border-t border-gray-800 bg-[#0a0a15]">{footer}</div>
          )}
        </div>
      </div>
    </div>
  );
}
