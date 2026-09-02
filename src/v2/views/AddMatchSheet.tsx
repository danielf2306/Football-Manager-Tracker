import * as React from 'react';
import {
  Sheet,
  SheetCloseButton,
} from '@/src/components/ui/Sheet';
import { Select } from '@/src/components/ui/Select';
import { useToast } from '../hooks/ToastProvider';
import '../styles/sheets.css';

/* ──────────────────────────────────────────────────────────────────────────
   AddMatchSheet — manual match entry without OCR, in the COMPACT direction.

   Fast, dense entry: grouped rows with inline segmented / stepper / GF–GA
   controls, and the result echoed as a live pill in the header. Same fields,
   state, validation and POST (/api/seasons/:seasonId/matches) as before.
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
  const [venue, setVenue] = React.useState<'home' | 'away' | 'neutral'>('home');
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

  // Live result pill from the score.
  const bothScores = gf.trim() !== '' && ga.trim() !== '';
  const gfn = Number(gf) || 0;
  const gan = Number(ga) || 0;
  const pill = !bothScores
    ? { cls: 'draft', text: 'Draft' }
    : gfn > gan
      ? { cls: 'win', text: `WIN ${gfn}–${gan}` }
      : gfn < gan
        ? { cls: 'loss', text: `LOSS ${gfn}–${gan}` }
        : { cls: 'draft', text: `DRAW ${gfn}–${gan}` };

  const stepPossession = (delta: number) =>
    setPossession(String(Math.max(0, Math.min(100, (Number(possession) || 0) + delta))));

  return (
    <Sheet
      open={open}
      onClose={onClose}
      desktopWidth={440}
      ariaLabel="Add match manually"
      header={
        <div className="bcast" style={{ padding: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, flex: 1 }}>
          <span className="bc-title">Add match</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <span className={`resultpill ${pill.cls}`}>{pill.text}</span>
            <SheetCloseButton><span className="bc-x" aria-hidden>✕</span></SheetCloseButton>
          </div>
        </div>
      }
      footer={
        <div className="bcast" style={{ padding: 0, flexDirection: 'row', gap: 10 }}>
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={saving} style={{ flex: 1 }}>
            Cancel
          </button>
          <button type="button" className="btn btn-pri" onClick={handleSubmit} disabled={!canSubmit} style={{ flex: 1.5 }}>
            {saving ? 'Adding…' : 'Add match'}
          </button>
        </div>
      }
    >
      <div className="bcast">
        {/* Required */}
        <div className="grp">
          <span className="gl">Required</span>
          <div className="list">
            <div className="li">
              <span className="k">Opponent</span>
              <span className="v grow">
                <input type="text" value={opponent} onChange={(e) => setOpponent(e.target.value)} placeholder="e.g. Norwich City" />
              </span>
            </div>
            <div className="li">
              <span className="k">Competition</span>
              <span className="v sel grow">
                <Select
                  value={competition}
                  onChange={setCompetition}
                  aria-label="Competition"
                  placeholder="Select…"
                  className="w-full"
                  options={compOptions.map((c) => ({ value: c, label: c }))}
                />
              </span>
            </div>
            <div className="li">
              <span className="k">Date</span>
              <span className="v num grow">
                <input type="date" value={matchDate} onChange={(e) => setMatchDate(e.target.value)} aria-label="Match date" />
              </span>
            </div>
            <div className="li">
              <span className="k">Venue</span>
              <div className="seg2">
                <button type="button" className={venue === 'home' ? 'on' : ''} aria-pressed={venue === 'home'} onClick={() => setVenue('home')}>Home</button>
                <button type="button" className={venue === 'away' ? 'on' : ''} aria-pressed={venue === 'away'} onClick={() => setVenue('away')}>Away</button>
                <button type="button" className={venue === 'neutral' ? 'on' : ''} aria-pressed={venue === 'neutral'} onClick={() => setVenue('neutral')}>Neutral</button>
              </div>
            </div>
            <div className="li scorerow">
              <span className="k">Score</span>
              <span className="v">
                <span className="scorebox"><input type="number" min={0} inputMode="numeric" value={gf} onChange={(e) => setGf(e.target.value)} placeholder="0" aria-label="Goals for" /></span>
                <span className="d">–</span>
                <span className="scorebox"><input type="number" min={0} inputMode="numeric" value={ga} onChange={(e) => setGa(e.target.value)} placeholder="0" aria-label="Goals against" /></span>
              </span>
            </div>
          </div>
        </div>

        {/* Advanced */}
        <div className="grp">
          <span className="gl">Advanced <span className="opt">· optional</span></span>
          <div className="list">
            <div className="li">
              <span className="k">Possession %</span>
              <div className="stepper">
                <button type="button" onClick={() => stepPossession(-1)} aria-label="Decrease possession">−</button>
                <input type="number" min={0} max={100} inputMode="numeric" value={possession} onChange={(e) => setPossession(e.target.value)} placeholder="0" aria-label="Possession" />
                <button type="button" onClick={() => stepPossession(1)} aria-label="Increase possession">+</button>
              </div>
            </div>
            <div className="li">
              <span className="k">xG</span>
              <span className="v num grow"><input type="number" step="0.01" min={0} value={xg} onChange={(e) => setXg(e.target.value)} placeholder="—" /></span>
            </div>
            <div className="li">
              <span className="k">OPPDA</span>
              <span className="v num grow"><input type="number" step="0.1" min={0} value={oppda} onChange={(e) => setOppda(e.target.value)} placeholder="—" /></span>
            </div>
            <div className="li">
              <span className="k">Shot conv. %</span>
              <span className="v num grow"><input type="number" step="0.1" min={0} max={100} value={shotConversion} onChange={(e) => setShotConversion(e.target.value)} placeholder="—" /></span>
            </div>
            <div className="li">
              <span className="k">Stadium</span>
              <span className="v grow"><input type="text" value={stadium} onChange={(e) => setStadium(e.target.value)} placeholder="Optional" /></span>
            </div>
            <div className="li">
              <span className="k">Opp. manager</span>
              <span className="v grow"><input type="text" value={opponentManager} onChange={(e) => setOpponentManager(e.target.value)} placeholder="Optional" /></span>
            </div>
          </div>
        </div>

        {error && (
          <div className="note err"><span className="i">✕</span><span>{error}</span></div>
        )}
      </div>
    </Sheet>
  );
}
