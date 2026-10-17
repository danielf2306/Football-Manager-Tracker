import * as React from 'react';
import { ClubCrest } from './ClubCrest';
import type { ComparisonRow } from '@/src/matchTeamStats';

/* ──────────────────────────────────────────────────────────────────────────
   TeamComparisonCard — us vs them, the way FM's match stats screen lays it
   out: our number, the stat, theirs, and a share bar. Rows come from
   comparisonRows() (src/matchTeamStats.ts); the headline rows show first,
   the rest behind "Show all". Used by the match sheet (one match) and the
   Statistics tab (season per-game averages).
   ────────────────────────────────────────────────────────────────────── */

export function TeamComparisonCard({
  rows,
  us,
  them,
  themIsClub = true,
}: {
  rows: ComparisonRow[];
  us: string;
  them: string;
  /** False for a label like "Opponents" — no crest. */
  themIsClub?: boolean;
}) {
  const [expanded, setExpanded] = React.useState(false);
  const headline = rows.filter((r) => r.headline);
  const shown = expanded || headline.length === 0 ? rows : headline;
  const more = rows.length - headline.length;
  if (rows.length === 0) return null;
  return (
    <div className="rounded-2xl border" style={{ background: 'var(--surface)', borderColor: 'var(--line-soft)', padding: '10px 12px' }}>
      <div className="flex items-center justify-between gap-2" style={{ marginBottom: 6 }}>
        <span className="flex items-center gap-1.5 min-w-0">
          <ClubCrest name={us} size={18} radius={5} fontSize={8} />
          <span className="truncate" style={{ fontSize: 11, fontWeight: 800, color: 'var(--accent-strong, var(--accent))' }}>{us}</span>
        </span>
        <span className="flex items-center gap-1.5 min-w-0">
          <span className="truncate" style={{ fontSize: 11, fontWeight: 800, color: 'var(--ink-2)' }}>{them}</span>
          {themIsClub && <ClubCrest name={them} size={18} radius={5} fontSize={8} />}
        </span>
      </div>
      {shown.map((r) => (
        <div key={r.key} style={{ padding: '7px 0', borderTop: '1px solid var(--line-soft)' }}>
          <div className="flex items-baseline justify-between gap-2">
            <span className="fmx-num" style={{ fontSize: 13, fontWeight: 800, color: 'var(--accent-strong, var(--accent))', minWidth: 0 }}>{r.us}</span>
            <span style={{ fontSize: 10.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--ink-3)', textAlign: 'center' }}>{r.label}</span>
            <span className="fmx-num" style={{ fontSize: 13, fontWeight: 800, color: 'var(--ink-2)', minWidth: 0, textAlign: 'right' }}>{r.them}</span>
          </div>
          {r.usShare != null && (
            <div aria-hidden className="flex" style={{ height: 4, borderRadius: 2, overflow: 'hidden', marginTop: 5, gap: 2 }}>
              <span style={{ width: `${r.usShare * 100}%`, background: 'var(--accent)', borderRadius: 2 }} />
              <span style={{ flex: 1, background: 'var(--ink-4)', borderRadius: 2 }} />
            </div>
          )}
        </div>
      ))}
      {more > 0 && headline.length > 0 && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className="w-full"
          style={{
            background: 'none', border: 'none', borderTop: '1px solid var(--line-soft)', padding: '8px 0 2px', cursor: 'pointer',
            fontSize: 10, fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--accent, var(--team))',
          }}
        >
          {expanded ? 'Show less ↑' : `Show all · +${more} ↓`}
        </button>
      )}
    </div>
  );
}
