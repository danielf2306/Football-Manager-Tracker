import * as React from 'react';
import { usePreferences } from '../hooks/PreferencesProvider';

/* ──────────────────────────────────────────────────────────────────────────
   StatDrill — a shared "tap a stat to see every data point of that kind"
   modal, ported from V9's statDrillDown / statDetailModal pattern.

   A provider holds the active spec; any descendant calls `useStatDrill().open`
   with a title + a list of rows. The modal lists the rows (sorted, with a
   mini-bar and the best one highlighted) over a dim backdrop. Two helpers build
   the rows from per-match or per-season data so callers stay tiny.

   Scoped under `.fmstats` so it reuses the Statistics design tokens.
   ────────────────────────────────────────────────────────────────────── */

export type DrillRow = {
  key: string;
  /** Primary line — opponent name / season name. */
  label: React.ReactNode;
  /** Secondary line — competition · date, league, etc. */
  sub?: React.ReactNode;
  /** Mini-bar fill, 0..1. */
  bar: number;
  /** Formatted value shown on the right. */
  display: React.ReactNode;
  /** Optional colour for the value + bar. */
  tone?: string;
  /** Highlights the standout row (best season / best match). */
  best?: boolean;
  /** Makes the row tappable (e.g. jump to that match). */
  onClick?: () => void;
  /** Chronological sort key — when every row has one, the Broadcast modal
   *  draws a "match by match" bar chart above the list in this order. */
  seq?: string | number;
  /** Short label under the bar (opponent code). */
  tag?: string;
};

export type DrillSpec = {
  title: React.ReactNode;
  /** Small eyebrow, e.g. "per match" / "per season". */
  note?: React.ReactNode;
  rows: DrillRow[];
  empty?: React.ReactNode;
};

type Ctx = { open: (spec: DrillSpec) => void; openMatch?: (matchId: number) => void };
const DrillContext = React.createContext<Ctx | null>(null);

export function useStatDrill(): Ctx {
  return React.useContext(DrillContext) ?? { open: () => {} };
}

