import * as React from 'react';
import { Sheet } from '@/src/components/ui/Sheet';
import { useToast } from '../hooks/ToastProvider';
import type { LeagueEntry } from './LeagueTableSection';
import '../styles/sheets.css';

/* ──────────────────────────────────────────────────────────────────────────
   EditLeagueRowSheet — patch a single league_table_entries row, in the
   Broadcast layout (blue record hero + a fields panel). Lets the user fix
   position, points, and a carried-forward points deduction with a reason.
   Same props + the same PUT /api/league-table-entries/:id.
   ────────────────────────────────────────────────────────────────────── */

export type EditLeagueRowSheetProps = {
  entry: (LeagueEntry & { id?: number }) | null;
  onClose: () => void;
  onUpdated: () => void;
};

export function EditLeagueRowSheet({ entry, onClose, onUpdated }: EditLeagueRowSheetProps) {
  const open = entry !== null;
  const [position, setPosition] = React.useState('');
  const [points, setPoints] = React.useState('');
  const [pointsDeduction, setPointsDeduction] = React.useState('');
  const [deductionReason, setDeductionReason] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const { showToast } = useToast();

  React.useEffect(() => {
    if (entry) {
      setPosition(String(entry.position));
      setPoints(String(entry.points));
      setPointsDeduction(String((entry as any).points_deduction ?? 0));
      setDeductionReason((entry as any).deduction_reason ?? '');
      setSaving(false);
      setError(null);
    }
  }, [entry?.id]);

  const handleSave = async () => {
    if (!entry || saving) return;
    const id = (entry as any).id;
    if (!id) {
      setError('Missing entry id');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/league-table-entries/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          position: Number(position) || entry.position,
          points: Number(points) || entry.points,
          points_deduction: Number(pointsDeduction) || 0,
          deduction_reason: deductionReason.trim() || null,
        }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || `HTTP ${res.status}`);
      }
      onUpdated();
      onClose();
      showToast({ tone: 'success', message: 'Row updated' });
    } catch (e: any) {
      setError(e.message || 'Update failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      desktopWidth={460}
      ariaLabel="Edit league table row"
      footer={
        entry && (
          <div className="bcast" style={{ padding: 0, flexDirection: 'row', gap: 10 }}>
            <button type="button" className="btn btn-ghost" onClick={onClose} style={{ flex: 1 }}>Cancel</button>
            <button type="button" className="btn btn-pri" onClick={handleSave} disabled={saving} style={{ flex: 1.4 }}>
              {saving ? 'Saving…' : 'Save row'}
            </button>
          </div>
        )
      }
    >
      {entry && (
        <form className="bcast" onSubmit={(e) => { e.preventDefault(); handleSave(); }}>
          <div className="rhero blue">
            <button type="button" className="bc-x" style={{ position: 'absolute', top: 12, right: 12 }} onClick={onClose} aria-label="Close">✕</button>
            <div className="emblem" aria-hidden>✏️</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="rt">Edit row · {entry.team_name}</div>
              <div className="rs">Manual standings fix</div>
            </div>
          </div>

          <div className="panel">
            <div className="ph"><span className="pt">Position &amp; points</span></div>
            <div className="pc">
              <div className="g2">
                <label className="uin">
                  <span className="ul">Position</span>
                  <input type="number" min={1} max={30} inputMode="numeric" className="field num" value={position} onChange={(e) => setPosition(e.target.value)} />
                </label>
                <label className="uin">
                  <span className="ul">Points</span>
                  <input type="number" min={0} max={150} inputMode="numeric" className="field num" value={points} onChange={(e) => setPoints(e.target.value)} />
                </label>
              </div>
            </div>
          </div>

          <div className="panel">
            <div className="ph"><span className="pt">Points deduction<span className="ct">carried forward</span></span></div>
            <div className="pc">
              <div className="g2" style={{ gridTemplateColumns: '80px 1fr' }}>
                <input type="number" min={0} max={50} inputMode="numeric" className="field num" value={pointsDeduction} onChange={(e) => setPointsDeduction(e.target.value)} placeholder="0" aria-label="Points deduction" />
                <input type="text" className="field" value={deductionReason} onChange={(e) => setDeductionReason(e.target.value)} placeholder="Reason (e.g. financial breach)" aria-label="Deduction reason" />
              </div>
              <div className="hint">Stays attached to this team in future snapshots automatically — no need to re-enter it every upload.</div>
            </div>
          </div>

          {error && (
            <div className="note err"><span className="i">✕</span><span>{error}</span></div>
          )}
        </form>
      )}
    </Sheet>
  );
}
