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
import { Toggle } from '../components/Toggle';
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
  /** Real-world Hall-of-Fame totals (added on top of FM stats). */
  realWorld?: { goals: number; assists: number; apps: number };
  is_legend?: number;
  legend_entry_id?: number | null;
  alerts_muted?: number;
};

export type EditPlayerSheetProps = {
  open: boolean;
  player: EditablePlayer | null;
  /** Active save — scopes the transfer ledger to this save. */
  saveId: number;
  /** Active club — when set, the Hall-of-Fame editing block (real-world
   *  goals/assists/apps + legend) is shown and written to this team. */
  teamName?: string | null;
  /** Active season — required for the "Reset this season" action. */
  activeSeasonId: number | null;
  activeSeasonName: string | null;
  onClose: () => void;
  /** Fires when name/position/secondaries/retired/merged. Parent should
   *  refetch stats + close downstream sheets if the player was merged. */
  onUpdated: (result: {
    merged?: boolean;
    /** The player was permanently deleted — parents should close any
     *  downstream sheet pointing at them. */
    deleted?: boolean;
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

type Transfer = {
  id: number;
  transfer_type: string;
  club: string | null;
  fee: string | null;
  season_display: string | null;
  season_label: string | null;
};

type SplitMatch = {
  match_id: number;
  match_date: string | null;
  opponent: string;
  competition: string;
  season_name: string;
  goals: number;
  assists: number;
  rating: number | null;
};

const TRANSFER_TYPES = [
  'Bought',
  'Free',
  'Loan',
  'Youth',
  'Returned',
  'Sold',
  'Released',
  'Loan Out',
  'Retired',
] as const;
const ARRIVAL_TYPES = ['Bought', 'Free', 'Loan', 'Youth', 'Returned'];
// Transfer types that never carry a fee — the fee input is hidden for these
// (mirrors V9). Everything else (Bought / Loan / Sold / Loan Out) gets the
// amount + K/M unit picker.
const NO_FEE_TYPES = ['Free', 'Youth', 'Released', 'Retired', 'Returned'];

// Birth date is typed as DD/MM/YYYY (slashes auto-inserted) but stored as ISO
// YYYY-MM-DD, so convert at the edges.
function isoToDisplay(iso: string | null | undefined): string {
  if (!iso) return '';
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}
function displayToIso(display: string): string {
  const m = display.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
}
function maskBirthDate(raw: string): string {
  const d = raw.replace(/\D/g, '').slice(0, 8); // DDMMYYYY
  if (d.length <= 2) return d;
  if (d.length <= 4) return `${d.slice(0, 2)}/${d.slice(2)}`;
  return `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}`;
}

export function EditPlayerSheet({
  open,
  player,
  saveId,
  teamName = null,
  activeSeasonId,
  activeSeasonName,
  onClose,
  onUpdated,
}: EditPlayerSheetProps) {
  const [name, setName] = React.useState('');
  const [position, setPosition] = React.useState('');
  const [secondaries, setSecondaries] = React.useState<string[]>([]);
  const [retired, setRetired] = React.useState(false);
  // Hall-of-Fame real-world totals + legend (only used when teamName is set).
  const [rwGoals, setRwGoals] = React.useState('');
  const [rwAssists, setRwAssists] = React.useState('');
  const [rwApps, setRwApps] = React.useState('');
  const [isLegend, setIsLegend] = React.useState(false);
  const [alertsMuted, setAlertsMuted] = React.useState(false);
  const [isYouth, setIsYouth] = React.useState(false);
  const [birthDate, setBirthDate] = React.useState('');
  const [shirtNumber, setShirtNumber] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [conflict, setConflict] = React.useState<ConflictState | null>(null);
  const [resetGoalsOpen, setResetGoalsOpen] = React.useState(false);
  const [resetAssistsOpen, setResetAssistsOpen] = React.useState(false);
  const [resetting, setResetting] = React.useState(false);
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [deleting, setDeleting] = React.useState(false);
  // Transfer ledger
  const [transfers, setTransfers] = React.useState<Transfer[]>([]);
  const [knownClubs, setKnownClubs] = React.useState<string[]>([]);
  const [newType, setNewType] = React.useState<string>('Bought');
  const [newClub, setNewClub] = React.useState('');
  // Fee is entered as a plain amount + a K/M unit (like V9); the two combine
  // into the stored "€<amt><unit>" string on save.
  const [newFeeAmt, setNewFeeAmt] = React.useState('');
  const [newFeeUnit, setNewFeeUnit] = React.useState<'K' | 'M'>('M');
  const [newSeason, setNewSeason] = React.useState('');
  const [savingTransfer, setSavingTransfer] = React.useState(false);
  // Split player
  const [splitOpen, setSplitOpen] = React.useState(false);
  const [splitName, setSplitName] = React.useState('');
  const [splitMatches, setSplitMatches] = React.useState<SplitMatch[]>([]);
  const [matchesLoading, setMatchesLoading] = React.useState(false);
  const [selectedMatches, setSelectedMatches] = React.useState<Set<number>>(new Set());
  const [splitting, setSplitting] = React.useState(false);
  const { showToast } = useToast();

  const loadMatches = React.useCallback(async () => {
    if (!player) return;
    setMatchesLoading(true);
    try {
      const res = await fetch(
        `/api/players/${encodeURIComponent(player.name)}/matches?saveId=${saveId}`,
      );
      const json = await res.json().catch(() => ({}));
      setSplitMatches(Array.isArray(json.matches) ? json.matches : []);
    } catch {
      setSplitMatches([]);
    } finally {
      setMatchesLoading(false);
    }
  }, [player, saveId]);

  const toggleMatch = (id: number) =>
    setSelectedMatches((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const handleSplit = async () => {
    if (!player || splitting) return;
    const newName = splitName.trim();
    if (!newName) { setError('Enter a name for the new player.'); return; }
    if (selectedMatches.size === 0) { setError('Select at least one match to move.'); return; }
    setSplitting(true);
    setError(null);
    try {
      const res = await fetch('/api/player-split', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          originalPlayerName: player.name,
          newPlayerName: newName,
          matchIdsToMove: [...selectedMatches],
        }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || `HTTP ${res.status}`);
      }
      showToast({
        tone: 'success',
        message: `Moved ${selectedMatches.size} ${selectedMatches.size === 1 ? 'match' : 'matches'} to ${newName}`,
      });
      onUpdated({ targetId: player.id, name: player.name });
      onClose();
    } catch (e: any) {
      setError(e.message || 'Split failed');
    } finally {
      setSplitting(false);
    }
  };

  const loadTransfers = React.useCallback(async () => {
    if (!player) return;
    try {
      const res = await fetch(
        `/api/players/${player.id}/transfers?save_id=${saveId}`,
      );
      const json = await res.json().catch(() => ({}));
      setTransfers(Array.isArray(json.transfers) ? json.transfers : []);
    } catch {
      setTransfers([]);
    }
  }, [player, saveId]);

  const addTransfer = async () => {
    if (!player || savingTransfer || !newType) return;
    setSavingTransfer(true);
    try {
      const res = await fetch(`/api/players/${player.id}/transfers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transfer_type: newType,
          club: newClub.trim() || null,
          fee:
            !NO_FEE_TYPES.includes(newType) && newFeeAmt.trim()
              ? `€${newFeeAmt.trim()}${newFeeUnit}`
              : null,
          season_label: newSeason.trim() || null,
          save_id: saveId,
        }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || `HTTP ${res.status}`);
      }
      setNewClub('');
      setNewFeeAmt('');
      setNewSeason('');
      await loadTransfers();
      showToast({ tone: 'success', message: 'Transfer added' });
    } catch (e: any) {
      showToast({ tone: 'error', message: e.message || 'Add failed' });
    } finally {
      setSavingTransfer(false);
    }
  };

  const removeTransfer = async (id: number) => {
    try {
      const res = await fetch(`/api/player-transfers/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await loadTransfers();
    } catch (e: any) {
      showToast({ tone: 'error', message: e.message || 'Delete failed' });
    }
  };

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
      setBirthDate(isoToDisplay(player.birth_date));
      setShirtNumber(player.shirt_number != null ? String(player.shirt_number) : '');
      setRwGoals(player.realWorld && player.realWorld.goals > 0 ? String(player.realWorld.goals) : '');
      setRwAssists(player.realWorld && player.realWorld.assists > 0 ? String(player.realWorld.assists) : '');
      setRwApps(player.realWorld && player.realWorld.apps > 0 ? String(player.realWorld.apps) : '');
      setIsLegend(player.is_legend === 1);
      setAlertsMuted(player.alerts_muted === 1);
      setError(null);
      setConflict(null);
      setSaving(false);
      // Transfer ledger
      setNewType('Bought');
      setNewClub('');
      setNewFeeAmt('');
      setNewFeeUnit('M');
      setNewSeason(activeSeasonName ?? '');
      // Split player
      setSplitOpen(false);
      setSplitName('');
      setSplitMatches([]);
      setSelectedMatches(new Set());
      setSplitting(false);
      loadTransfers();
      fetch('/api/known-clubs')
        .then((r) => r.json())
        .then((rows) =>
          setKnownClubs(
            Array.isArray(rows)
              ? rows.map((c: any) => c.name).filter(Boolean)
              : [],
          ),
        )
        .catch(() => setKnownClubs([]));
    }
  }, [open, player, activeSeasonName, loadTransfers]);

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
        alerts_muted: alertsMuted ? 1 : 0,
        birth_date: displayToIso(birthDate.trim()) || null,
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

      // Hall-of-Fame real-world stats + legend (only in a club context). Only
      // touch a category when it's non-zero now or was non-zero before, so
      // editing an ordinary squad player never seeds empty HoF rows.
      if (teamName) {
        const finalName = name.trim() || player.name;
        const shirt = shirtNumber.trim() ? Number(shirtNumber) : null;
        const stats: Array<[string, number, number]> = [
          ['top_scorer', Number(rwGoals) || 0, player.realWorld?.goals ?? 0],
          ['top_assister', Number(rwAssists) || 0, player.realWorld?.assists ?? 0],
          ['most_appearances', Number(rwApps) || 0, player.realWorld?.apps ?? 0],
        ];
        for (const [category, val, initial] of stats) {
          if (val > 0 || initial > 0) {
            await fetch(`/api/hall-of-fame/${encodeURIComponent(teamName)}`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                category, playerName: finalName, value: finalName,
                numericValue: val, detail: null, shirtNumber: shirt, isFromFm: false,
              }),
            }).catch(() => {});
          }
        }
        const wasLegend = player.is_legend === 1;
        if (isLegend && !wasLegend) {
          await fetch(`/api/hall-of-fame/${encodeURIComponent(teamName)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              category: 'legend', playerName: finalName, value: 'Club Legend',
              numericValue: 0, detail: null, shirtNumber: shirt, isFromFm: false,
            }),
          }).catch(() => {});
        } else if (!isLegend && wasLegend && player.legend_entry_id != null) {
          await fetch(`/api/hall-of-fame/${player.legend_entry_id}`, { method: 'DELETE' }).catch(() => {});
        }
      }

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

  const confirmDelete = async () => {
    if (!player || deleting) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/players/${player.id}`, { method: 'DELETE' });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || `HTTP ${res.status}`);
      }
      showToast({ tone: 'success', message: `${player.name} deleted` });
      setDeleteOpen(false);
      onUpdated({ deleted: true, targetId: player.id, name: player.name });
      onClose();
    } catch (e: any) {
      showToast({ tone: 'error', message: e.message || 'Delete failed' });
    } finally {
      setDeleting(false);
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
                className="flex-1 px-3 py-2.5 rounded-md bg-[#0a0a15] border border-[#1f2030] text-sm text-[color:var(--ink-2)] hover:text-[color:var(--ink)] disabled:opacity-50"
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
                className="w-full bg-[#0c0c14] border border-[#1f2030] rounded-md px-3 py-2 text-sm text-[color:var(--ink)] focus:outline-none focus:border-[#2a2a3a]"
              />
              <p className="text-[10px] text-[color:var(--ink-3)]">
                Renaming to an existing player name asks you to merge.
              </p>
            </section>

            {teamName && (
              <section className="space-y-2 rounded-xl border border-[#1f2030] bg-[#0c0c14] p-3">
                <LabelTiny>Real-world stats</LabelTiny>
                <p className="text-[10px] text-[color:var(--ink-3)] -mt-1">
                  Historical totals for a past player or a squad player — added
                  on top of this save's FM stats.
                </p>
                <div className="grid grid-cols-3 gap-2">
                  <div className="space-y-1.5">
                    <p className="text-[10px] uppercase tracking-widest text-[color:var(--ink-3)] font-semibold">Goals</p>
                    <input
                      type="number"
                      min={0}
                      value={rwGoals}
                      onChange={(e) => setRwGoals(e.target.value)}
                      placeholder="0"
                      className="w-full bg-[#0a0a15] border border-[#1f2030] rounded-md px-3 py-2 text-sm text-[color:var(--ink)] tabular-nums focus:outline-none focus:border-[#2a2a3a]"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <p className="text-[10px] uppercase tracking-widest text-[color:var(--ink-3)] font-semibold">Assists</p>
                    <input
                      type="number"
                      min={0}
                      value={rwAssists}
                      onChange={(e) => setRwAssists(e.target.value)}
                      placeholder="0"
                      className="w-full bg-[#0a0a15] border border-[#1f2030] rounded-md px-3 py-2 text-sm text-[color:var(--ink)] tabular-nums focus:outline-none focus:border-[#2a2a3a]"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <p className="text-[10px] uppercase tracking-widest text-[color:var(--ink-3)] font-semibold">Apps</p>
                    <input
                      type="number"
                      min={0}
                      value={rwApps}
                      onChange={(e) => setRwApps(e.target.value)}
                      placeholder="0"
                      className="w-full bg-[#0a0a15] border border-[#1f2030] rounded-md px-3 py-2 text-sm text-[color:var(--ink)] tabular-nums focus:outline-none focus:border-[#2a2a3a]"
                    />
                  </div>
                </div>
                <label className="flex items-center justify-between gap-3 bg-[#0a0a15] border border-[#1f2030] rounded-md px-3 py-2.5 cursor-pointer">
                  <div>
                    <p className="text-sm text-[color:var(--ink)] font-semibold">⭐ Club legend</p>
                    <p className="text-[11px] text-[color:var(--ink-3)]">Show in the club's legends showcase.</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={isLegend}
                    onChange={(e) => setIsLegend(e.target.checked)}
                    className="w-4 h-4 accent-current"
                  />
                </label>
              </section>
            )}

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
              <p className="text-[10px] text-[color:var(--ink-3)]">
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
                  className="w-full bg-[#0c0c14] border border-[#1f2030] rounded-md px-3 py-2 text-sm text-[color:var(--ink)] tabular-nums focus:outline-none focus:border-[#2a2a3a]"
                />
                <p className="text-[10px] text-[color:var(--ink-3)]">
                  Propagates to every Hall-of-Fame row for this player. Use 0
                  for a player with no number.
                </p>
              </div>
              <div className="space-y-1.5">
                <LabelTiny>Birth date</LabelTiny>
                <input
                  type="text"
                  inputMode="numeric"
                  placeholder="DD/MM/YYYY"
                  maxLength={10}
                  value={birthDate}
                  onChange={(e) => setBirthDate(maskBirthDate(e.target.value))}
                  className="w-full bg-[#0c0c14] border border-[#1f2030] rounded-md px-3 py-2 text-sm text-[color:var(--ink)] tabular-nums focus:outline-none focus:border-[#2a2a3a]"
                />
                <p className="text-[10px] text-[color:var(--ink-3)]">
                  Format DD/MM/YYYY — powers the Age records on the Records tab.
                </p>
              </div>
            </section>

            <section>
              <label className="flex items-center justify-between gap-3 bg-[#0c0c14] border border-[#1f2030] rounded-md px-3 py-2.5 cursor-pointer">
                <div>
                  <p className="text-sm text-[color:var(--ink)] font-semibold">
                    Retired
                  </p>
                  <p className="text-[11px] text-[color:var(--ink-3)]">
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
                  <p className="text-sm text-[color:var(--ink)] font-semibold">Youth product</p>
                  <p className="text-[11px] text-[color:var(--ink-3)]">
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

            <section>
              <div className="flex items-center justify-between gap-3 bg-[#0c0c14] border border-[#1f2030] rounded-md px-3 py-2.5">
                <div>
                  <p className="text-sm text-[color:var(--ink)] font-semibold">Show in data alerts</p>
                  <p className="text-[11px] text-[color:var(--ink-3)]">
                    Turn off for a past / Hall-of-Fame player that can't have a
                    full profile, so they stop flagging the missing-data badge.
                  </p>
                </div>
                <Toggle
                  checked={!alertsMuted}
                  onChange={(next) => setAlertsMuted(!next)}
                  ariaLabel="Show in data alerts"
                />
              </div>
            </section>

            <section className="space-y-2">
              <LabelTiny>Transfers</LabelTiny>
              {transfers.length > 0 && (
                <ul className="rounded-md border border-[#1f2030] overflow-hidden divide-y divide-[#1f2030]">
                  {transfers.map((t) => {
                    const arrival = ARRIVAL_TYPES.includes(t.transfer_type);
                    return (
                      <li
                        key={t.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 bg-[#0a0a15]"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={
                              'text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded shrink-0 ' +
                              (arrival
                                ? 'bg-emerald-500/15 text-[color:var(--pos)]'
                                : 'bg-rose-500/15 text-[color:var(--neg)]')
                            }
                          >
                            {t.transfer_type}
                          </span>
                          <span className="text-xs text-[color:var(--ink-2)] truncate">
                            {t.club || '—'}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {t.fee && (
                            <span className="text-[11px] text-[color:var(--ink-2)]">{t.fee}</span>
                          )}
                          {(t.season_display || t.season_label) && (
                            <span className="text-[10px] text-[color:var(--ink-4)]">
                              {t.season_display || t.season_label}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => removeTransfer(t.id)}
                            aria-label="Remove transfer"
                            className="text-[color:var(--ink-4)] hover:text-[color:var(--neg)] text-sm leading-none px-1"
                          >
                            ✕
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}

              {/* Add transfer */}
              <div className="rounded-md border border-[#1f2030] bg-[#0c0c14] p-2.5 space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={newType}
                    onChange={(e) => setNewType(e.target.value)}
                    className="bg-[#0a0a15] border border-[#1f2030] rounded-md px-2 py-2 text-xs text-[color:var(--ink)] focus:outline-none focus:border-[#2a2a3a]"
                  >
                    {TRANSFER_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={newSeason}
                    onChange={(e) => setNewSeason(e.target.value)}
                    placeholder="Season (e.g. 2024/25)"
                    className="bg-[#0a0a15] border border-[#1f2030] rounded-md px-2 py-2 text-xs text-[color:var(--ink)] focus:outline-none focus:border-[#2a2a3a]"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    list="known-clubs"
                    value={newClub}
                    onChange={(e) => setNewClub(e.target.value)}
                    placeholder="Club"
                    className="bg-[#0a0a15] border border-[#1f2030] rounded-md px-2 py-2 text-xs text-[color:var(--ink)] focus:outline-none focus:border-[#2a2a3a]"
                  />
                  {!NO_FEE_TYPES.includes(newType) ? (
                    <div className="flex gap-1">
                      <span className="flex items-center px-1 text-xs text-[color:var(--ink-2)]">
                        €
                      </span>
                      <input
                        type="number"
                        inputMode="decimal"
                        value={newFeeAmt}
                        onChange={(e) => setNewFeeAmt(e.target.value)}
                        placeholder="0"
                        className="min-w-0 flex-1 bg-[#0a0a15] border border-[#1f2030] rounded-md px-2 py-2 text-xs text-[color:var(--ink)] focus:outline-none focus:border-[#2a2a3a] [&::-webkit-inner-spin-button]:appearance-none"
                      />
                      <select
                        value={newFeeUnit}
                        onChange={(e) => setNewFeeUnit(e.target.value as 'K' | 'M')}
                        className="bg-[#0a0a15] border border-[#1f2030] rounded-md px-2 py-2 text-xs text-[color:var(--ink)] focus:outline-none focus:border-[#2a2a3a]"
                        aria-label="Fee unit"
                      >
                        <option value="K">K</option>
                        <option value="M">M</option>
                      </select>
                    </div>
                  ) : (
                    <div />
                  )}
                  <datalist id="known-clubs">
                    {knownClubs.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </div>
                <button
                  type="button"
                  onClick={addTransfer}
                  disabled={savingTransfer || !newType}
                  className="w-full px-3 py-2 rounded-md bg-[#0a0a15] border border-[#1f2030] text-xs font-semibold text-[color:var(--ink-2)] hover:text-[color:var(--ink)] hover:border-[#2a2a3a] disabled:opacity-50"
                >
                  {savingTransfer ? 'Adding…' : '+ Add transfer'}
                </button>
              </div>
              <p className="text-[10px] text-[color:var(--ink-3)]">
                Arrivals (Bought / Free / Loan / Youth / Returned) and departures
                (Sold / Released / Loan Out / Retired) feed the transfer ledger
                and clear the "missing transfer" alert.
              </p>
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
                <p className="text-[10px] text-[color:var(--ink-3)]">
                  Wipes the player's contribution to this season only. Career
                  totals from other seasons stay intact.
                </p>
              </section>
            )}

            <section className="space-y-2">
              <LabelTiny>Split player</LabelTiny>
              {!splitOpen ? (
                <button
                  type="button"
                  onClick={() => {
                    setSplitOpen(true);
                    loadMatches();
                  }}
                  className="w-full px-3 py-2 rounded-md bg-[#0a0a15] border border-[#1f2030] text-xs text-[color:var(--ink-2)] hover:text-[color:var(--ink)] hover:border-[#2a2a3a]"
                >
                  Move some matches to a different player…
                </button>
              ) : (
                <div className="space-y-2">
                  <input
                    type="text"
                    value={splitName}
                    onChange={(e) => setSplitName(e.target.value)}
                    placeholder="New player name"
                    className="w-full bg-[#0a0a15] border border-[#1f2030] rounded-md px-3 py-2 text-sm text-[color:var(--ink)] focus:outline-none focus:border-[#2a2a3a]"
                  />
                  <div className="max-h-56 overflow-y-auto rounded-md border border-[#1f2030] divide-y divide-[#1f2030]">
                    {matchesLoading ? (
                      <p className="text-center text-[11px] text-[color:var(--ink-3)] py-4">Loading…</p>
                    ) : splitMatches.length === 0 ? (
                      <p className="text-center text-[11px] text-[color:var(--ink-3)] py-4">No matches found.</p>
                    ) : (
                      splitMatches.map((m) => {
                        const on = selectedMatches.has(m.match_id);
                        return (
                          <button
                            key={m.match_id}
                            type="button"
                            onClick={() => toggleMatch(m.match_id)}
                            className={
                              'w-full flex items-center gap-2 px-3 py-2 text-left transition-colors ' +
                              (on ? 'team-bg-soft' : 'hover:bg-white/[0.02]')
                            }
                          >
                            <span
                              className={
                                'shrink-0 w-4 h-4 rounded border flex items-center justify-center text-[10px] ' +
                                (on ? 'team-bg team-border text-white' : 'border-[#2a2a3a] text-transparent')
                              }
                            >
                              ✓
                            </span>
                            <div className="flex-1 min-w-0">
                              <p className="text-xs text-[color:var(--ink)] truncate">
                                {m.opponent}{' '}
                                <span className="text-[color:var(--ink-3)]">{m.competition}</span>
                              </p>
                              <p className="text-[10px] text-[color:var(--ink-3)] truncate tabular-nums">
                                {m.season_name} · {m.match_date ?? '—'} · {m.goals}G {m.assists}A
                                {m.rating != null ? ` · ${m.rating}` : ''}
                              </p>
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSplitOpen(false);
                        setSelectedMatches(new Set());
                        setSplitName('');
                      }}
                      className="flex-1 px-3 py-2 rounded-md bg-[#0a0a15] border border-[#1f2030] text-xs text-[color:var(--ink-2)] hover:text-[color:var(--ink)]"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleSplit}
                      disabled={splitting || selectedMatches.size === 0 || !splitName.trim()}
                      className="flex-1 px-3 py-2 rounded-md team-bg text-xs text-white font-semibold disabled:opacity-50"
                    >
                      {splitting
                        ? 'Moving…'
                        : `Move ${selectedMatches.size} ${selectedMatches.size === 1 ? 'match' : 'matches'}`}
                    </button>
                  </div>
                  <p className="text-[10px] text-[color:var(--ink-3)]">
                    Creates the new player if needed and moves the selected matches'
                    goals / assists / ratings to them.
                  </p>
                </div>
              )}
            </section>

            <section className="space-y-2 pt-2 border-t border-[#1f2030]">
              <LabelTiny>Danger zone</LabelTiny>
              <button
                type="button"
                onClick={() => setDeleteOpen(true)}
                disabled={deleting}
                className="w-full px-3 py-2.5 rounded-md bg-rose-500/10 border border-rose-500/40 text-sm font-semibold text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
              >
                Delete player
              </button>
              <p className="text-[10px] text-[color:var(--ink-3)]">
                Permanently removes this player and all their stats, transfers and
                Hall-of-Fame entries. Match scores are unaffected. Cannot be undone.
              </p>
            </section>

            {error && (
              <p className="text-xs text-[color:var(--neg)] bg-rose-500/10 border border-rose-500/30 rounded-md px-3 py-2">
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

      <ConfirmDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onConfirm={confirmDelete}
        tone="destructive"
        icon="🗑️"
        title={`Delete ${player?.name ?? 'player'}?`}
        description="Permanently removes this player along with every stat, transfer and Hall-of-Fame entry. Match scores stay intact. This cannot be undone."
        confirmLabel={deleting ? 'Deleting…' : 'Delete player'}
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
          : 'bg-[#0a0a15] border-[#1f2030] text-[color:var(--ink-2)] hover:text-[color:var(--ink)] hover:border-[#2a2a3a]')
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
          <p className="text-base font-bold text-[color:var(--ink)]">Merge players?</p>
          <p className="text-[11px] text-[color:var(--ink-3)] mt-1">{conflict.message}</p>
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
          className="w-full px-3 py-2.5 rounded-md bg-[#0a0a15] border border-[#1f2030] text-sm text-[color:var(--ink-2)] hover:text-[color:var(--ink)] disabled:opacity-50"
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
      <p className="text-sm font-semibold text-[color:var(--ink)]">{label}</p>
      <p className="text-[11px] text-[color:var(--ink-3)] mt-0.5">{sub}</p>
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
      <p className="text-[9px] uppercase tracking-widest text-[color:var(--ink-3)]">{label}</p>
      <p className="text-sm font-bold text-[color:var(--ink)] tabular-nums mt-0.5">{value}</p>
    </KpiTile>
  );
}
