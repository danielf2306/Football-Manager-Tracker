import * as React from 'react';
import { Sheet } from '@/src/components/ui/Sheet';
import { readableForeground } from '@/src/lib/theme';
import { clubBrandHex } from '../lib/clubColor';
import '../styles/sheets.css';

/* ──────────────────────────────────────────────────────────────────────────
   ClubFormSheet — "New save" and "Switch club", in the HERO direction.

   The live club identity leads: a large crest + top-scorer medallion that
   render from the two colour rails, with clean underline fields. Same
   discriminated-union props and the same two POSTs (/api/saves →
   /api/saves/:id/switch-club). Logic, state and callbacks are unchanged.
   ────────────────────────────────────────────────────────────────────── */

export type ClubFormSheetProps =
  | {
      mode: 'new-save';
      open: boolean;
      onClose: () => void;
      onCreated: (saveId: number) => void;
    }
  | {
      mode: 'switch-club';
      open: boolean;
      saveId: number;
      currentTeamName?: string | null;
      currentTeamColor?: string | null;
      currentTeamColor2?: string | null;
      onClose: () => void;
      onUpdated: () => void;
    };

/** Default secondary colour for the top-scorer medallion (design default). */
const DEFAULT_SECONDARY = '#f5c451';

const SECONDARY_PRESETS = [
  '#f5c451', // gold
  '#c0c4cc', // silver
  '#5aa9ff', // sky
  '#34d399', // emerald
  '#f4607a', // rose
  '#ffffff', // white
  '#0a0e14', // black
  '#b45309', // bronze
];

const PRESET_COLORS = [
  '#2563eb', // blue
  '#dc2626', // red
  '#16a34a', // green
  '#f59e0b', // amber
  '#7c3aed', // violet
  '#0ea5e9', // sky
  '#ec4899', // pink
  '#0f172a', // slate
];

const eqColor = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const isLight = (c: string) => readableForeground(c) === '#0a0a15';

