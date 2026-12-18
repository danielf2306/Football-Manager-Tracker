import * as React from 'react';

/* ──────────────────────────────────────────────────────────────────────────
   ToastProvider — tiny global toast queue used across V10 to confirm
   actions (match edited, season created, club switched, etc).

   Usage:
     const { showToast } = useToast();
     showToast({ tone: 'success', message: 'Saved' });

   The provider keeps a queue of active toasts, each with a unique id,
   tone, message, optional action button, and an auto-dismiss timer.
   ToastViewport renders the stack at the bottom-right on desktop and
   bottom-centre on mobile.
   ────────────────────────────────────────────────────────────────────── */

export type ToastTone = 'success' | 'error' | 'warning' | 'info';

export type ToastInput = {
  tone?: ToastTone;
  message: string;
  /** Optional lines listed under the message (e.g. the rows a file was
   *  turned down for), and a closing line under them. */
  items?: string[];
  footer?: string;
  /** Auto-dismiss after this many ms. Default 4000. Pass 0 to disable. */
  durationMs?: number;
  /** Optional inline action button (e.g. "Undo"). */
  action?: { label: string; onClick: () => void };
};

type Toast = ToastInput & { id: number; tone: ToastTone };

type Ctx = {
  toasts: Toast[];
  showToast: (input: ToastInput) => number;
  dismiss: (id: number) => void;
};

const ToastContext = React.createContext<Ctx | undefined>(undefined);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = React.useState<Toast[]>([]);
  const nextId = React.useRef(1);
  const timers = React.useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map());

  const dismiss = React.useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
    const handle = timers.current.get(id);
    if (handle) {
      clearTimeout(handle);
      timers.current.delete(id);
    }
  }, []);

  const showToast = React.useCallback(
    (input: ToastInput) => {
      const id = nextId.current++;
      const toast: Toast = {
        id,
        tone: input.tone ?? 'info',
        message: input.message,
        items: input.items,
        footer: input.footer,
        durationMs: input.durationMs ?? 4000,
        action: input.action,
      };
      setToasts((prev) => [...prev, toast]);
      if (toast.durationMs && toast.durationMs > 0) {
        const handle = setTimeout(() => dismiss(id), toast.durationMs);
        timers.current.set(id, handle);
      }
      return id;
    },
    [dismiss],
  );

  // Clear pending timers on unmount so we don't leak across hot-reloads.
  React.useEffect(() => {
    const ts = timers.current;
    return () => {
      for (const handle of ts.values()) clearTimeout(handle);
      ts.clear();
    };
  }, []);

  const value = React.useMemo<Ctx>(
    () => ({ toasts, showToast, dismiss }),
    [toasts, showToast, dismiss],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <ToastViewport toasts={toasts} onDismiss={dismiss} />
    </ToastContext.Provider>
  );
}

export function useToast(): { showToast: (input: ToastInput) => number; dismiss: (id: number) => void } {
  const ctx = React.useContext(ToastContext);
  if (!ctx) {
    // Safe no-op when called from a tree that doesn't have the provider —
    // saves callers from having to defensive-check on every action.
    return { showToast: () => 0, dismiss: () => {} };
  }
  return { showToast: ctx.showToast, dismiss: ctx.dismiss };
}

/* ─── Viewport ────────────────────────────────────────────────────────── */

function ToastViewport({
  toasts,
  onDismiss,
}: {
  toasts: Toast[];
  onDismiss: (id: number) => void;
}) {
  if (toasts.length === 0) return null;
  return (
    <div
      aria-live="polite"
      className="fixed z-[60] left-1/2 -translate-x-1/2 bottom-24 md:left-auto md:translate-x-0 md:right-6 md:bottom-6 flex flex-col gap-2 w-[calc(100%-2rem)] max-w-sm pointer-events-none"
    >
      {toasts.map((t) => (
        <ToastItem key={t.id} toast={t} onDismiss={() => onDismiss(t.id)} />
      ))}
    </div>
  );
}

const TONE_STYLES: Record<ToastTone, { icon: string; bar: string; iconBg: string }> = {
  success: {
    icon: '✓',
    bar: 'border-emerald-500/40',
    iconBg: 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/40',
  },
  error: {
    icon: '✕',
    bar: 'border-rose-500/40',
    iconBg: 'bg-rose-500/15 text-rose-300 border border-rose-500/40',
  },
  warning: {
    icon: '!',
    bar: 'border-amber-500/40',
    iconBg: 'bg-amber-500/15 text-amber-300 border border-amber-500/40',
  },
  info: {
    icon: 'ℹ',
    bar: 'team-border',
    iconBg: 'team-bg-soft team-text team-border border',
  },
};

function ToastItem({
  toast,
  onDismiss,
}: {
  toast: Toast;
  onDismiss: () => void;
  key?: React.Key;
}) {
  const tone = TONE_STYLES[toast.tone];
  // A toast with a list starts folded on a phone, where it would sit over
  // the cards under it; on a wider screen it opens in the corner.
  const [open, setOpen] = React.useState(
    () => typeof window !== 'undefined' && !!window.matchMedia?.('(min-width: 768px)').matches,
  );
  return (
    <div
      role="status"
      className={
        'pointer-events-auto flex items-start gap-2.5 px-3 py-2.5 rounded-lg border shadow-lg shadow-black/40 ' +
        'bg-[#0c0c14]/95 backdrop-blur ' +
        tone.bar
      }
    >
      <span
        aria-hidden="true"
        className={
          'w-7 h-7 rounded-md flex items-center justify-center text-sm font-bold shrink-0 ' +
          tone.iconBg
        }
      >
        {tone.icon}
      </span>
      {toast.items?.length ? (
        <div className="text-sm text-[color:var(--ink)] flex-1 min-w-0">
          <p className="font-semibold">{toast.message}</p>
          {open && (
            <>
              <ul className="mt-1.5 max-h-[40vh] overflow-y-auto list-disc pl-4 space-y-0.5 text-[13px] text-[color:var(--ink-2)] break-words">
                {toast.items.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
              {toast.footer && <p className="mt-1.5 text-[13px]">{toast.footer}</p>}
            </>
          )}
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            className="mt-1.5 text-[11px] uppercase tracking-widest font-semibold team-text hover:underline"
          >
            {open ? 'Hide details' : `Show details (${toast.items.length})`}
          </button>
        </div>
      ) : (
        <p className="text-sm text-[color:var(--ink)] flex-1 min-w-0">{toast.message}</p>
      )}
      {toast.action && (
        <button
          type="button"
          onClick={() => {
            toast.action!.onClick();
            onDismiss();
          }}
          className="text-[11px] uppercase tracking-widest font-semibold team-text hover:underline shrink-0"
        >
          {toast.action.label}
        </button>
      )}
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss"
        className="text-[color:var(--ink-3)] hover:text-[color:var(--ink)] text-xs shrink-0 -my-0.5 -mr-0.5 w-6 h-6 flex items-center justify-center"
      >
        ✕
      </button>
    </div>
  );
}
