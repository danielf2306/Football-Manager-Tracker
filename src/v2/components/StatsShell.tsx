import * as React from 'react';
import { persistLocal } from '../lib/persist';
import { Ring, Pill } from './StatsKit';
import '../styles/stats.css';

/* ──────────────────────────────────────────────────────────────────────────
   StatsShell — the navigation + Summary chrome shared by the Statistics tab
   (current season) and the All-Stats / Career screen. Both screens are the two
   sides of the same design: a Summary page (verdict ring + headline + standouts)
   over a grid of tappable category cards, a category view with a sticky chip
   index, and a desktop sidebar. The screen supplies its category data, live
   previews and a Summary header; the shell owns the layout, view state and
   navigation. Rides on the `.fmstats` scoped styles.
   ────────────────────────────────────────────────────────────────────── */

export type ShellCat = { id: string; label: string; emoji: string; count: number };
export type ShellNode = { id: string; node: React.ReactNode };
export type ShellPreview = { el: React.ReactNode; note: React.ReactNode };

function readView(key: string): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

/* Per-screen layout: the user's category order + the set they've hidden.
   Persisted under `${storageKey}:layout`. Both are stored by category id so
   they survive data changes; unknown ids are dropped and new categories fall
   in at their natural position. */
type Layout = { order: string[]; hidden: string[] };

function readLayout(key: string): Layout {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
    if (raw) {
      const p = JSON.parse(raw);
      return { order: Array.isArray(p.order) ? p.order : [], hidden: Array.isArray(p.hidden) ? p.hidden : [] };
    }
  } catch {
    /* ignore */
  }
  return { order: [], hidden: [] };
}

export function StatsShell({
  title,
  storageKey,
  cats,
  categoryNodes,
  previewFor,
  renderSummary,
  reskinned,
  browseLabel,
}: {
  title: string;
  storageKey: string;
  cats: ShellCat[];
  categoryNodes: Record<string, ShellNode[]>;
  previewFor: (id: string) => ShellPreview;
  /** The screen-specific Summary header (verdict + headline + search + standouts).
   *  Receives `open` so its standouts can jump into a category. */
  renderSummary: (open: (id: string) => void) => React.ReactNode;
  /** Categories that render in the multi-column sec-grid. Omit = all of them. */
  reskinned?: Set<string>;
  browseLabel?: string;
}) {
  const total = cats.reduce((s, c) => s + c.count, 0);
  const [view, setViewRaw] = React.useState<string>(() => {
    const saved = readView(storageKey);
    return saved && (saved === 'summary' || cats.some((c) => c.id === saved)) ? saved : 'summary';
  });
  const setView = React.useCallback(
    (v: string) => {
      setViewRaw(v);
      persistLocal(storageKey, v);
      if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'auto' });
    },
    [storageKey],
  );

  // ── Customisable layout (reorder + hide categories) ──
  const layoutKey = storageKey + ':layout';
  const [layout, setLayout] = React.useState<Layout>(() => readLayout(layoutKey));
  const [customizing, setCustomizing] = React.useState(false);

  const persistLayout = React.useCallback(
    (next: Layout) => {
      setLayout(next);
      persistLocal(layoutKey, JSON.stringify(next));
    },
    [layoutKey],
  );

  // Apply the saved order to the live category list: known ids first (in saved
  // order), then any new categories in their natural order.
  const orderedCats = React.useMemo(() => {
    const byId = new Map(cats.map((c) => [c.id, c]));
    const seen = new Set<string>();
    const out: ShellCat[] = [];
    for (const id of layout.order) {
      const c = byId.get(id);
      if (c && !seen.has(id)) { out.push(c); seen.add(id); }
    }
    for (const c of cats) if (!seen.has(c.id)) out.push(c);
    return out;
  }, [cats, layout.order]);

  const hiddenSet = React.useMemo(() => new Set(layout.hidden), [layout.hidden]);
  const visibleCats = React.useMemo(
    () => orderedCats.filter((c) => !hiddenSet.has(c.id)),
    [orderedCats, hiddenSet],
  );

  const moveCat = React.useCallback(
    (id: string, dir: -1 | 1) => {
      const ids = orderedCats.map((c) => c.id);
      const i = ids.indexOf(id);
      if (i < 0) return;
      // Step over hidden neighbours so ▲▼ moves relative to the visible order.
      let j = i + dir;
      while (j >= 0 && j < ids.length && hiddenSet.has(ids[j])) j += dir;
      if (j < 0 || j >= ids.length) return;
      [ids[i], ids[j]] = [ids[j], ids[i]];
      persistLayout({ order: ids, hidden: layout.hidden });
    },
    [orderedCats, hiddenSet, layout.hidden, persistLayout],
  );

  const toggleHidden = React.useCallback(
    (id: string) => {
      const hidden = hiddenSet.has(id) ? layout.hidden.filter((h) => h !== id) : [...layout.hidden, id];
      persistLayout({ order: orderedCats.map((c) => c.id), hidden });
    },
    [hiddenSet, layout.hidden, orderedCats, persistLayout],
  );

  const resetLayout = React.useCallback(() => persistLayout({ order: [], hidden: [] }), [persistLayout]);

  // A persisted category that no longer has data — or one the user has hidden —
  // falls back to the summary.
  const activeCat = view !== 'summary' ? visibleCats.find((c) => c.id === view) : undefined;
  const effective = view === 'summary' || activeCat ? view : 'summary';

  return (
    <div className="fmstats max-w-6xl mx-auto fmx-gutter py-4 md:py-6">
      <div className="md:grid md:grid-cols-[210px_1fr] md:gap-6">
        <Sidebar title={title} cats={visibleCats} view={effective} onView={setView} total={total} />
        <div className="min-w-0">
          {effective === 'summary' ? (
            <div className="fmx-stack">
              {renderSummary(setView)}
              <section>
                <div className="flex items-baseline justify-between mb-2.5 mt-1 gap-3">
                  <div className="st-lab">{browseLabel ?? `Browse all ${total} stats`}</div>
                  <button
                    type="button"
                    className="text-[11px] font-bold uppercase tracking-widest text-[color:var(--ink-3)] hover:text-[color:var(--ink)] shrink-0"
                    onClick={() => setCustomizing((v) => !v)}
                  >
                    {customizing ? 'Done' : 'Customize'}
                  </button>
                </div>
                {customizing ? (
                  <CustomizePanel
                    cats={orderedCats}
                    hiddenSet={hiddenSet}
                    onMove={moveCat}
                    onToggleHidden={toggleHidden}
                    onReset={resetLayout}
                    canReset={layout.order.length > 0 || layout.hidden.length > 0}
                  />
                ) : (
                  <CatGrid cats={visibleCats} previewFor={previewFor} onView={setView} />
                )}
              </section>
            </div>
          ) : (
            <CategoryView
              cat={activeCat as ShellCat}
              cats={visibleCats}
              nodes={categoryNodes[effective] ?? []}
              onView={setView}
              reskinned={reskinned}
            />
          )}
        </div>
      </div>
    </div>
  );
}

