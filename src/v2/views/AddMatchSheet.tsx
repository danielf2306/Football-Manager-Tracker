import * as React from 'react';
import {
  Sheet,
  SheetTitle,
  SheetDescription,
  SheetCloseButton,
} from '@/src/components/ui/Sheet';
import { KpiTile } from '@/src/components/ui/KpiTile';
import { LabelTiny } from '@/src/components/ui/LabelTiny';
import { useToast } from '../hooks/ToastProvider';

/* ──────────────────────────────────────────────────────────────────────────
   AddMatchSheet — manual match entry without OCR.

   Lets the user record a match by typing the fields directly, for cases
   where they don't have a screenshot (e.g. retroactively adding a missed
   fixture, fixing a botched OCR pass). POSTs to
   /api/seasons/:seasonId/matches; the new match flows back through the
   regular season-stats refetch.
   ────────────────────────────────────────────────────────────────────── */

const COMMON_COMPS = [
  'Premier League',
  'Championship',
  'FA Cup',
  'EFL Cup',
  'Champions League',
  'Europa League',
  'Conference League',
  "Ligat Ha'Al",
];

export type AddMatchSheetProps = {
  open: boolean;
  seasonId: number | null;
  /** Optional list of competitions the user has already played this season —
   *  used to surface them at the top of the picker. */
  knownCompetitions?: string[];
  onClose: () => void;
  onAdded: () => void;
};

