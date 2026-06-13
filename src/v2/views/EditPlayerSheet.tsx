import * as React from 'react';
import {
  Sheet,
  SheetTitle,
  SheetDescription,
  SheetCloseButton,
} from '@/src/components/ui/Sheet';
import { ConfirmDialog } from '@/src/components/ui/ConfirmDialog';
import { KpiTile } from '@/src/components/ui/KpiTile';
import { LabelTiny } from '@/src/components/ui/LabelTiny';
import { useToast } from '../hooks/ToastProvider';

/* ──────────────────────────────────────────────────────────────────────────
   EditPlayerSheet — one sheet, four player-level actions:

     #11 Rename (with merge if the target name already exists)
     #12 Position + secondary positions
     #13 Retire / restore
     #14 Reset this season's goals/assists

   Opened from the PlayerProfileSheet header (✎). On rename conflict the
   server returns 409 with both players' stats — we surface a follow-up
   dialog that lets the user pick which side keeps the name, then re-POST
   with mergeInto: 'current' | 'existing'.
   ────────────────────────────────────────────────────────────────────── */

const POSITIONS = [
  'GK',
  'CB',
  'LB',
  'RB',
  'LWB',
  'RWB',
  'CDM',
  'CM',
  'CAM',
  'LM',
  'RM',
  'LW',
  'RW',
  'CF',
  'ST',
] as const;

export type EditablePlayer = {
  id: number;
  name: string;
  position: string | null;
  secondary_positions: string | null;
  retired: number;
  is_youth?: number;
  birth_date: string | null;
  shirt_number: number | null;
};

export type EditPlayerSheetProps = {
  open: boolean;
  player: EditablePlayer | null;
  /** Active season — required for the "Reset this season" action. */
  activeSeasonId: number | null;
  activeSeasonName: string | null;
  onClose: () => void;
  /** Fires when name/position/secondaries/retired/merged. Parent should
   *  refetch stats + close downstream sheets if the player was merged. */
  onUpdated: (result: {
    merged?: boolean;
    /** Final player id (target of merge, or original id for non-merge updates). */
    targetId?: number;
    /** New canonical name after the update — drives the parent's sheet title. */
    name: string;
  }) => void;
};

type PlayerStats = {
  matches: number;
  goals: number;
  assists: number;
  avg_rating: number | null;
};

type ConflictState = {
  message: string;
  attemptedName: string;
  currentPlayer: { id: number; name: string; position: string | null; stats: PlayerStats };
  existingPlayer: { id: number; name: string; position: string | null; stats: PlayerStats };
};

