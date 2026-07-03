import * as React from 'react';
import { Sheet } from '@/src/components/ui/Sheet';
import { useToast } from '../hooks/ToastProvider';
import type { LeagueEntry } from './LeagueTableSection';
import { QUAL, qualKeyFromMarker, type QualKey } from '@/src/leagueThemes';
import '../styles/sheets.css';

// Drop-down options for the per-row qualification override. The empty
// string maps back to info_marker = null (use the league default for this
// position); "none" explicitly suppresses any qualification colour.
// Labels are phrased as the team's status — "Promoted" / "Relegated"
// rather than the QUAL registry's zone names ("Promotion" / "Relegation")
// — so the dropdown reads like "what happened to this club".
const QUAL_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: 'Auto (league default for this position)' },
  { value: 'none', label: 'None — no qualification' },
  { value: 'champion', label: 'Champions (won the league)' },
  { value: 'promotion', label: 'Promoted (moves up a division)' },
  { value: 'promotion_playoff', label: 'Promotion playoff place' },
  { value: 'cl_group', label: 'Qualified for Champions League — group stage' },
  { value: 'cl_qualifier', label: 'Qualified for Champions League — qualifiers' },
  { value: 'el_group', label: 'Qualified for Europa League — group stage' },
  { value: 'el_qualifier', label: 'Qualified for Europa League — qualifiers' },
  { value: 'ecl_group', label: 'Qualified for Conference League — group stage' },
  { value: 'ecl_qualifier', label: 'Qualified for Conference League — qualifiers' },
  { value: 'relegation_playoff', label: 'Relegation playoff place' },
  { value: 'relegation', label: 'Relegated (drops down a division)' },
];

/** Normalise the stored info_marker back into a select-friendly value. */
function markerToSelectValue(marker: string | null | undefined): string {
  if (marker == null) return '';
  const trimmed = String(marker).trim();
  if (!trimmed) return '';
  if (trimmed.toLowerCase() === 'none') return 'none';
  const key = qualKeyFromMarker(trimmed);
  return key ?? '';
}

/** Inverse: turn the select value into the info_marker we send to the API.
 *  Empty string clears the override (server's v() helper treats null as
 *  "don't touch this column", but `""` writes through and resets us to the
 *  league's default for this position). */
function selectValueToMarker(value: string): string {
  if (!value) return '';
  if (value === 'none') return 'none';
  return value as QualKey;
}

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
  const [qualValue, setQualValue] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const { showToast } = useToast();

  React.useEffect(() => {
    if (entry) {
      setPosition(String(entry.position));
      setPoints(String(entry.points));
      setPointsDeduction(String((entry as any).points_deduction ?? 0));
      setDeductionReason((entry as any).deduction_reason ?? '');
      setQualValue(markerToSelectValue((entry as any).info_marker));
      setSaving(false);
      setError(null);
    }
  }, [entry]);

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
          position: position.trim() !== '' ? Number(position) : entry.position,
          points: points.trim() !== '' ? Number(points) : entry.points,
          points_deduction: Number(pointsDeduction) || 0,
          deduction_reason: deductionReason.trim() || null,
          info_marker: selectValueToMarker(qualValue),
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
            <div className="ph"><span className="pt">Qualification<span className="ct">colours this row</span></span></div>
            <div className="pc">
              <label className="uin">
                <span className="ul">Status</span>
                <select
                  className="field"
                  value={qualValue}
                  onChange={(e) => setQualValue(e.target.value)}
                  aria-label="Row qualification"
                >
                  {QUAL_OPTIONS.map((o) => (
                    <option key={o.value || 'auto'} value={o.value}>{o.label}</option>
                  ))}
                </select>
              </label>
              <div className="hint">Overrides what colour band this team gets on the standings — handy for promotion, European qualification, or relegation that the league default for this position doesn't cover.</div>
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
