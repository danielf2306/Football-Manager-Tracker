import * as React from 'react';
import '../styles/stats.css';
import { playerDisplayName, usePlayerFullNameVersion } from '../lib/playerDisplay';

/* ──────────────────────────────────────────────────────────────────────────
   StatsKit — the shared visual primitives for the redesigned Statistics screen,
   ported from the design handoff's stats-ui.jsx. Every piece renders generic
   class names that are scoped under `.fmstats` (see styles/stats.css), so the
   Statistics root must carry that class. Pure presentational components.
   ────────────────────────────────────────────────────────────────────── */

export type Tone = 'pos' | 'neg' | 'accent' | 'gold' | 'sky' | 'ink' | 'w' | 'd' | 'l';

export const TONE: Record<string, string> = {
  pos: 'var(--pos)',
  neg: 'var(--neg)',
  accent: 'var(--accent-strong, var(--accent))',
  gold: 'var(--gold)',
  sky: 'var(--sky)',
  ink: 'var(--ink-2)',
};

/** The card shell every section uses. */
export function SectionCard({
  title,
  meta,
  accent,
  span,
  children,
}: {
  title: React.ReactNode;
  meta?: React.ReactNode;
  accent?: boolean;
  span?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section className={'sc card fmx-glass rounded-2xl border' + (span ? ' span2' : '')} style={{ borderColor: 'var(--line-soft)' }}>
      <div className="sc-head">
        <div className="sc-title" style={accent ? { color: 'var(--accent-strong, var(--accent))' } : undefined}>{title}</div>
        {meta != null && <span className="sc-meta">{meta}</span>}
      </div>
      <div className="sc-body">{children}</div>
    </section>
  );
}

export function Ring({
  pct,
  color = 'var(--accent-strong, var(--accent))',
  size = 72,
  big,
  sub,
}: {
  pct: number;
  color?: string;
  size?: number;
  big?: React.ReactNode;
  sub?: React.ReactNode;
}) {
  return (
    <div className="ring" style={{ ['--p' as any]: Math.max(0, Math.min(100, pct)), ['--rc' as any]: color, width: size, height: size }}>
      <div className="ring-lbl">
        <b style={{ fontSize: size * 0.26 }}>{big}</b>
        {sub && <small>{sub}</small>}
      </div>
    </div>
  );
}

export type HBarRow = { label: React.ReactNode; pct: number; value: React.ReactNode; color?: string; onClick?: () => void };

/** Horizontal labelled bars. A row with `onClick` becomes a tappable button. */
export function HBars({ rows, lw = 46 }: { rows: HBarRow[]; lw?: number }) {
  return (
    <div className="hbars">
      {rows.map((r, i) => {
        const Tag: any = r.onClick ? 'button' : 'div';
        return (
          <Tag
            className={'hbar' + (r.onClick ? ' hbar-tap fmx-press' : '')}
            key={i}
            type={r.onClick ? 'button' : undefined}
            onClick={r.onClick}
            style={{ gridTemplateColumns: lw + 'px 1fr auto' }}
          >
            <span className="hbar-l">{r.label}</span>
            <span className="hbar-t">
              <i style={{ width: Math.max(2, r.pct) + '%', background: r.color || 'var(--accent-strong, var(--accent))', ['--bi' as any]: i }} />
            </span>
            <span className="hbar-v">{r.value}</span>
          </Tag>
        );
      })}
    </div>
  );
}

export type RankRow = {
  name: React.ReactNode;
  value: number;
  sub?: React.ReactNode;
  /** Per-row tap handler — makes just this row a button. Wins over onRowClick. */
  onClick?: () => void;
};

/** Ranked list with bar fills. A row becomes tappable when either
 *  `row.onClick` (per-row) or `onRowClick(index)` (list-wide) is set. */