export function StatDrillProvider({ children, onOpenMatch }: { children: React.ReactNode; onOpenMatch?: (matchId: number) => void }) {
  const [spec, setSpec] = React.useState<DrillSpec | null>(null);
  const open = React.useCallback((s: DrillSpec) => setSpec(s), []);
  const close = React.useCallback(() => setSpec(null), []);

  React.useEffect(() => {
    if (!spec) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [spec, close]);

  // Opening a match closes the breakdown first so the match sheet is on top.
  const openMatch = React.useMemo(
    () => (onOpenMatch ? (id: number) => { setSpec(null); onOpenMatch(id); } : undefined),
    [onOpenMatch],
  );
  const value = React.useMemo<Ctx>(() => ({ open, openMatch }), [open, openMatch]);

  return (
    <DrillContext.Provider value={value}>
      {children}
      {spec && <DrillModal spec={spec} onClose={close} />}
    </DrillContext.Provider>
  );
}

function DrillModal({ spec, onClose }: { spec: DrillSpec; onClose: () => void }) {
  const { legacy } = usePreferences();
  return (
    <div
      className="fmstats stdrill-backdrop"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={typeof spec.title === 'string' ? spec.title : 'Stat breakdown'}
    >
      <div className="stdrill" onClick={(e) => e.stopPropagation()}>
        <div className="stdrill-head">
          <div className="min-w-0">
            <div className="stdrill-title exp">{spec.title}</div>
            {spec.note != null && <div className="stdrill-note">{spec.note}</div>}
          </div>
          <button type="button" className="stdrill-x fmx-press" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        {!legacy && <DrillChart rows={spec.rows} />}
        <div className="stdrill-body">
          {spec.rows.length === 0 ? (
            <div className="stdrill-empty">{spec.empty ?? 'No data recorded.'}</div>
          ) : (
            spec.rows.map((r) => {
              const Tag: any = r.onClick ? 'button' : 'div';
              return (
                <Tag
                  key={r.key}
                  type={r.onClick ? 'button' : undefined}
                  className={'stdrill-row' + (r.best ? ' best' : '') + (r.onClick ? ' tap fmx-press' : '')}
                  onClick={r.onClick}
                >
                  <div className="stdrill-row-main">
                    <div className="stdrill-row-label">{r.label}</div>
                    {r.sub != null && <div className="stdrill-row-sub">{r.sub}</div>}
                    <div className="stdrill-row-bar">
                      <i style={{ width: `${Math.max(2, Math.min(100, r.bar * 100))}%`, background: r.tone ?? 'var(--accent-strong, var(--accent))' }} />
                    </div>
                  </div>
                  <div className="stdrill-row-val fmx-num" style={r.tone ? { color: r.tone } : undefined}>
                    {r.display}
                  </div>
                </Tag>
              );
            })
          )}
        </div>
        <div className="stdrill-foot">
          {spec.rows.length} {spec.rows.length === 1 ? 'entry' : 'entries'}
        </div>
      </div>
    </div>
  );
}

/* ── Broadcast chart: one bar per row in chronological order ──
   Only when every row carries a seq (per-match drills). Bar height is the
   row's bar fill; tapping a bar opens the row (the match) when it can. */
function DrillChart({ rows }: { rows: DrillRow[] }) {
  if (rows.length < 2 || rows.some((r) => r.seq == null)) return null;
  const ordered = [...rows].sort((a, b) => String(a.seq).localeCompare(String(b.seq), undefined, { numeric: true }));
  const tappable = ordered.some((r) => r.onClick);
  return (
    <div className="stdrill-chart">
      <div className="stdrill-chart-h">
        <span>Match by match</span>
        {tappable && <span>Tap a bar to open</span>}
      </div>
      <div className="stdrill-bars">
        {ordered.map((r) => {
          const Tag: any = r.onClick ? 'button' : 'div';
          return (
            <Tag key={r.key} type={r.onClick ? 'button' : undefined} onClick={r.onClick} className="stdrill-bar" title={typeof r.label === 'string' ? r.label : undefined}>
              <span className="col"><i style={{ height: `${Math.max(3, Math.min(100, r.bar * 100))}%`, background: r.tone ?? 'var(--accent-strong, var(--accent))' }} /></span>
              {r.tag && <span className="tg">{r.tag}</span>}
            </Tag>
          );
        })}
      </div>
    </div>
  );
}

/* ── row builder ──
   Maps a list of items (matches or seasons) into sorted DrillRows, dropping any
   whose value is null/NaN, scaling each bar against the largest |value| and
   flagging the best one (max if higherIsBetter else min). */
export function buildDrillRows<T>(
  items: readonly T[],
  opts: {
    get: (t: T) => number | null | undefined;
    label: (t: T) => React.ReactNode;
    key: (t: T, i: number) => string;
    sub?: (t: T) => React.ReactNode;
    display?: (v: number, t: T) => React.ReactNode;
    tone?: string | ((v: number, t: T) => string | undefined);
    higherIsBetter?: boolean;
    onClick?: (t: T) => void;
    seq?: (t: T) => string | number | null | undefined;
    tag?: (t: T) => string;
  },
): DrillRow[] {
  const picked = items
    .map((t, i) => ({ t, i, v: opts.get(t) }))
    .filter((x): x is { t: T; i: number; v: number } => x.v != null && Number.isFinite(x.v as number));
  if (picked.length === 0) return [];

  const maxAbs = Math.max(...picked.map((p) => Math.abs(p.v)), 0.0001);
  const hib = opts.higherIsBetter ?? true;
  const bestV = hib ? Math.max(...picked.map((p) => p.v)) : Math.min(...picked.map((p) => p.v));
  picked.sort((a, b) => (hib ? b.v - a.v : a.v - b.v));

  let bestMarked = false;
  return picked.map((p) => {
    const tone = typeof opts.tone === 'function' ? opts.tone(p.v, p.t) : opts.tone;
    const best = !bestMarked && p.v === bestV;
    if (best) bestMarked = true;
    return {
      key: opts.key(p.t, p.i),
      label: opts.label(p.t),
      sub: opts.sub?.(p.t),
      bar: Math.abs(p.v) / maxAbs,
      display: opts.display ? opts.display(p.v, p.t) : String(p.v),
      tone,
      best,
      onClick: opts.onClick ? () => opts.onClick!(p.t) : undefined,
      seq: opts.seq?.(p.t) ?? undefined,
      tag: opts.tag?.(p.t),
    };
  });
}