export function EditPlayerSheet({
  open,
  player,
  activeSeasonId,
  activeSeasonName,
  onClose,
  onUpdated,
}: EditPlayerSheetProps) {
  const [name, setName] = React.useState('');
  const [position, setPosition] = React.useState('');
  const [secondaries, setSecondaries] = React.useState<string[]>([]);
  const [retired, setRetired] = React.useState(false);
  const [isYouth, setIsYouth] = React.useState(false);
  const [birthDate, setBirthDate] = React.useState('');
  const [shirtNumber, setShirtNumber] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [conflict, setConflict] = React.useState<ConflictState | null>(null);
  const [resetGoalsOpen, setResetGoalsOpen] = React.useState(false);
  const [resetAssistsOpen, setResetAssistsOpen] = React.useState(false);
  const [resetting, setResetting] = React.useState(false);
  const { showToast } = useToast();

  // Reset the form whenever a new player flows in (or the sheet re-opens).
  React.useEffect(() => {
    if (open && player) {
      setName(player.name);
      setPosition(player.position ?? '');
      setSecondaries(
        (player.secondary_positions ?? '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      );
      setRetired(player.retired === 1);
      setIsYouth(player.is_youth === 1);
      setBirthDate(player.birth_date ?? '');
      setShirtNumber(player.shirt_number != null ? String(player.shirt_number) : '');
      setError(null);
      setConflict(null);
      setSaving(false);
    }
  }, [open, player]);

  const toggleSecondary = (pos: string) => {
    setSecondaries((prev) =>
      prev.includes(pos) ? prev.filter((p) => p !== pos) : [...prev, pos],
    );
  };

  const submit = async (mergeInto?: 'current' | 'existing') => {
    if (!player || saving) return;
    setSaving(true);
    setError(null);
    try {
      const body: Record<string, unknown> = {
        name: name.trim(),
        position: position || null,
        secondary_positions:
          secondaries.length > 0 ? secondaries.join(',') : null,
        retired: retired ? 1 : 0,
        is_youth: isYouth ? 1 : 0,
        birth_date: birthDate.trim() || null,
        shirt_number: shirtNumber.trim() ? Number(shirtNumber) : null,
      };
      if (mergeInto) body.mergeInto = mergeInto;
      const res = await fetch(`/api/players/${player.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (res.status === 409) {
        const json = (await res.json()) as ConflictState & { error: string };
        setConflict({
          message: json.message,
          attemptedName: name.trim(),
          currentPlayer: json.currentPlayer,
          existingPlayer: json.existingPlayer,
        });
        setSaving(false);
        return;
      }
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || `HTTP ${res.status}`);
      }
      const json = await res.json().catch(() => ({} as any));
      onUpdated({
        merged: !!json.merged,
        targetId: json.targetId ?? player.id,
        name: name.trim(),
      });
      showToast({
        tone: 'success',
        message: json.merged ? 'Player merged' : 'Player updated',
      });
      onClose();
    } catch (e: any) {
      setError(e.message || 'Update failed');
      setSaving(false);
    }
  };

  const confirmReset = async (kind: 'goals' | 'assists') => {
    if (!player || activeSeasonId == null || resetting) return;
    setResetting(true);
    try {
      const res = await fetch(
        `/api/seasons/${activeSeasonId}/players/${player.id}/reset`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            resetGoals: kind === 'goals',
            resetAssists: kind === 'assists',
          }),
        },
      );
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || `HTTP ${res.status}`);
      }
      onUpdated({ targetId: player.id, name: name.trim() || player.name });
      showToast({
        tone: 'success',
        message: kind === 'goals' ? 'Goals reset' : 'Assists reset',
      });
      if (kind === 'goals') setResetGoalsOpen(false);
      else setResetAssistsOpen(false);
    } catch (e: any) {
      showToast({ tone: 'error', message: e.message || 'Reset failed' });
    } finally {
      setResetting(false);
    }
  };

  return (
    <>
      <Sheet
        open={open}
        onClose={onClose}
        desktopWidth={460}
        ariaLabel="Edit player"
        header={
          player && (
            <>
              <div className="min-w-0">
                <SheetTitle>Edit player</SheetTitle>
                <SheetDescription>{player.name}</SheetDescription>
              </div>
              <SheetCloseButton>✕</SheetCloseButton>
            </>
          )
        }
        footer={
          player && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={saving}
                className="flex-1 px-3 py-2.5 rounded-md bg-[#0a0a15] border border-[#1f2030] text-sm text-gray-300 hover:text-white disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => submit()}
                disabled={saving || !name.trim()}
                className="flex-1 px-3 py-2.5 rounded-md team-bg text-sm text-white font-semibold disabled:opacity-50"
              >
                {saving ? 'Saving…' : 'Save'}
              </button>
            </div>
          )
        }
      >
        {player && (
          <div className="p-4 space-y-4">
            <section className="space-y-1.5">
              <LabelTiny>Name</LabelTiny>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full bg-[#0c0c14] border border-[#1f2030] rounded-md px-3 py-2 text-sm text-white focus:outline-none focus:border-[#2a2a3a]"
              />
              <p className="text-[10px] text-gray-500">
                Renaming to an existing player name asks you to merge.
              </p>
            </section>

            <section className="space-y-1.5">
              <LabelTiny>Primary position</LabelTiny>
              <div className="flex flex-wrap gap-1.5">
                {POSITIONS.map((p) => (
                  <PositionChip
                    key={p}
                    label={p}
                    active={position === p}
                    onClick={() =>
                      setPosition((curr) => (curr === p ? '' : p))
                    }
                  />
                ))}
              </div>
            </section>

            <section className="space-y-1.5">
              <LabelTiny>Secondary positions</LabelTiny>
              <div className="flex flex-wrap gap-1.5">
                {POSITIONS.filter((p) => p !== position).map((p) => (
                  <PositionChip
                    key={p}
                    label={p}
                    active={secondaries.includes(p)}
                    onClick={() => toggleSecondary(p)}
                  />
                ))}
              </div>
              <p className="text-[10px] text-gray-500">
                Pick any roles the player can fill alongside the primary.
              </p>
            </section>

            <section className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <LabelTiny>Shirt #</LabelTiny>
                <input
                  type="number"
                  min={0}
                  max={99}
                  value={shirtNumber}
                  onChange={(e) => setShirtNumber(e.target.value)}
                  placeholder="—"
                  className="w-full bg-[#0c0c14] border border-[#1f2030] rounded-md px-3 py-2 text-sm text-white tabular-nums focus:outline-none focus:border-[#2a2a3a]"
                />
                <p className="text-[10px] text-gray-500">
                  Propagates to every Hall-of-Fame row for this player.
                </p>
              </div>
              <div className="space-y-1.5">
                <LabelTiny>Birth date</LabelTiny>
                <input
                  type="date"
                  value={birthDate}
                  onChange={(e) => setBirthDate(e.target.value)}
                  className="w-full bg-[#0c0c14] border border-[#1f2030] rounded-md px-3 py-2 text-sm text-white focus:outline-none focus:border-[#2a2a3a]"
                />
                <p className="text-[10px] text-gray-500">
                  Powers the Age records on the Records tab.
                </p>
              </div>
            </section>

            <section>
              <label className="flex items-center justify-between gap-3 bg-[#0c0c14] border border-[#1f2030] rounded-md px-3 py-2.5 cursor-pointer">
                <div>
                  <p className="text-sm text-white font-semibold">
                    Retired
                  </p>
                  <p className="text-[11px] text-gray-500">
                    Hides the player from active squad views but keeps every
                    historical stat intact.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={retired}
                  onChange={(e) => setRetired(e.target.checked)}
                  className="w-4 h-4 accent-current"
                />
              </label>
            </section>

            <section>
              <label className="flex items-center justify-between gap-3 bg-[#0c0c14] border border-[#1f2030] rounded-md px-3 py-2.5 cursor-pointer">
                <div>
                  <p className="text-sm text-white font-semibold">Youth product</p>
                  <p className="text-[11px] text-gray-500">
                    Academy graduate — exempt from the "missing transfer history"
                    alert.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={isYouth}
                  onChange={(e) => setIsYouth(e.target.checked)}
                  className="w-4 h-4 accent-current"
                />
              </label>
            </section>

            {activeSeasonId != null && (
              <section className="space-y-2">
                <LabelTiny>Reset {activeSeasonName ?? 'season'} stats</LabelTiny>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setResetGoalsOpen(true)}
                    disabled={resetting}
                    className="px-3 py-2 rounded-md bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 hover:bg-rose-500/15 disabled:opacity-50"
                  >
                    Reset goals
                  </button>
                  <button
                    type="button"
                    onClick={() => setResetAssistsOpen(true)}
                    disabled={resetting}
                    className="px-3 py-2 rounded-md bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 hover:bg-rose-500/15 disabled:opacity-50"
                  >
                    Reset assists
                  </button>
                </div>
                <p className="text-[10px] text-gray-500">
                  Wipes the player's contribution to this season only. Career
                  totals from other seasons stay intact.
                </p>
              </section>
            )}

            {error && (
              <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/30 rounded-md px-3 py-2">
                {error}
              </p>
            )}
          </div>
        )}
      </Sheet>

      <ConfirmDialog
        open={resetGoalsOpen}
        onClose={() => setResetGoalsOpen(false)}
        onConfirm={() => confirmReset('goals')}
        tone="destructive"
        icon="⚽"
        title={`Reset ${player?.name ?? 'player'}'s goals?`}
        description={`Every goal this player scored in ${activeSeasonName ?? 'the active season'} is wiped, and the affected matches' goals-for totals are recalculated. Cannot be undone.`}
        confirmLabel={resetting ? 'Resetting…' : 'Reset goals'}
      />

      <ConfirmDialog
        open={resetAssistsOpen}
        onClose={() => setResetAssistsOpen(false)}
        onConfirm={() => confirmReset('assists')}
        tone="destructive"
        icon="🎯"
        title={`Reset ${player?.name ?? 'player'}'s assists?`}
        description={`Every assist this player recorded in ${activeSeasonName ?? 'the active season'} is wiped. Cannot be undone.`}
        confirmLabel={resetting ? 'Resetting…' : 'Reset assists'}
      />

      {conflict && (
        <MergeConflictDialog
          conflict={conflict}
          saving={saving}
          onCancel={() => setConflict(null)}
          onPickCurrent={() => submit('current')}
          onPickExisting={() => submit('existing')}
        />
      )}
    </>
  );
}

function PositionChip({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  // Project ships without @types/react so the JSX `key` prop leaks into
  // implicit prop types unless we declare it.
  key?: React.Key;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={
        'px-2.5 py-1 rounded-md text-[11px] font-bold uppercase tracking-wider border transition-colors ' +
        (active
          ? 'team-bg-soft team-text team-border'
          : 'bg-[#0a0a15] border-[#1f2030] text-gray-400 hover:text-white hover:border-[#2a2a3a]')
      }
    >
      {label}
    </button>
  );
}

function MergeConflictDialog({
  conflict,
  saving,
  onCancel,
  onPickCurrent,
  onPickExisting,
}: {
  conflict: ConflictState;
  saving: boolean;
  onCancel: () => void;
  onPickCurrent: () => void;
  onPickExisting: () => void;
}) {
  return (
    <div
      role="dialog"
      aria-label="Merge players"
      className="fixed inset-0 z-[70] flex items-end md:items-center md:justify-center bg-black/70 backdrop-blur-sm"
    >
      <div className="w-full md:max-w-md bg-[#0c0c14] border-t md:border md:rounded-2xl border-[#1f2030] p-4 md:p-5 md:m-4 space-y-3">
        <div>
          <p className="text-base font-bold text-white">Merge players?</p>
          <p className="text-[11px] text-gray-500 mt-1">{conflict.message}</p>
        </div>

        <div className="grid grid-cols-1 gap-2">
          <ConflictOption
            label={`Keep this player's stats as "${conflict.attemptedName}"`}
            sub="Existing player will be deleted, their stats merged into the current player."
            player={conflict.currentPlayer}
            disabled={saving}
            onClick={onPickCurrent}
          />
          <ConflictOption
            label={`Merge into the existing "${conflict.existingPlayer.name}"`}
            sub="Current player is deleted, their stats merged into the existing player."
            player={conflict.existingPlayer}
            disabled={saving}
            onClick={onPickExisting}
          />
        </div>

        <button
          type="button"
          onClick={onCancel}
          disabled={saving}
          className="w-full px-3 py-2.5 rounded-md bg-[#0a0a15] border border-[#1f2030] text-sm text-gray-300 hover:text-white disabled:opacity-50"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

function ConflictOption({
  label,
  sub,
  player,
  disabled,
  onClick,
}: {
  label: string;
  sub: string;
  player: { name: string; position: string | null; stats: PlayerStats };
  disabled: boolean;
  onClick: () => void;
}) {
  const { stats } = player;
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="text-left bg-[#0a0a15] border border-[#1f2030] hover:border-[#2a2a3a] rounded-md p-3 disabled:opacity-50"
    >
      <p className="text-sm font-semibold text-white">{label}</p>
      <p className="text-[11px] text-gray-500 mt-0.5">{sub}</p>
      <div className="mt-2 grid grid-cols-4 gap-2 text-center">
        <Stat label="Apps" value={Number(stats.matches) || 0} />
        <Stat label="Goals" value={Number(stats.goals) || 0} />
        <Stat label="Assists" value={Number(stats.assists) || 0} />
        <Stat
          label="Rating"
          value={stats.avg_rating != null ? Number(stats.avg_rating).toFixed(2) : '–'}
        />
      </div>
    </button>
  );
}

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <KpiTile className="!p-2 text-center">
      <p className="text-[9px] uppercase tracking-widest text-gray-500">{label}</p>
      <p className="text-sm font-bold text-white tabular-nums mt-0.5">{value}</p>
    </KpiTile>
  );
}
