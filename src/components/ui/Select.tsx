import * as React from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/src/lib/utils';

/* ──────────────────────────────────────────────────────────────────────────
   Select — themed dropdown that replaces native <select>.

   Native <select> popups on many browsers/OSes ignore inline option
   styling and color-scheme, forcing the OS light chrome for the list —
   unreadable against the app's dark surfaces (see PR #728). This
   primitive renders a button + <div role="listbox"> popover we control
   top to bottom so the popup matches the trigger in every browser.

   The popup is portalled to document.body so it renders above sheets
   and modals no matter what `overflow: hidden` clipping sits on any
   ancestor. Position is measured from the trigger's bounding rect on
   open and re-measured on scroll / resize.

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

type Pos = { top: number; left: number; width: number; align: 'left' | 'right'; right: number };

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
  const [pos, setPos] = React.useState<Pos | null>(null);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const popupRef = React.useRef<HTMLDivElement>(null);
  const current = options.find((o) => o.value === value);

  // Measure the trigger and place the popup at its bottom edge.
  const measure = React.useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({
      top: r.bottom + 4,
      left: r.left,
      right: window.innerWidth - r.right,
      width: r.width,
      align,
    });
  }, [align]);

  React.useLayoutEffect(() => {
    if (!open) return;
    measure();
  }, [open, measure]);

  React.useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node;
      if (triggerRef.current?.contains(t)) return;
      if (popupRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onReposition = () => measure();
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    // Close on scroll of any ancestor (including sheet body) — otherwise the
    // portalled popup would stay pinned to a moved trigger. Simpler than
    // re-measuring on every scroll frame.
    window.addEventListener('scroll', onReposition, true);
    window.addEventListener('resize', onReposition);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onReposition, true);
      window.removeEventListener('resize', onReposition);
    };
  }, [open, measure]);

  return (
    <div className={cn('relative', wrapperClassName)}>
      <button
        ref={triggerRef}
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
      {open && pos && typeof document !== 'undefined' && createPortal(
        <div
          ref={popupRef}
          role="listbox"
          className={cn(
            'rounded-lg shadow-xl max-h-64 overflow-y-auto py-1',
            popupClassName
          )}
          style={{
            position: 'fixed',
            top: pos.top,
            left: pos.align === 'right' ? undefined : pos.left,
            right: pos.align === 'right' ? pos.right : undefined,
            minWidth: pos.width,
            zIndex: 9999,
            background: 'var(--surface)',
            border: '1px solid var(--line)',
            // Radix Dialog sets pointer-events:none on <body> while modal is
            // open so underlying content can't be clicked. Our popup is
            // portalled directly under body, so it inherits that block. Force
            // it back on here so option clicks land.
            pointerEvents: 'auto',
          }}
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
        </div>,
        document.body,
      )}
    </div>
  );
}
