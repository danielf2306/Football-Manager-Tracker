import * as React from 'react';
import {
  Sheet,
  SheetTitle,
  SheetDescription,
  SheetCloseButton,
} from '@/src/components/ui/Sheet';
import { useFetch } from '../hooks/useFetch';
import { playerDisplayName } from '../lib/playerDisplay';
import '../styles/sheets.css';

/* ──────────────────────────────────────────────────────────────────────────
   ClutchSheet — V9's season-level "Clutch Players", ported to V10. Tabs over
   the four clutch lists from /api/teams/:team/clutch-players?seasonId= :
   overall clutch score, late goals (75'+), winning goals, and big-game
   contributions. Tap a player to open their profile.
   ────────────────────────────────────────────────────────────────────── */

type ClutchPlayer = { name: string; clutchScore: number; lateGoals: number; winningGoals: number; bigGameGoals: number };
type GoalRow = { name: string; goals: number };
type BigGameRow = { name: string; goals: number; assists: number; matches: number };
type ClutchResponse = {
  clutchPlayers: ClutchPlayer[];
  lateGoals: GoalRow[];
  winningGoals: GoalRow[];
  bigGamePlayers: BigGameRow[];
};

export type ClutchSheetProps = {
  open: boolean;
  teamName: string | null;
  seasonId: number | null;
  seasonName?: string | null;
  onClose: () => void;
  onSelectPlayer?: (name: string) => void;
};

type Tab = 'overview' | 'late' | 'winning' | 'bigGame';
const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'overview', label: 'Clutch' },
  { id: 'late', label: 'Late goals' },
  { id: 'winning', label: 'Winners' },
  { id: 'bigGame', label: 'Big games' },
];

export function ClutchSheet({ open, teamName, seasonId, seasonName, onClose, onSelectPlayer }: ClutchSheetProps) {
  const [tab, setTab] = React.useState<Tab>('overview');
  React.useEffect(() => {
    if (open) setTab('overview');
  }, [open]);

  const url =
    open && teamName && seasonId != null
      ? `/api/teams/${encodeURIComponent(teamName)}/clutch-players?seasonId=${seasonId}`
      : null;
  const { data, loading } = useFetch<ClutchResponse>(url, { persistKey: url ?? undefined });

  const rows = React.useMemo(() => {
    if (!data) return [] as Array<{ name: string; main: string; val: React.ReactNode }>;
    if (tab === 'overview') {
      return (data.clutchPlayers ?? []).filter((p) => p.clutchScore > 0).map((p) => ({
        name: p.name,
        main: `${p.lateGoals} late · ${p.winningGoals} winners · ${p.bigGameGoals} big-game`,
        val: <>{p.clutchScore}<small> pts</small></>,
      }));
    }
    if (tab === 'late') {
      return (data.lateGoals ?? []).filter((p) => p.goals > 0).map((p) => ({ name: p.name, main: 'Goals at 75′ or later', val: <>{p.goals}<small> G</small></> }));
    }
    if (tab === 'winning') {
      return (data.winningGoals ?? []).filter((p) => p.goals > 0).map((p) => ({ name: p.name, main: 'Match-winning goals', val: <>{p.goals}<small> G</small></> }));
    }
    return (data.bigGamePlayers ?? []).filter((p) => p.goals + p.assists > 0).map((p) => ({
      name: p.name,
      main: `${p.matches} big game${p.matches === 1 ? '' : 's'}`,
      val: <>{p.goals}<small>G</small> {p.assists}<small>A</small></>,
    }));
  }, [data, tab]);

  return (
    <Sheet
      open={open}
      onClose={onClose}
      desktopWidth={500}
      ariaLabel="Clutch players"
      header={
        <>
          <div className="bc-head">
            <div className="min-w-0">
              <SheetTitle className="bc-title">Clutch players</SheetTitle>
              <SheetDescription className="bc-desc">{seasonName ?? 'Season'} · who delivers</SheetDescription>
            </div>
          </div>
          <SheetCloseButton><span className="bc-x" aria-hidden>✕</span></SheetCloseButton>
        </>
      }
    >
      <div className="bcast">
        <div className="chip-row">
          {TABS.map((t) => (
            <button key={t.id} type="button" className={'chip' + (t.id === tab ? ' on' : '')} onClick={() => setTab(t.id)}>
              {t.label}
            </button>
          ))}
        </div>

        {loading && !data ? (
          <div className="hint" style={{ textAlign: 'center', padding: 18 }}>Crunching clutch moments…</div>
        ) : rows.length === 0 ? (
          <div className="hint" style={{ textAlign: 'center', padding: 18 }}>No clutch moments recorded in this category yet.</div>
        ) : (
          <div>
            {rows.map((r, i) => {
              const Tag: any = onSelectPlayer ? 'button' : 'div';
              return (
                <Tag key={r.name} type={onSelectPlayer ? 'button' : undefined} className="rrow" onClick={onSelectPlayer ? () => onSelectPlayer(r.name) : undefined}>
                  <span className="rk">{i + 1}</span>
                  <div className="rmain">
                    <div className="a">{playerDisplayName(r.name)}</div>
                    <div className="b">{r.main}</div>
                  </div>
                  <span className="rval">{r.val}</span>
                </Tag>
              );
            })}
          </div>
        )}
      </div>
    </Sheet>
  );
}