export function ClubFormSheet(props: ClubFormSheetProps) {
  const { mode, open, onClose } = props;
  const initialTeamName = mode === 'switch-club' ? props.currentTeamName ?? '' : '';
  const initialTeamColor =
    mode === 'switch-club' ? props.currentTeamColor ?? PRESET_COLORS[0] : PRESET_COLORS[0];
  const initialTeamColor2 =
    mode === 'switch-club' ? props.currentTeamColor2 ?? DEFAULT_SECONDARY : DEFAULT_SECONDARY;

  const [saveName, setSaveName] = React.useState('');
  const [teamName, setTeamName] = React.useState(initialTeamName);
  const [teamColor, setTeamColor] = React.useState(initialTeamColor);
  const [teamColor2, setTeamColor2] = React.useState(initialTeamColor2);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  // Track whether the user has manually touched the primary colour after
  // typing the team name — once they do, we stop auto-overwriting so a
  // manual pick isn't clobbered by another keystroke.
  const [colorTouched, setColorTouched] = React.useState(false);

  // Reset the form whenever the sheet opens fresh so a previous attempt's
  // values don't leak into the next session.
  React.useEffect(() => {
    if (open) {
      setSaveName('');
      setTeamName(initialTeamName);
      setTeamColor(initialTeamColor);
      setTeamColor2(initialTeamColor2);
      setError(null);
      setSaving(false);
      setColorTouched(false);
    }
    // We deliberately don't depend on initialTeamName/Color — they only
    // matter on the initial open of a given props.mode invocation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Auto-fill the primary colour from the club-colour registry whenever the
  // user types a recognised club name (Juventus → Juventus grey, Liverpool
  // → red, Bayern → deep red, …). Suppressed once the user manually picks
  // a colour so we don't clobber their choice on the next keystroke.
  React.useEffect(() => {
    if (colorTouched) return;
    const hex = clubBrandHex(teamName);
    if (hex && !eqColor(hex, teamColor)) setTeamColor(hex);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teamName, colorTouched]);

  const canSubmit =
    teamName.trim().length > 0 &&
    (mode === 'switch-club' || saveName.trim().length > 0) &&
    !saving;

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setError(null);
    setSaving(true);
    try {
      if (mode === 'new-save') {
        const createRes = await fetch('/api/saves', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: saveName.trim() }),
        });
        const createJson = await createRes.json().catch(() => ({}));
        if (!createRes.ok) throw new Error(createJson.error || `HTTP ${createRes.status}`);
        const newSaveId = Number(createJson.saveId);
        if (!newSaveId) throw new Error('Server did not return a save id.');

        const switchRes = await fetch(`/api/saves/${newSaveId}/switch-club`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            teamName: teamName.trim(),
            teamColor,
            teamColor2,
          }),
        });
        if (!switchRes.ok) {
          const j = await switchRes.json().catch(() => ({}));
          throw new Error(j.error || `HTTP ${switchRes.status}`);
        }
        props.onCreated(newSaveId);
      } else {
        const switchRes = await fetch(`/api/saves/${props.saveId}/switch-club`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            teamName: teamName.trim(),
            teamColor,
            teamColor2,
          }),
        });
        if (!switchRes.ok) {
          const j = await switchRes.json().catch(() => ({}));
          throw new Error(j.error || `HTTP ${switchRes.status}`);
        }
        props.onUpdated();
      }
    } catch (e: any) {
      setError(e.message || 'Failed to save');
      setSaving(false);
    }
  };

  const heading = mode === 'new-save' ? 'New save' : 'Switch club';
  const submitLabel = saving
    ? 'Saving…'
    : mode === 'new-save'
      ? 'Create save'
      : 'Switch club';

  const initials = clubInitials(teamName);

  return (
    <Sheet
      open={open}
      onClose={onClose}
      desktopWidth={460}
      ariaLabel={heading}
      footer={
        <div className="bcast" style={{ padding: 0, flexDirection: 'row', gap: 10, ['--club' as any]: teamColor }}>
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={saving} style={{ flex: 1 }}>
            Cancel
          </button>
          <button type="button" className="btn btn-club" onClick={handleSubmit} disabled={!canSubmit} style={{ flex: 1.5 }}>
            {submitLabel}
          </button>
        </div>
      }
    >
      <form
        className="bcast"
        style={{ position: 'relative', ['--club' as any]: teamColor, ['--club2' as any]: teamColor2 }}
        onSubmit={(e) => { e.preventDefault(); handleSubmit(); }}
      >
        <div className="club-glow" aria-hidden />
        <div style={{ display: 'flex', justifyContent: 'flex-end', position: 'relative', zIndex: 1 }}>
          <button type="button" className="bc-x" onClick={onClose} aria-label="Close">✕</button>
        </div>

        <div className="hero">
          <div className="crest-lg">{initials}<span className="medal" aria-hidden>★</span></div>
          <div className="htitle">{teamName.trim() || 'New club'}</div>
          <div className={'hsub' + (mode === 'new-save' ? ' neutral' : '')}>
            {mode === 'new-save' ? 'New Save' : 'Switch Club'}
          </div>
        </div>

        {mode === 'new-save' && (
          <label className="uline">
            <span className="ul">Save name</span>
            <input className="lf" value={saveName} onChange={(e) => setSaveName(e.target.value)} placeholder="e.g. Leicester revival" autoFocus />
          </label>
        )}

        <label className="uline">
          <span className="ul">Club name</span>
          <input className="lf" value={teamName} onChange={(e) => setTeamName(e.target.value)} placeholder="e.g. Leicester City" autoFocus={mode === 'switch-club'} />
        </label>

        <div className="uline">
          <span className="ul">Club colour</span>
          <div className="rail">
            {PRESET_COLORS.map((c) => (
              <Swatch
                key={c}
                color={c}
                active={eqColor(c, teamColor)}
                onClick={() => { setTeamColor(c); setColorTouched(true); }}
              />
            ))}
            <CustomSwatch
              value={teamColor}
              onChange={(c) => { setTeamColor(c); setColorTouched(true); }}
            />
          </div>
        </div>

        <div className="uline">
          <span className="ul">Top-scorer medallion</span>
          <div className="rail">
            {SECONDARY_PRESETS.map((c) => (
              <Swatch key={c} color={c} active={eqColor(c, teamColor2)} onClick={() => setTeamColor2(c)} />
            ))}
            <CustomSwatch value={teamColor2} onChange={setTeamColor2} />
          </div>
        </div>

        {mode === 'switch-club' && (
          <div className="hint" style={{ textAlign: 'center', padding: '0 8px' }}>
            Your time at the previous club stays in the records.
          </div>
        )}

        {error && (
          <div className="note err"><span className="i">✕</span><span>{error}</span></div>
        )}
      </form>
    </Sheet>
  );
}

function Swatch({ color, active, onClick }: { color: string; active: boolean; onClick: () => void; key?: React.Key }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Use ${color}`}
      aria-pressed={active}
      className={'sw' + (active ? ' on' : '') + (isLight(color) ? ' light' : '')}
      style={{ background: color }}
    />
  );
}

function CustomSwatch({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <label className="sw custom" aria-label="Custom colour">
      +
      <input type="color" value={value.startsWith('#') ? value : `#${value}`} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

function clubInitials(name: string): string {
  const n = name.trim();
  if (!n) return '?';
  const words = n.split(/\s+/).filter(Boolean);
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
  return words.map((w) => w[0]).join('').slice(0, 3).toUpperCase();
}
