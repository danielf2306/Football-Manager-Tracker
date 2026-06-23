import * as React from 'react';
import {
  Sheet,
  SheetTitle,
  SheetDescription,
  SheetCloseButton,
} from '@/src/components/ui/Sheet';
import { LabelTiny } from '@/src/components/ui/LabelTiny';

/* ──────────────────────────────────────────────────────────────────────────
   ClubFormSheet — the form behind both "New save" (#7) and
   "Switch club" inside a save. One small sheet, parametrised by mode:

   - mode="new-save": collects save name + team name + colour, calls
     POST /api/saves (to create the save row) then POST /api/saves/:id/
     switch-club (to set the active tenure on the new save).
   - mode="switch-club": collects only team name + colour and calls
     POST /api/saves/:id/switch-club on the supplied save.

   On success we surface the new save id (for the create flow) or fire
   onUpdated (for the switch flow); SaveScope / SavesHome handle the
   navigation + cache invalidation.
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
    }
    // We deliberately don't depend on initialTeamName/Color — they only
    // matter on the initial open of a given props.mode invocation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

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
  const sub =
    mode === 'new-save'
      ? 'Give it a name and pick the club you are managing.'
      : 'Move on to a new club — the previous tenure is kept for records.';
  const submitLabel = saving
    ? 'Saving…'
    : mode === 'new-save'
      ? 'Create save'
      : 'Switch club';

  return (
    <Sheet
      open={open}
      onClose={onClose}
      desktopWidth={460}
      ariaLabel={heading}
      header={
        <>
          <div className="min-w-0">
            <SheetTitle>{heading}</SheetTitle>
            <SheetDescription>{sub}</SheetDescription>
          </div>
          <SheetCloseButton>✕</SheetCloseButton>
        </>
      }
    >
      <form
        className="p-4 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          handleSubmit();
        }}
      >
        {mode === 'new-save' && (
          <Field label="Save name">
            <input
              type="text"
              value={saveName}
              onChange={(e) => setSaveName(e.target.value)}
              placeholder="e.g. Career 3, Leicester revival"
              className="w-full bg-[#0a0a15] border border-[#1f2030] rounded-md px-3 py-2 text-sm text-[color:var(--ink)] focus:outline-none focus:border-[#2a2a3a]"
              autoFocus
            />
          </Field>
        )}

        <Field label="Club name">
          <input
            type="text"
            value={teamName}
            onChange={(e) => setTeamName(e.target.value)}
            placeholder="e.g. Leicester City"
            className="w-full bg-[#0a0a15] border border-[#1f2030] rounded-md px-3 py-2 text-sm text-[color:var(--ink)] focus:outline-none focus:border-[#2a2a3a]"
            autoFocus={mode === 'switch-club'}
          />
        </Field>

        <Field label="Club colour">
          <div className="flex items-center gap-2 flex-wrap">
            {PRESET_COLORS.map((c) => (
              <ColorSwatch
                key={c}
                color={c}
                active={c.toLowerCase() === teamColor.toLowerCase()}
                onClick={() => setTeamColor(c)}
              />
            ))}
            <label className="ml-1 flex items-center gap-1.5 text-[11px] text-[color:var(--ink-2)] cursor-pointer">
              <input
                type="color"
                value={teamColor.startsWith('#') ? teamColor : `#${teamColor}`}
                onChange={(e) => setTeamColor(e.target.value)}
                className="w-7 h-7 rounded-md border border-[#1f2030] bg-transparent cursor-pointer"
              />
              custom
            </label>
          </div>
        </Field>

        <Field label="Secondary colour · top-scorer medallion">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2 flex-wrap flex-1">
              {SECONDARY_PRESETS.map((c) => (
                <ColorSwatch
                  key={c}
                  color={c}
                  active={c.toLowerCase() === teamColor2.toLowerCase()}
                  onClick={() => setTeamColor2(c)}
                />
              ))}
              <label className="ml-1 flex items-center gap-1.5 text-[11px] text-[color:var(--ink-2)] cursor-pointer">
                <input
                  type="color"
                  value={teamColor2.startsWith('#') ? teamColor2 : `#${teamColor2}`}
                  onChange={(e) => setTeamColor2(e.target.value)}
                  className="w-7 h-7 rounded-md border border-[#1f2030] bg-transparent cursor-pointer"
                />
                custom
              </label>
            </div>
            {/* Live medallion preview (dark bg → secondary colour) */}
            <div
              aria-hidden
              className="w-10 h-10 rounded-xl grid place-items-center font-extrabold text-[15px] shrink-0"
              style={{
                background: `linear-gradient(150deg, ${teamColor2}, color-mix(in srgb, ${teamColor2} 70%, #000))`,
                color: '#0a0e14',
              }}
            >
              ★
            </div>
          </div>
        </Field>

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
            disabled={!canSubmit}
            className="flex-1 px-3 py-2.5 rounded-md text-sm text-[color:var(--ink)] font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
            style={{ background: teamColor }}
          >
            {submitLabel}
          </button>
        </div>
      </form>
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

function ColorSwatch({
  color,
  active,
  onClick,
}: {
  color: string;
  active: boolean;
  onClick: () => void;
  key?: React.Key;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Use ${color} as the club colour`}
      aria-pressed={active}
      className={
        'w-7 h-7 rounded-md border-2 transition-transform ' +
        (active ? 'scale-110 border-white' : 'border-transparent hover:scale-105')
      }
      style={{ background: color }}
    />
  );
}
