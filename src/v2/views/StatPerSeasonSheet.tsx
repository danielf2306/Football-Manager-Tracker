import * as React from 'react';
import {
  Sheet,
  SheetTitle,
  SheetDescription,
  SheetCloseButton,
} from '@/src/components/ui/Sheet';
import { KpiTile } from '@/src/components/ui/KpiTile';

/* ──────────────────────────────────────────────────────────────────────────
   StatPerSeasonSheet — shared per-season drill-down for any KPI on the
   Career Summary. V9 opens a single "stat detail" modal when the user
   taps any headline / advanced-stats / per-competition number; we mirror
   that one-sheet pattern here so every tile on All Stats has a
   consistent open-and-read behaviour.

   The sheet is dumb on purpose: callers project the rows they want to
   show (label, value, sub) and the sheet renders them. Empty / loading
   states are also caller-driven.
   ────────────────────────────────────────────────────────────────────── */

export type StatPerSeasonRow = {
  key: string | number;
  label: string;
  value: React.ReactNode;
  /** Optional sub-line under the season label (e.g. "20 matches"). */
  sub?: string;
  /** When true, tint the value with the team accent. */
  highlight?: boolean;
  /** When provided, the row becomes a button that fires this on tap. */
  onSelect?: () => void;
};

export type StatPerSeasonSheetProps = {
  open: boolean;
  /** Headline of the sheet — usually the stat name (e.g. "Wins"). */
  title: string;
  description?: string;
  rows: StatPerSeasonRow[];
  loading?: boolean;
  onClose: () => void;
};

export function StatPerSeasonSheet({
  open,
  title,
  description,
  rows,
  loading = false,
  onClose,
}: StatPerSeasonSheetProps) {
  return (
    <Sheet
      open={open}
      onClose={onClose}
      desktopWidth={440}
      ariaLabel={`${title} per season`}
      header={
        <>
          <div className="min-w-0">
            <SheetTitle>{title}</SheetTitle>
            <SheetDescription>
              {description ?? `Per-season values · ${rows.length} ${rows.length === 1 ? 'season' : 'seasons'}`}
            </SheetDescription>
          </div>
          <SheetCloseButton>✕</SheetCloseButton>
        </>
      }
    >
      <div className="p-4 space-y-3">
        {loading && rows.length === 0 ? (
          <p className="text-center text-[11px] text-[color:var(--ink-3)] py-6">Loading…</p>
        ) : rows.length === 0 ? (
          <p className="text-center text-[11px] text-[color:var(--ink-3)] py-6">
            No values recorded yet.
          </p>
        ) : (
          <KpiTile noPadding className="overflow-hidden">
            <ul className="divide-y divide-[#1f2030]">
              {rows.map((row) => (
                <StatRow key={row.key} row={row} />
              ))}
            </ul>
          </KpiTile>
        )}
      </div>
    </Sheet>
  );
}

function StatRow({ row }: { row: StatPerSeasonRow; key?: React.Key }) {
  const inner = (
    <>
      <div className="min-w-0">
        <p className="text-sm text-[color:var(--ink)] font-semibold truncate">{row.label}</p>
        {row.sub && (
          <p className="text-[10px] text-[color:var(--ink-3)] truncate">{row.sub}</p>
        )}
      </div>
      <span
        className={
          'text-sm font-bold tabular-nums shrink-0 ml-3 ' +
          (row.highlight ? 'team-text' : 'text-[color:var(--ink)]')
        }
      >
        {row.value}
      </span>
    </>
  );
  if (row.onSelect) {
    return (
      <li>
        <button
          type="button"
          onClick={row.onSelect}
          className="w-full flex items-center justify-between px-3 py-2.5 text-left hover:bg-white/[0.02] transition-colors"
        >
          {inner}
        </button>
      </li>
    );
  }
  return (
    <li className="flex items-center justify-between px-3 py-2.5">{inner}</li>
  );
}