export function RankBars({ rows, unit = '', color = 'var(--accent-strong, var(--accent))', max, onRowClick }: { rows: RankRow[]; unit?: string; color?: string; max?: number; onRowClick?: (index: number) => void }) {
  usePlayerFullNameVersion();
  const mx = max || Math.max(...rows.map((r) => r.value), 1);
  return (
    <div className="rank">
      {rows.map((r, i) => {
        const tap = r.onClick ?? (onRowClick ? () => onRowClick(i) : undefined);
        const Tag: any = tap ? 'button' : 'div';
        return (
          <Tag
            className={'rank-row' + (tap ? ' rank-tap fmx-press' : '')}
            key={i}
            type={tap ? 'button' : undefined}
            onClick={tap}
          >
            <span className="rank-rk">{i + 1}</span>
            <div className="rank-mid">
              <div className="rank-top">
                <span className="rank-name">{typeof r.name === 'string' ? playerDisplayName(r.name) : r.name}</span>
                <b className="fmx-num">{r.value}{unit}</b>
              </div>
              <div className="rank-bar">
                <i style={{ width: (r.value / mx) * 100 + '%', background: color, ['--bi' as any]: i }} />
              </div>
              {r.sub && <div className="rank-sub">{r.sub}</div>}
            </div>
          </Tag>
        );
      })}
    </div>
  );
}

/** Win-Draw-Loss proportional bar. */
export function WDLBar({ w, d, l, height = 22 }: { w: number; d: number; l: number; height?: number }) {
  return (
    <div className={'wdlbar' + (height <= 8 ? ' tiny' : '')} style={{ height }}>
      {w > 0 && <span style={{ flex: w, background: 'var(--pos)' }}>{w}</span>}
      {d > 0 && <span style={{ flex: d, background: 'var(--surface-3)', color: 'var(--ink-2)' }}>{d}</span>}
      {l > 0 && <span style={{ flex: l, background: 'var(--neg)' }}>{l}</span>}
    </div>
  );
}

export type Rec = { w: number; d: number; l: number; winPct: number; ppg: number };

/** Venue/record split columns. */
export function RecordSplit({ cols }: { cols: { label: React.ReactNode; rec: Rec; onClick?: () => void }[] }) {
  return (
    <div className="rsplit">
      {cols.map((c, i) => {
        const Tag: any = c.onClick ? 'button' : 'div';
        return (
        <Tag className={'rsplit-c' + (c.onClick ? ' fmx-press' : '')} key={i} type={c.onClick ? 'button' : undefined} onClick={c.onClick} style={c.onClick ? { textAlign: 'left', font: 'inherit', color: 'inherit', cursor: 'pointer' } : undefined}>
          <div className="rsplit-l">{c.label}</div>
          <div className="exp rsplit-v fmx-num">{c.rec.w}–{c.rec.d}–{c.rec.l}</div>
          <div className="rsplit-meta">
            <span style={{ color: c.rec.winPct >= 60 ? 'var(--pos)' : 'var(--ink-3)' }}>{c.rec.winPct}% win</span>
            <span className="fmx-num">{c.rec.ppg.toFixed(2)} ppg</span>
          </div>
          <WDLBar w={c.rec.w} d={c.rec.d} l={c.rec.l} height={6} />
        </Tag>
        );
      })}
    </div>
  );
}

/** Histogram with optional highlighted bar. */
export function Histogram({
  values,
  labels,
  highlight = -1,
  height = 92,
  onBarClick,
}: {
  values: number[];
  labels?: React.ReactNode[];
  highlight?: number;
  height?: number;
  /** Makes each column a button (skipped for empty columns). */
  onBarClick?: (i: number) => void;
}) {
  const mx = Math.max(...values, 1);
  return (
    <div>
      <div className="histo" style={{ height }}>
        {values.map((v, i) => (
          <div
            className={'histo-col' + (onBarClick && v > 0 ? ' fmx-press' : '')}
            key={i}
            role={onBarClick && v > 0 ? 'button' : undefined}
            tabIndex={onBarClick && v > 0 ? 0 : undefined}
            style={onBarClick && v > 0 ? { cursor: 'pointer' } : undefined}
            onClick={onBarClick && v > 0 ? () => onBarClick(i) : undefined}
            onKeyDown={onBarClick && v > 0 ? (e) => { if (e.key === 'Enter') onBarClick(i); } : undefined}
          >
            {i === highlight && <span className="histo-tag">{v}</span>}
            <i
              style={{
                height: (v / mx) * 100 + '%',
                background: i === highlight ? 'linear-gradient(var(--pos),#1f9d6f)' : 'linear-gradient(var(--accent-strong, var(--accent)),var(--accent-deep))',
                ['--bi' as any]: i,
              }}
            />
          </div>
        ))}
      </div>
      {labels && <div className="histo-x">{labels.map((l, i) => <span key={i}>{l}</span>)}</div>}
    </div>
  );
}

export type TileItem = { value: React.ReactNode; label: React.ReactNode; tone?: keyof typeof TONE; onClick?: () => void };

