import * as React from 'react';
import { cn } from '@/src/lib/utils';

/* ──────────────────────────────────────────────────────────────────────────
   Select — themed dropdown that replaces native <select>.

   Native <select> popups on many browsers/OSes ignore inline option
   styling and color-scheme, forcing the OS light chrome for the list —
   unreadable against the app's dark surfaces (see PR #728). This
   primitive renders a button + <div role="listbox"> popover we control
   top to bottom so the popup matches the trigger in every browser.

   API mirrors a controlled native <select>: pass `value`, `onChange`,
   and an `options` array. `className` styles the trigger button so
   callers can plug it into existing form fields.
   ────────────────────────────────────────────────────────────────────── */

export type SelectOption = {
  value: string;
  label: string;
  disabled?: boolean;
};

export type SelectProps = {
  value: string;
  onChange: (v: string) => void;
  options: SelectOption[];
  /** Placeholder shown when value doesn't match any option (empty string, etc). */
  placeholder?: string;
  /** ClassName applied to the trigger button so it fits the surrounding form field. */
  className?: string;
  /** Inline style forwarded to the trigger button. */
  style?: React.CSSProperties;
  disabled?: boolean;
  'aria-label'?: string;
  /** Which side of the trigger the popup aligns to. Default 'left'. */
  align?: 'left' | 'right';
  /** Max popup width — default is unbounded (fits content). */
  popupClassName?: string;
  /** Optional element rendered inside the trigger before the value (e.g. a tiny label chip). */
  prefix?: React.ReactNode;
  /** ClassName applied to the outer wrapper div (defaults to `relative`, which flows as block). */
  wrapperClassName?: string;
};

export function Select({
  value,
  onChange,
  options,
  placeholder,
  className,
  style,
  disabled,
  align = 'left',
  popupClassName,
  prefix,
  wrapperClassName,
  ...aria
}: SelectProps) {
  const [open, setOpen] = React.useState(false);
  const rootRef = React.useRef<HTMLDivElement>(null);
  const current = options.find((o) => o.value === value);

  React.useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className={cn('relative', wrapperClassName)}>
      <button
        type="button"
        onClick={() => !disabled && setOpen((o) => !o)}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        style={style}
        {...aria}
        className={cn(
          'inline-flex items-center justify-between gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed',
          className
        )}
      >
        {prefix}
        <span className="truncate min-w-0">
          {current ? current.label : (placeholder ?? '')}
        </span>
        <span className="text-[10px] leading-none opacity-70">▾</span>
      </button>
      {open && (
        <div
          role="listbox"
          className={cn(
            'absolute z-50 mt-1 min-w-full rounded-lg shadow-xl max-h-64 overflow-y-auto py-1',
            align === 'right' ? 'right-0' : 'left-0',
            popupClassName
          )}
          style={{ background: 'var(--surface)', border: '1px solid var(--line)' }}
        >
          {options.map((o) => {
            const isActive = o.value === value;
            return (
              <button
                key={o.value}
                type="button"
                role="option"
                aria-selected={isActive}
                disabled={o.disabled}
                onClick={() => {
                  onChange(o.value);
                  setOpen(false);
                }}
                className="w-full text-left px-3 py-1.5 text-xs whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed"
                style={{
                  color: 'var(--ink)',
                  background: isActive ? 'var(--surface-2)' : undefined,
                }}
                onMouseEnter={(e) => { if (!isActive) e.currentTarget.style.background = 'var(--surface-2)'; }}
                onMouseLeave={(e) => { if (!isActive) e.currentTarget.style.background = ''; }}
              >
                {o.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
