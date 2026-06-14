import * as React from 'react';
import { cn } from '@/src/lib/utils';

/* ──────────────────────────────────────────────────────────────────────────
   SettingRow — a single row inside an iOS-style settings group.

   Wraps an icon, a label (with optional description), an arbitrary trailing
   slot (Toggle, current value, chevron), and an optional onClick to make
   the whole row tappable. Used in:
   - #51 Settings page (5 groups)
   - #29 Season Settings
   - Data / Backup / Notifications panels

   Groups should wrap children in their own `<div class="rounded-xl border …">`
   so the bottom border between rows reads correctly.
   ────────────────────────────────────────────────────────────────────── */

export type SettingRowProps = {
  /** Lucide icon element, already styled (e.g. `<Palette className="…" />`). */
  icon?: React.ReactNode;
  /** Main row label (e.g. "Theme"). */
  label: React.ReactNode;
  /** Optional secondary line under the label. */
  description?: React.ReactNode;
  /**
   * Trailing slot — typically a Toggle, a Chip showing the current value,
   * or a chevron. Rendered after the label, before the row's onClick chevron.
   */
  trailing?: React.ReactNode;
  /** If provided, renders a right-pointing chevron and wires up the row. */
  onClick?: () => void;
  /** Mark as the destructive action in a group (rose text). */
  destructive?: boolean;
  className?: string;
};

export function SettingRow({
  icon,
  label,
  description,
  trailing,
  onClick,
  destructive = false,
  className,
}: SettingRowProps) {
  const Comp = onClick ? 'button' : 'div';
  return (
    <Comp
      {...(onClick ? { type: 'button' as const, onClick } : {})}
      className={cn(
        'flex items-center gap-3 px-[14px] py-3 w-full text-left',
        'border-b border-[color:var(--line-soft)] last:border-b-0',
        onClick && 'hover:bg-white/[0.02]',
        className
      )}
    >
      {icon && (
        <span className={cn('shrink-0', destructive ? 'text-[color:var(--neg)]' : 'text-[color:var(--ink-3)]')}>
          {icon}
        </span>
      )}
      <span className="flex-1 min-w-0">
        <p className={cn('text-sm', destructive ? 'text-[color:var(--neg)]' : 'text-[color:var(--ink)]')}>{label}</p>
        {description && (
          <p className="text-[10px] text-[color:var(--ink-3)] mt-0.5 truncate">{description}</p>
        )}
      </span>
      {trailing && <span className="shrink-0 flex items-center gap-2">{trailing}</span>}
    </Comp>
  );
}