export function Tiles({ tiles, cols = 3 }: { tiles: TileItem[]; cols?: number }) {
  return (
    <div className="tiles" style={{ gridTemplateColumns: `repeat(${cols},1fr)` }}>
      {tiles.map((t, i) => {
        const Tag: any = t.onClick ? 'button' : 'div';
        return (
          <Tag className={'tile' + (t.onClick ? ' tap fmx-press' : '')} key={i} type={t.onClick ? 'button' : undefined} onClick={t.onClick}>
            <div className="fmx-num tile-v" style={t.tone ? { color: TONE[t.tone] } : undefined}>{t.value}</div>
            <div className="tile-l">{t.label}</div>
          </Tag>
        );
      })}
    </div>
  );
}

export function Spark({ data, color = 'var(--accent-strong, var(--accent))', height = 32 }: { data: number[]; color?: string; height?: number }) {
  const mx = Math.max(...data, 1);
  return (
    <div className="spark" style={{ height }}>
      {data.map((d, i) => (
        <i key={i} style={{ height: Math.max(6, (d / mx) * 100) + '%', background: color }} />
      ))}
    </div>
  );
}

export function FormDots({ form, size = 20 }: { form: Array<'W' | 'D' | 'L'>; size?: number }) {
  return (
    <div className="form-row">
      {form.map((f, i) => (
        <span key={i} className={'form-dot fd-' + f} style={{ width: size, height: size, fontSize: size * 0.5 }}>{f}</span>
      ))}
    </div>
  );
}

export function Pill({ children, tone = 'accent', title }: { children: React.ReactNode; tone?: string; title?: string }) {
  return <span className={'pill pill-' + tone} title={title}>{children}</span>;
}

export function Crest({ name, size = 34, color = 'var(--ink-2)' }: { name: string; size?: number; color?: string }) {
  const init = name.split(' ').map((w) => w[0]).join('').slice(0, 3).toUpperCase();
  return (
    <div className="crest2" style={{ width: size, height: size, fontSize: size * 0.32, color, borderColor: `color-mix(in srgb, ${color} 40%, var(--line))` }}>
      {init}
    </div>
  );
}

export type CompareRow = { label: React.ReactNode; value: React.ReactNode; sub?: React.ReactNode };

export function CompareRows({ rows }: { rows: CompareRow[] }) {
  return (
    <div className="cmp">
      {rows.map((r, i) => (
        <div className="cmp-row" key={i}>
          <span className="cmp-l">{r.label}</span>
          <span className="exp cmp-v">{r.value}</span>
          {r.sub && <span className="cmp-s">{r.sub}</span>}
        </div>
      ))}
    </div>
  );
}

export function BigStat({ value, caption, tone }: { value: React.ReactNode; caption: React.ReactNode; tone?: keyof typeof TONE }) {
  return (
    <div>
      <div className="exp bigstat" style={tone ? { color: TONE[tone] } : undefined}>{value}</div>
      <div className="bigstat-cap">{caption}</div>
    </div>
  );
}

/** A compact line/area sparkline. `invert: false` (default) puts higher values
 *  at the top; `invert: true` keeps the raw scale (smaller value = top), which
 *  the league-position chart uses so 1st sits highest. */
export function MiniLine({
  points,
  color = 'var(--accent-strong, var(--accent))',
  height = 56,
  invert = false,
  fill = true,
  dots = false,
}: {
  points: number[];
  color?: string;
  height?: number;
  invert?: boolean;
  fill?: boolean;
  dots?: boolean;
}) {
  const w = 100;
  const n = points.length;
  if (n < 2) return null;
  const mx = Math.max(...points);
  const mn = Math.min(...points);
  const rng = mx - mn || 1;
  const xy = points.map((p, i) => {
    const x = n === 1 ? 0 : (i / (n - 1)) * w;
    let y = ((p - mn) / rng) * (height - 12) + 6;
    if (!invert) y = height - y;
    return [x, y] as const;
  });
  const d = xy.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
  const area = d + ` L100 ${height} L0 ${height} Z`;
  return (
    <svg viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none" style={{ width: '100%', height }}>
      {fill && <path d={area} fill={color} opacity="0.12" />}
      <path d={d} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      {dots && xy.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r="1.6" fill={color} vectorEffect="non-scaling-stroke" />)}
    </svg>
  );
}
