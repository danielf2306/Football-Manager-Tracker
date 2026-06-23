import * as React from 'react';
import {
  Sheet,
  SheetTitle,
  SheetDescription,
  SheetCloseButton,
} from '@/src/components/ui/Sheet';
import '../styles/sheets.css';

/* ──────────────────────────────────────────────────────────────────────────
   StatPerSeasonSheet — the shared per-season drill-down for any KPI on the
   Career Summary, in the Broadcast drill layout. The sheet is dumb on
   purpose: callers project the rows (label, value, sub); empty / loading
   states are caller-driven. Same props.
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
          <div className="bc-head">
            <div className="min-w-0">
              <SheetTitle className="bc-title">{title}</SheetTitle>
              <SheetDescription className="bc-desc">
                {description ?? `Per season · ${rows.length} ${rows.length === 1 ? 'season' : 'seasons'}`}
              </SheetDescription>
            </div>
          </div>
          <SheetCloseButton><span className="bc-x" aria-hidden>✕</span></SheetCloseButton>
        </>
      }
    >
      <div className="bcast">
        {loading && rows.length === 0 ? (
          <div className="hint" style={{ textAlign: 'center', padding: 18 }}>Loading…</div>
        ) : rows.length === 0 ? (
          <div className="hint" style={{ textAlign: 'center', padding: 18 }}>No values recorded yet.</div>
        ) : (
          <div className="panel">
            {rows.map((row) => {
              const Tag: any = row.onSelect ? 'button' : 'div';
              return (
                <Tag key={row.key} type={row.onSelect ? 'button' : undefined} className="drow" onClick={row.onSelect}>
                  <div>
                    <div className="dn">{row.label}</div>
                    {row.sub && <div className="ds">{row.sub}</div>}
                  </div>
                  <span className={'dv' + (row.highlight ? ' team' : '')}>{row.value}</span>
                </Tag>
              );
            })}
          </div>
        )}
      </div>
    </Sheet>
  );
}
