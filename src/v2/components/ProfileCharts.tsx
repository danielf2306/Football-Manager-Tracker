import * as React from 'react';
import type { MonthBucket } from '../lib/profileData';
import { PC, ratingCol } from './ProfileBits';

/* ──────────────────────────────────────────────────────────────────────────
   ProfileCharts — the inline-SVG visualisations for the Player Profile: the
   season-form area chart, the goal-involvement donut, the goals/assists month
   bars, and the last-10 rating chips. All resolution-independent (viewBox) and
   data-driven; callers hide a chart when its series is empty.
   ────────────────────────────────────────────────────────────────────── */

let gradSeq = 0;

/** Season-form rating area chart. Expects ≥2 chronological rated values. */
export function FormChart({ values, height = 96, accent = PC.acc, dots = true }: { values: number[]; height?: number; accent?: string; dots?: boolean }) {
  const gid = React.useMemo(() => `fc${++gradSeq}`, []);
  if (values.length < 2) return null;
  const n = values.length;
  const W = 320;
  const h = height;
  const min = Math.min(...values);
  const max = Math.max(...values);
  // Pad the band and snap to whole ratings so the gridlines read cleanly.
  const lo = Math.max(0, Math.floor(min - 0.3));
  const hi = Math.ceil(max + 0.3);
  const span = hi - lo || 1;
  const X = (i: number) => 6 + (i / (n - 1)) * (W - 12);
  const Y = (v: number) => h - 8 - ((v - lo) / span) * (h - 22);
  const pts = values.map((v, i) => [X(i), Y(v)] as const);
  const line = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
  const area = `${line} L ${X(n - 1).toFixed(1)} ${h} L ${X(0).toFixed(1)} ${h} Z`;
  const grids: number[] = [];
  for (let g = lo + 1; g < hi; g++) grids.push(g);
  return (
    <svg viewBox={`0 0 ${W} ${h}`} width="100%" height={h} preserveAspectRatio="none" style={{ display: 'block', overflow: 'visible' }}>
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={accent} stopOpacity="0.26" />
          <stop offset="1" stopColor={accent} stopOpacity="0" />
        </linearGradient>
      </defs>
      {grids.map((g) => (
        <line key={g} x1="0" x2={W} y1={Y(g)} y2={Y(g)} stroke="var(--line-soft)" strokeWidth="1" />
      ))}
      <path d={area} fill={`url(#${gid})`} />
      <path d={line} fill="none" stroke={accent} strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round" />
      {dots && pts.map((p, i) => (
        <circle key={i} cx={p[0]} cy={p[1]} r={values[i] >= 8.5 ? 3.4 : 2} fill={values[i] >= 8.5 ? accent : '#fff'} stroke={accent} strokeWidth="1.6" />
      ))}
    </svg>
  );
}

/** Season form as bars (Broadcast) — one bar per rated match, coloured by
 *  rating band, height on a 5–10 scale so a 6.0 still shows. */
export function FormBars({ values, height = 92 }: { values: number[]; height?: number }) {
  if (values.length < 2) return null;
  return (
    <div className="flex items-end" style={{ gap: 3, height }}>
      {values.map((v, i) => (
        <span
          key={i}
          title={v.toFixed(1)}
          className="flex-1"
          style={{
            minWidth: 3,
            height: `${Math.max(8, Math.min(100, ((v - 5) / 5) * 100))}%`,
            borderRadius: '3px 3px 1px 1px',
            background: v >= 8 ? 'var(--pos)' : v >= 7 ? 'color-mix(in srgb, var(--pos) 62%, var(--surface))' : 'var(--gold)',
          }}
        />
      ))}
    </div>
  );
}

/** Goal-involvement donut: goals (gold) vs assists (blue). */
export function Donut({ goals, assists, size = 74 }: { goals: number; assists: number; size?: number }) {
  const total = goals + assists;
  const stroke = 11;
  const r = (size - stroke) / 2;
  const C = 2 * Math.PI * r;
  const gf = total > 0 ? goals / total : 0;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={PC.acc} strokeWidth={stroke} />
        {total > 0 && (
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={PC.gold} strokeWidth={stroke} strokeDasharray={`${C * gf} ${C}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
        )}
      </svg>
      <div className="fmx-exp fmx-num absolute inset-0 grid place-items-center" style={{ fontWeight: 800, fontSize: 17 }}>{total}</div>
    </div>
  );
}

/** Goals & assists by month — stacked bars. Expects a non-empty bucket list. */
export function MonthBars({ months, height = 120 }: { months: MonthBucket[]; height?: number }) {
  const max = Math.max(1, ...months.map((m) => m.goals + m.assists));
  const barArea = height - 34;
  return (
    <>
      <div className="flex items-end" style={{ gap: 10, height, padding: '0 2px' }}>
        {months.map((m) => (
          <div key={m.month} className="flex-1 flex flex-col items-center" style={{ gap: 6 }}>
            <div className="w-full flex flex-col justify-end" style={{ maxWidth: 30, height: barArea }}>
              <div style={{ height: `${(m.assists / max) * 100}%`, background: PC.acc, borderRadius: '5px 5px 0 0' }} />
              <div style={{ height: `${(m.goals / max) * 100}%`, background: PC.gold, borderRadius: m.assists > 0 ? '0 0 5px 5px' : '5px' }} />
            </div>
            <div className="fmx-num" style={{ fontSize: 10, fontWeight: 700, color: 'var(--ink-3)' }}>{m.month}</div>
          </div>
        ))}
      </div>
      <div className="flex" style={{ gap: 14, marginTop: 4 }}>
        <Legend color={PC.gold}>Goals</Legend>
        <Legend color={PC.acc}>Assists</Legend>
      </div>
    </>
  );
}

function Legend({ color, children }: { color: string; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center" style={{ gap: 6, fontSize: 11, fontWeight: 700, color: 'var(--ink-2)' }}>
      <i style={{ width: 9, height: 9, borderRadius: 3, background: color }} />
      {children}
    </span>
  );
}

/** Last-N rating chips, chronological. Expects a non-empty value list. */
export function FormDots({ values }: { values: number[] }) {
  return (
    <div className="flex flex-wrap" style={{ gap: 5 }}>
      {values.map((v, i) => (
        <span key={i} className="fmx-num grid place-items-center" style={{ width: 26, height: 26, borderRadius: 8, fontSize: 10.5, fontWeight: 800, background: `color-mix(in srgb, ${ratingCol(v)} 15%, transparent)`, color: ratingCol(v) }}>
          {v.toFixed(1)}
        </span>
      ))}
    </div>
  );
}