export function AddMatchSheet({
  open,
  seasonId,
  knownCompetitions,
  onClose,
  onAdded,
}: AddMatchSheetProps) {
  const [opponent, setOpponent] = React.useState('');
  const [competition, setCompetition] = React.useState('');
  const [matchDate, setMatchDate] = React.useState('');
  const [venue, setVenue] = React.useState<'home' | 'away'>('home');
  const [gf, setGf] = React.useState('');
  const [ga, setGa] = React.useState('');
  const [possession, setPossession] = React.useState('');
  const [xg, setXg] = React.useState('');
  const [oppda, setOppda] = React.useState('');
  const [shotConversion, setShotConversion] = React.useState('');
  const [stadium, setStadium] = React.useState('');
  const [opponentManager, setOpponentManager] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const { showToast } = useToast();

  React.useEffect(() => {
    if (!open) {
      setOpponent('');
      setCompetition('');
      setMatchDate('');
      setVenue('home');
      setGf('');
      setGa('');
      setPossession('');
      setXg('');
      setOppda('');
      setShotConversion('');
      setStadium('');
      setOpponentManager('');
      setError(null);
      setSaving(false);
    }
  }, [open]);

  const compOptions = React.useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const c of knownCompetitions ?? []) {
      if (c && !seen.has(c)) {
        seen.add(c);
        out.push(c);
      }
    }
    for (const c of COMMON_COMPS) {
      if (!seen.has(c)) {
        seen.add(c);
        out.push(c);
      }
    }
    return out;
  }, [knownCompetitions]);

  const canSubmit =
    seasonId !== null &&
    opponent.trim().length > 0 &&
    competition.trim().length > 0 &&
    gf.trim() !== '' &&
    ga.trim() !== '' &&
    !saving;

  const handleSubmit = async () => {
    if (!canSubmit || seasonId === null) return;
    setSaving(true);
    setError(null);
    try {
      const body: Record<string, unknown> = {
        opponent: opponent.trim(),
        competition: competition.trim(),
        venue,
        goals_for: Number(gf) || 0,
        goals_against: Number(ga) || 0,
      };
      if (matchDate.trim()) body.match_date = matchDate.trim();
      if (possession.trim()) body.possession = Number(possession);
      if (xg.trim()) body.xg = Number(xg);
      if (oppda.trim()) body.oppda = Number(oppda);
      if (shotConversion.trim()) body.shot_conversion = Number(shotConversion);
      if (stadium.trim()) body.stadium = stadium.trim();
      if (opponentManager.trim()) body.opponent_manager = opponentManager.trim();

      const res = await fetch(`/api/seasons/${seasonId}/matches`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      showToast({ tone: 'success', message: 'Match added' });
      onAdded();
      onClose();
    } catch (e: any) {
      setError(e.message || 'Add failed');
      setSaving(false);
    }
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      desktopWidth={520}
      ariaLabel="Add match manually"
      header={
        <>
          <div className="min-w-0">
            <SheetTitle>Add match</SheetTitle>
            <SheetDescription>
              Skip OCR — enter the fields by hand.
            </SheetDescription>
          </div>
          <SheetCloseButton>✕</SheetCloseButton>
        </>
      }
      footer={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="flex-1 px-3 py-2.5 rounded-md bg-[#0a0a15] border border-[#1f2030] text-sm text-[color:var(--ink-2)] hover:text-[color:var(--ink)] disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={!canSubmit}
            className="flex-1 px-3 py-2.5 rounded-md team-bg text-sm text-white font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {saving ? 'Adding…' : 'Add match'}
          </button>
        </div>
      }
    >
      <div className="p-4 space-y-4">
        <KpiTile>
          <p className="text-[10px] text-[color:var(--ink-3)] uppercase tracking-widest mb-2">
            Required
          </p>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Opponent" full>
              <input
                type="text"
                value={opponent}
                onChange={(e) => setOpponent(e.target.value)}
                placeholder="e.g. Norwich City"
                className={INPUT}
              />
            </Field>
            <Field label="Match date">
              <input
                type="date"
                value={matchDate}
                onChange={(e) => setMatchDate(e.target.value)}
                className={INPUT}
              />
            </Field>
            <Field label="Competition">
              <select
                value={competition}
                onChange={(e) => setCompetition(e.target.value)}
                className={INPUT}
              >
                <option value="">Select…</option>
                {compOptions.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Venue">
              <div className="flex gap-2">
                <VenueChip
                  label="Home"
                  active={venue === 'home'}
                  onClick={() => setVenue('home')}
                />
                <VenueChip
                  label="Away"
                  active={venue === 'away'}
                  onClick={() => setVenue('away')}
                />
              </div>
            </Field>
            <Field label="Goals for">
              <input
                type="number"
                min={0}
                value={gf}
                onChange={(e) => setGf(e.target.value)}
                className={`${INPUT} tabular-nums`}
              />
            </Field>
            <Field label="Goals against">
              <input
                type="number"
                min={0}
                value={ga}
                onChange={(e) => setGa(e.target.value)}
                className={`${INPUT} tabular-nums`}
              />
            </Field>
          </div>
        </KpiTile>

        <KpiTile>
          <p className="text-[10px] text-[color:var(--ink-3)] uppercase tracking-widest mb-2">
            Optional — advanced stats
          </p>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Possession %">
              <input
                type="number"
                step="0.1"
                min={0}
                max={100}
                value={possession}
                onChange={(e) => setPossession(e.target.value)}
                className={`${INPUT} tabular-nums`}
              />
            </Field>
            <Field label="xG">
              <input
                type="number"
                step="0.01"
                min={0}
                value={xg}
                onChange={(e) => setXg(e.target.value)}
                className={`${INPUT} tabular-nums`}
              />
            </Field>
            <Field label="OPPDA">
              <input
                type="number"
                step="0.1"
                min={0}
                value={oppda}
                onChange={(e) => setOppda(e.target.value)}
                className={`${INPUT} tabular-nums`}
              />
            </Field>
            <Field label="Shot conv. %">
              <input
                type="number"
                step="0.1"
                min={0}
                max={100}
                value={shotConversion}
                onChange={(e) => setShotConversion(e.target.value)}
                className={`${INPUT} tabular-nums`}
              />
            </Field>
            <Field label="Stadium" full>
              <input
                type="text"
                value={stadium}
                onChange={(e) => setStadium(e.target.value)}
                placeholder="e.g. Carrow Road"
                className={INPUT}
              />
            </Field>
            <Field label="Opponent manager" full>
              <input
                type="text"
                value={opponentManager}
                onChange={(e) => setOpponentManager(e.target.value)}
                placeholder="e.g. Pep Guardiola"
                className={INPUT}
              />
            </Field>
          </div>
        </KpiTile>

        {error && (
          <p className="text-xs text-[color:var(--neg)] bg-rose-500/10 border border-rose-500/30 rounded-md px-3 py-2">
            {error}
          </p>
        )}
      </div>
    </Sheet>
  );
}

const INPUT =
  'w-full bg-[#0c0c14] border border-[#1f2030] rounded-md px-3 py-2 text-sm text-[color:var(--ink)] focus:outline-none focus:border-[#2a2a3a]';

function Field({
  label,
  children,
  full = false,
}: {
  label: string;
  children: React.ReactNode;
  full?: boolean;
}) {
  return (
    <div className={`space-y-1 ${full ? 'col-span-2' : ''}`}>
      <LabelTiny>{label}</LabelTiny>
      {children}
    </div>
  );
}

function VenueChip({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={
        'flex-1 px-3 py-2 rounded-md text-xs font-bold uppercase tracking-wider border transition-colors ' +
        (active
          ? 'team-bg-soft team-text team-border'
          : 'bg-[#0a0a15] border-[#1f2030] text-[color:var(--ink-2)] hover:text-[color:var(--ink)] hover:border-[#2a2a3a]')
      }
    >
      {label}
    </button>
  );
}
