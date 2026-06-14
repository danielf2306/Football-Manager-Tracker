import * as React from 'react';
import {
  Sheet,
  SheetTitle,
  SheetDescription,
  SheetCloseButton,
} from '@/src/components/ui/Sheet';
import { LabelTiny } from '@/src/components/ui/LabelTiny';
import { useToast } from '../hooks/ToastProvider';
import type { LeagueEntry } from './LeagueTableSection';

/* ──────────────────────────────────────────────────────────────────────────
   EditLeagueRowSheet — patch a single league_table_entries row.

   The OCR is good but never perfect; this sheet lets the user fix
   position, points, and (most importantly) record a points_deduction
   with a reason — the carry-forward feature on the backend keeps the
   deduction on the team across future snapshots automatically.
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
      header={
        entry && (
          <>
            <div className="min-w-0">
              <SheetTitle>Edit row</SheetTitle>
              <SheetDescription>
                {entry.team_name} · currently {entry.position}.
              </SheetDescription>
            </div>
            <SheetCloseButton>✕</SheetCloseButton>
          </>
        )
      }
    >
      {entry && (
        <form
          className="p-4 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            handleSave();
          }}
        >
          <Field label="Position">
            <input
              type="number"
              min={1}
              max={30}
              inputMode="numeric"
              value={position}
              onChange={(e) => setPosition(e.target.value)}
              className="w-full bg-[#0a0a15] border border-[#1f2030] rounded-md px-3 py-2 text-sm text-[color:var(--ink)] focus:outline-none focus:border-[#2a2a3a]"
            />
          </Field>

          <Field label="Points">
            <input
              type="number"
              min={0}
              max={150}
              inputMode="numeric"
              value={points}
              onChange={(e) => setPoints(e.target.value)}
              className="w-full bg-[#0a0a15] border border-[#1f2030] rounded-md px-3 py-2 text-sm text-[color:var(--ink)] focus:outline-none focus:border-[#2a2a3a]"
            />
          </Field>

          <div>
            <LabelTiny className="mb-1.5">Points deduction (carried forward)</LabelTiny>
            <div className="grid grid-cols-[80px_1fr] gap-2">
              <input
                type="number"
                min={0}
                max={50}
                inputMode="numeric"
                value={pointsDeduction}
                onChange={(e) => setPointsDeduction(e.target.value)}
                placeholder="0"
                className="bg-[#0a0a15] border border-[#1f2030] rounded-md px-3 py-2 text-sm text-[color:var(--ink)] tabular-nums focus:outline-none focus:border-[#2a2a3a]"
              />
              <input
                type="text"
                value={deductionReason}
                onChange={(e) => setDeductionReason(e.target.value)}
                placeholder="Reason (e.g. financial breach)"
                className="bg-[#0a0a15] border border-[#1f2030] rounded-md px-3 py-2 text-sm text-[color:var(--ink)] focus:outline-none focus:border-[#2a2a3a]"
              />
            </div>
            <p className="text-[10px] text-[color:var(--ink-3)] mt-1">
              The deduction stays attached to this team in future snapshots
              automatically — no need to re-enter it every upload.
            </p>
          </div>

          {error && (
            <p className="text-xs text-[color:var(--neg)] bg-rose-500/10 border border-rose-500/30 rounded-md px-3 py-2">
              {error}
            </p>
          )}

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 px-3 py-2.5 rounded-md bg-[#0a0a15] border border-[#1f2030] text-sm text-[color:var(--ink-2)] hover:text-[color:var(--ink)] hover:border-[#2a2a3a]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="flex-1 px-3 py-2.5 rounded-md team-bg text-sm text-white font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {saving ? 'Saving…' : 'Save'}
            </button>
          </div>
        </form>
      )}
    </Sheet>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="text-[10px] uppercase tracking-widest text-[color:var(--ink-3)] font-semibold">
        {label}
      </span>
      <div className="mt-1">{children}</div>
    </label>
  );
}