/* ── customise layout: reorder + show/hide categories ── */
function CustomizePanel({
  cats,
  hiddenSet,
  onMove,
  onToggleHidden,
  onReset,
  canReset,
}: {
  cats: ShellCat[];
  hiddenSet: Set<string>;
  onMove: (id: string, dir: -1 | 1) => void;
  onToggleHidden: (id: string) => void;
  onReset: () => void;
  canReset: boolean;
}) {
  const visible = cats.filter((c) => !hiddenSet.has(c.id));
  return (
    <div className="fmx-stack" style={{ gap: 14 }}>
      {/* Show on summary — tap a chip to toggle a category's visibility. */}
      <div>
        <div className="flex items-baseline justify-between mb-2">
          <div className="st-lab">Show on summary</div>
          {canReset && (
            <button type="button" className="text-[11px] font-semibold text-[color:var(--ink-3)] hover:text-[color:var(--ink)]" onClick={onReset}>
              Reset
            </button>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {cats.map((c) => {
            const on = !hiddenSet.has(c.id);
            return (
              <button
                key={c.id}
                type="button"
                aria-pressed={on}
                onClick={() => onToggleHidden(c.id)}
                className="flex items-center gap-1.5 rounded-[10px] border px-3 py-2 text-[12px] font-semibold"
                style={
                  on
                    ? { background: 'var(--accent-soft)', borderColor: 'var(--team-border)', color: 'var(--ink)' }
                    : { background: 'var(--field)', borderColor: 'var(--line)', color: 'var(--ink-3)' }
                }
              >
                <span aria-hidden className="text-sm">{c.emoji}</span>
                <span className="truncate max-w-[140px]">{c.label}</span>
                {on && <span aria-hidden className="text-[color:var(--accent)]">✓</span>}
              </button>
            );
          })}
        </div>
      </div>

      {/* Order — reorder the visible categories. */}
      {visible.length > 1 && (
        <div>
          <div className="st-lab mb-2">Order</div>
          <div>
            {visible.map((c, i) => (
              <div
                key={c.id}
                className="flex items-center gap-2.5 rounded-[10px] border px-3 py-2.5 mb-1.5 text-[12.5px]"
                style={{ background: 'var(--surface-2)', borderColor: 'var(--line-soft)' }}
              >
                <span aria-hidden className="flex flex-col gap-[2px] shrink-0 text-[color:var(--ink-4)]">
                  <i className="block w-[13px] h-[2px] rounded-sm bg-current" />
                  <i className="block w-[13px] h-[2px] rounded-sm bg-current" />
                  <i className="block w-[13px] h-[2px] rounded-sm bg-current" />
                </span>
                <span aria-hidden className="text-base shrink-0">{c.emoji}</span>
                <span className="flex-1 min-w-0 truncate font-semibold text-[color:var(--ink)]">{c.label}</span>
                <span className="text-[11px] tabular-nums text-[color:var(--ink-3)] shrink-0">{c.count}</span>
                <div className="flex items-center gap-1 shrink-0">
                  <LayoutBtn label="Move up" disabled={i === 0} onClick={() => onMove(c.id, -1)}>▲</LayoutBtn>
                  <LayoutBtn label="Move down" disabled={i === visible.length - 1} onClick={() => onMove(c.id, 1)}>▼</LayoutBtn>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function LayoutBtn({
  children,
  label,
  disabled,
  onClick,
}: {
  children: React.ReactNode;
  label: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="w-7 h-7 grid place-items-center rounded-md border border-[color:var(--line)] text-[color:var(--ink-2)] hover:text-[color:var(--ink)] hover:border-[color:var(--line)] disabled:opacity-30 text-xs"
    >
      {children}
    </button>
  );
}

/* ── desktop sidebar (hidden on mobile) ── */
function Sidebar({
  title,
  cats,
  view,
  onView,
  total,
}: {
  title: string;
  cats: ShellCat[];
  view: string;
  onView: (v: string) => void;
  total: number;
}) {
  return (
    <aside className="hidden md:block">
      <div className="st-side rounded-2xl">
        <div className="px-1.5 pb-4">
          <div className="font-bold text-sm text-[color:var(--ink)]">{title}</div>
          <div className="text-[11px] text-[color:var(--ink-3)]">{total} stats</div>
        </div>
        <div className="st-sidenav">
          <button className={view === 'summary' ? 'on' : ''} onClick={() => onView('summary')}>
            <span aria-hidden>✦</span>Summary
          </button>
          <div style={{ height: 1, background: 'var(--line-soft)', margin: '8px 4px' }} />
          {cats.map((c) => (
            <button key={c.id} className={c.id === view ? 'on' : ''} onClick={() => onView(c.id)}>
              <span aria-hidden>{c.emoji}</span>
              {c.label}
              <span className="ct">{c.count}</span>
            </button>
          ))}
        </div>
      </div>
    </aside>
  );
}

/* ── category cards (live preview + dynamic count) ── */
function CatGrid({
  cats,
  previewFor,
  onView,
}: {
  cats: ShellCat[];
  previewFor: (id: string) => ShellPreview;
  onView: (v: string) => void;
}) {
  return (
    <div className="catgrid">
      {cats.map((c) => {
        const preview = previewFor(c.id);
        return (
          <button
            type="button"
            className="card catcard fmx-press rounded-2xl border border-[color:var(--line-soft)]"
            key={c.id}
            onClick={() => onView(c.id)}
          >
            <div className="catcard-top">
              <span className="catcard-emoji" aria-hidden>{c.emoji}</span>
              <span className="catcard-n">{c.count}</span>
            </div>
            <div className="catcard-label">{c.label}</div>
            <div className="catcard-prev">{preview.el}</div>
            <div className="catcard-note">{preview.note}</div>
          </button>
        );
      })}
    </div>
  );
}

/* ── category view (sticky chip index + the section nodes) ── */
function CategoryView({
  cat,
  cats,
  nodes,
  onView,
  reskinned,
}: {
  cat: ShellCat;
  cats: ShellCat[];
  nodes: ShellNode[];
  onView: (v: string) => void;
  reskinned?: Set<string>;
}) {
  const useGrid = !reskinned || reskinned.has(cat.id);
  return (
    <div>
      <div className="flex items-center gap-3 mb-3">
        <button type="button" onClick={() => onView('summary')} className="st-back fmx-press" aria-label="Back to summary">
          ‹
        </button>
        <h3 className="exp text-xl font-extrabold flex items-center gap-2">
          <span aria-hidden>{cat.emoji}</span>
          {cat.label}
        </h3>
        <span className="catcard-n ml-auto">{cat.count} stats</span>
      </div>

      <div className="st-index">
        {cats.map((c) => (
          <button
            type="button"
            key={c.id}
            className={'chip' + (c.id === cat.id ? ' on' : '')}
            onClick={() => onView(c.id)}
          >
            <span aria-hidden>{c.emoji}</span> {c.label.split(' ·')[0].split(' &')[0]}
          </button>
        ))}
      </div>

      <div className={useGrid ? 'sec-grid' : 'fmx-stack'}>
        {nodes.map(({ id, node }) => (
          <React.Fragment key={id}>{node}</React.Fragment>
        ))}
      </div>
    </div>
  );
}

/* ════════ shared Summary building blocks ════════ */

/** The win-rate verdict hero. Pills differ per screen, so they're passed in. */
export function VerdictHero({
  winPct,
  record,
  label,
  pills,
  color,
}: {
  winPct: number;
  record: React.ReactNode;
  label: React.ReactNode;
  pills: React.ReactNode;
  color?: string;
}) {
  const ringColor = color ?? (winPct >= 55 ? 'var(--pos)' : winPct >= 35 ? 'var(--accent-strong, var(--accent))' : 'var(--neg)');
  return (
    <section className="sc verdict card fmx-glass rounded-2xl border border-[color:var(--line-soft)]">
      <Ring pct={winPct} big={`${winPct}%`} sub="WIN RATE" color={ringColor} size={84} />
      <div className="verdict-r">
        <div className="st-lab">{label}</div>
        <div className="exp verdict-rec fmx-num">{record}</div>
        <div className="verdict-pills">{pills}</div>
      </div>
    </section>
  );
}

export type HeadlineItem = {
  key: string;
  label: React.ReactNode;
  value: React.ReactNode;
  accent?: boolean;
  onClick?: () => void;
};

/** The headline 4-up tiles. A tile with `onClick` renders as a button so the
 *  career headline can keep its season drill-down. */
export function Hl4({ items, label = 'Headline' }: { items: HeadlineItem[]; label?: React.ReactNode }) {
  return (
    <section>
      <div className="st-lab mb-2">{label}</div>
      <div className="hl4">
        {items.map((m) =>
          m.onClick ? (
            <button type="button" className="card hc fmx-press rounded-xl border border-[color:var(--line-soft)]" key={m.key} onClick={m.onClick}>
              <div className="l">{m.label}</div>
              <div className="v" style={m.accent ? { color: 'var(--accent-strong, var(--accent))' } : undefined}>{m.value}</div>
            </button>
          ) : (
            <div className="card hc rounded-xl border border-[color:var(--line-soft)]" key={m.key}>
              <div className="l">{m.label}</div>
              <div className="v" style={m.accent ? { color: 'var(--accent-strong, var(--accent))' } : undefined}>{m.value}</div>
            </div>
          ),
        )}
      </div>
    </section>
  );
}

export type ShellStandout = { cat: React.ReactNode; to: string; tint: string; big: React.ReactNode; sub: React.ReactNode };

/** The "standouts" strip — one notable number per category, each links in. */
export function Standouts({
  title,
  note,
  items,
  onOpen,
}: {
  title: React.ReactNode;
  note: React.ReactNode;
  items: ShellStandout[];
  onOpen: (id: string) => void;
}) {
  if (items.length === 0) return null;
  return (
    <section>
      <div className="flex items-baseline justify-between mb-2">
        <div className="st-lab">{title}</div>
        <span className="text-[10.5px] font-bold text-[color:var(--accent)]">{note}</span>
      </div>
      <div className="stand-grid">
        {items.map((s, i) => (
          <button
            type="button"
            className="card stand fmx-press rounded-2xl border border-[color:var(--line-soft)]"
            key={i}
            onClick={() => onOpen(s.to)}
          >
            <div className="pin" style={{ color: s.tint }}>{s.cat}</div>
            <div className="big">{s.big}</div>
            <div className="sub">{s.sub}</div>
          </button>
        ))}
      </div>
    </section>
  );
}

/** Re-export Pill so screens can build verdict pills without a second import. */
export { Pill };
