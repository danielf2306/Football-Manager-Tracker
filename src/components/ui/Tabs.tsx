import * as React from 'react';
import { cn } from '@/src/lib/utils';

/* ──────────────────────────────────────────────────────────────────────────
   Tabs — the horizontal pill tabs from Hall of Fame, Records, etc.

   Active tab uses the team color (soft-fill + border + text). Tabs row
   scrolls horizontally on small screens so all categories stay reachable
   without wrapping.

   Keeps state externally — the parent owns `value` + `onChange`. Use this
   alongside conditional content panels rather than a router so we can
   nest tabs inside modals/panels without route side effects.
   ────────────────────────────────────────────────────────────────────── */

export type TabItem<T extends string = string> = {
  value: T;
  label: React.ReactNode;
};

export type TabsProps<T extends string = string> = {
  items: TabItem<T>[];
  value: T;
  onChange: (next: T) => void;
  className?: string;
};

export function Tabs<T extends string = string>({
  items,
  value,
  onChange,
  className,
}: TabsProps<T>) {
  return (
    <div
      role="tablist"
      className={cn(
        'flex items-center gap-1 overflow-x-auto',
        className
      )}
    >
      {items.map((item) => {
        const active = item.value === value;
        return (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.value)}
            className={cn(
              'px-[14px] py-2 rounded-lg text-[11px] font-semibold whitespace-nowrap',
              'border transition-colors',
              active
                ? 'team-bg-soft team-border team-text'
                : 'border-transparent text-[color:var(--ink-3)] hover:text-[color:var(--ink)]'
            )}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
