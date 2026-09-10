import * as React from 'react';
import { Bell } from 'lucide-react';
import { usePushCenter } from '../hooks/PushCenter';
import { PushHistorySheet } from './PushHistorySheet';

/* Compact bell button, styled to match the NavShell's Settings cog (see
   NavShell.tsx). When there are unread pushes it grows a small pill and
   a subtle pulse. Tapping it opens the history sheet and clears the
   unread count. */

export function PushBell() {
  const { unread, markAllSeen } = usePushCenter();
  const [open, setOpen] = React.useState(false);

  const openSheet = React.useCallback(() => {
    setOpen(true);
    // The unread pill clears the moment the sheet opens — feels the same
    // as tapping a system notification in the tray.
    void markAllSeen();
  }, [markAllSeen]);

  return (
    <>
      <button
        type="button"
        onClick={openSheet}
        aria-label={unread > 0 ? `Notifications (${unread} unread)` : 'Notifications'}
        className="relative grid place-items-center transition-colors"
        style={{
          width: 34,
          height: 34,
          borderRadius: 10,
          background: unread > 0
            ? 'color-mix(in srgb, var(--team, #2563eb) 15%, var(--surface-2, var(--surface)))'
            : 'var(--surface-2, var(--surface))',
          border: `1px solid ${unread > 0
            ? 'color-mix(in srgb, var(--team, #2563eb) 45%, var(--line))'
            : 'var(--line)'}`,
          color: unread > 0 ? 'var(--team, #2563eb)' : 'var(--ink-2)',
        }}
      >
        <Bell size={16} />
        {unread > 0 && (
          <span
            className="absolute -top-1 -right-1 grid place-items-center text-[10px] font-bold"
            style={{
              minWidth: 16,
              height: 16,
              padding: '0 4px',
              borderRadius: 999,
              background: 'var(--team, #2563eb)',
              color: '#fff',
              boxShadow: '0 0 0 2px var(--surface, #0a0a15)',
            }}
          >
            {unread > 99 ? '99+' : unread}
          </span>
        )}
        {unread > 0 && (
          <span
            aria-hidden
            className="absolute inset-0 rounded-[10px] pointer-events-none"
            style={{
              boxShadow: '0 0 0 0 color-mix(in srgb, var(--team, #2563eb) 50%, transparent)',
              animation: 'fmPushBellPulse 1.8s ease-out infinite',
            }}
          />
        )}
      </button>
      <PushHistorySheet open={open} onClose={() => setOpen(false)} />
    </>
  );
}
