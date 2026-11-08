import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import {
  Sheet,
  SheetTitle,
  SheetDescription,
  SheetCloseButton,
} from '@/src/components/ui/Sheet';
import { ConfirmDialog } from '@/src/components/ui/ConfirmDialog';
import { Select } from '@/src/components/ui/Select';
import { KpiTile } from '@/src/components/ui/KpiTile';
import { ShirtNumber } from '@/src/components/ui/ShirtNumber';
import { Toggle } from '../components/Toggle';
import { useToast } from '../hooks/ToastProvider';
import { PlayerAvatar } from '../components/PlayerAvatar';
import {
  upsertPlayerFullName,
  removePlayerFullName,
  upsertPlayerFullNameForSave,
  removePlayerFullNameForSave,
  playerSaveFullNameOrNull,
} from '../lib/playerDisplay';
import {
  getPlayerPhoto,
  upsertPlayerPhoto,
  removePlayerPhoto,
  usePlayerPhotoVersion,
} from '../lib/playerPhotos';
import { countryToFlag, knownCountries } from '../lib/countryFlags';
import '../styles/sheets.css';

/* ──────────────────────────────────────────────────────────────────────────
   EditPlayerSheet — one sheet, every player-level action, rebuilt in the
   Broadcast direction (numbered panels). Same props, state, handlers, API
   calls and callbacks — only the inner markup + classes change.

     01 Identity (name / shirt / birth date) — rename merges on conflict
     02 Hall of Fame (real-world goals/assists/apps + legend) — club context
     03 Positions (primary + secondary)
     04 Status (retired / youth / data alerts)
     05 Transfers ledger
     06 Reset this season's goals/assists
     07 Split player
     08 Danger zone (delete)
   ────────────────────────────────────────────────────────────────────── */

export const POSITIONS = [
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
  /** Real full name (e.g. "Yair Mordechai"). Nullable — the DB row
   *  still keeps players.name = the OCR-captured last name. */
  full_name?: string | null;
  /** True (=1) for FM newgens / regens. Excluded from the photo-search
   *  LLM prompt because their face doesn't exist IRL. */
  is_regen?: number;
  /** Football Manager's Unique ID for this player — used to bulk-import
   *  photos from an FM facepack (files named `<fm_id>.png`). */
  fm_id?: number | null;
  /** Primary international nationality — the country whose shirt the
   *  player wears at senior level. Free-text English name. */
  nation?: string | null;
  /** Secondary nationality — a dual citizenship / eligibility second
   *  (e.g. Shtaifman is nation=Israel, second_nation=Austria). */
  second_nation?: string | null;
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
  /** Where he played — players are global, so a name can span saves. */
  saves?: Array<{ save: string; game: string; club: string | null; apps: number; seasons: string | null }>;
};

type ConflictPlayer = {
  id: number;
  name: string;
  position: string | null;
  full_name?: string | null;
  fm_id?: number | null;
  birth_date?: string | null;
  shirt_number?: number | null;
  stats: PlayerStats;
};

type ConflictState = {
  message: string;
  attemptedName: string;
  currentPlayer: ConflictPlayer;
  existingPlayer: ConflictPlayer;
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

// Normalise a hand-typed transfer-season label. Accepts "22/23", "22 / 23",
// "22/23 Season" — returns "22/23 Season" (canonical form used by seasons the
// tracker owns). Anything else falls through unchanged so an odd label the
// user really wants (e.g. "Loan spell") still saves.
function normaliseCustomSeason(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';
  const shorthand = trimmed.match(/^(\d{2})\s*\/\s*(\d{2})(?:\s+season)?$/i);
  if (shorthand) return `${shorthand[1]}/${shorthand[2]} Season`;
  const fullYear = trimmed.match(/^(\d{4})\s*\/\s*(\d{2,4})(?:\s+season)?$/i);
  if (fullYear) return `${fullYear[1]}/${fullYear[2]} Season`;
  return trimmed;
}

// Birth date is typed as DD/MM/YYYY (slashes auto-inserted) but stored as ISO
// YYYY-MM-DD, so convert at the edges.
function isoToDisplay(iso: string | null | undefined): string {
  if (!iso) return '';
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}
function displayToIso(display: string): string {
  const m = display.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return '';
  const day = Number(m[1]);
  const mon = Number(m[2]);
  const year = Number(m[3]);
  if (mon < 1 || mon > 12 || day < 1) return '';
  const maxDay = new Date(year, mon, 0).getDate();
  if (day > maxDay) return '';
  return `${m[3]}-${m[2]}-${m[1]}`;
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
  const [fullName, setFullName] = React.useState('');
  const [savingFullName, setSavingFullName] = React.useState(false);
  const [saveFullName, setSaveFullName] = React.useState('');
  const [savingSaveFullName, setSavingSaveFullName] = React.useState(false);
  const [isRegen, setIsRegen] = React.useState(false);
  const [savingRegen, setSavingRegen] = React.useState(false);
  const [fmId, setFmId] = React.useState('');
  const [savingFmId, setSavingFmId] = React.useState(false);
  const [nation, setNation] = React.useState('');
  const [secondNation, setSecondNation] = React.useState('');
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
  const [saveSeasons, setSaveSeasons] = React.useState<Array<{ id: number; name: string }>>([]);
  // Free-text mode for the season picker: lets the user log a historical
  // transfer that pre-dates any season recorded in the tracker (e.g. "22/23"
  // when the earliest tracked season is "25/26 Season").
  const [customSeasonMode, setCustomSeasonMode] = React.useState(false);
  const [customSeasonInput, setCustomSeasonInput] = React.useState('');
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
    // In custom-season mode, use the typed value normalised — user types
    // "22/23", we store "22/23 Season" to match the existing naming.
    const seasonLabel = customSeasonMode
      ? normaliseCustomSeason(customSeasonInput) || activeSeasonName || null
      : newSeason.trim() || activeSeasonName || null;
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
          season_label: seasonLabel,
          save_id: saveId,
        }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || `HTTP ${res.status}`);
      }
      setNewClub('');
      setNewFeeAmt('');
      setNewSeason(activeSeasonName ?? '');
      setCustomSeasonMode(false);
      setCustomSeasonInput('');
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
      const ac = new AbortController();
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
      setFullName(player.full_name ?? '');
      setSaveFullName(playerSaveFullNameOrNull(player.name) ?? '');
      setIsRegen(player.is_regen === 1);
      setFmId(player.fm_id != null ? String(player.fm_id) : '');
      setNation(player.nation ?? '');
      setSecondNation(player.second_nation ?? '');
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
      // Default the season picker to the active season — the most common
      // case for adding a transfer. The dropdown below is populated from
      // every season in this save so the user can pick a past one
      // (e.g. "I bought this player in 26/27") without typing.
      setNewSeason(activeSeasonName ?? '');
      fetch(`/api/seasons?saveId=${saveId}`, { signal: ac.signal })
        .then((r) => r.json())
        .then((rows) => {
          if (!Array.isArray(rows)) return;
          const list = rows
            .map((s: any) => ({ id: Number(s.id), name: String(s.name ?? '') }))
            .filter((s) => s.name);
          setSaveSeasons(list);
        })
        .catch(() => { if (!ac.signal.aborted) setSaveSeasons([]); });
      // Split player
      setSplitOpen(false);
      setSplitName('');
      setSplitMatches([]);
      setSelectedMatches(new Set());
      setSplitting(false);
      loadTransfers();
      fetch('/api/known-clubs', { signal: ac.signal })
        .then((r) => r.json())
        .then((rows) =>
          setKnownClubs(
            Array.isArray(rows)
              ? rows.map((c: any) => c.name).filter(Boolean)
              : [],
          ),
        )
        .catch(() => { if (!ac.signal.aborted) setKnownClubs([]); });
      return () => ac.abort();
    }
  }, [open, player, activeSeasonName, loadTransfers, saveId]);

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
        nation: nation.trim() || null,
        second_nation: secondNation.trim() || null,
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
      window.dispatchEvent(new CustomEvent('fm-player-updated'));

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
      // The merge prompt lives outside the sheet — close it too, or it stays
      // on screen after a successful merge.
      setConflict(null);
      setSaving(false);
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

  const metaParts = [
    player?.position || null,
    player?.is_youth === 1 ? 'Youth' : null,
  ].filter(Boolean);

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
              <div className="bc-head">
                <div className="min-w-0">
                  <SheetTitle className="bc-title">Edit Player</SheetTitle>
                  <SheetDescription className="bc-desc">{player.name}</SheetDescription>
                </div>
              </div>
              <SheetCloseButton><span className="bc-x" aria-hidden>✕</span></SheetCloseButton>
            </>
          )
        }
        footer={
          player && (
            <div className="bcast" style={{ padding: 0, flexDirection: 'row', gap: 10 }}>
              <button type="button" className="btn btn-ghost" onClick={onClose} disabled={saving} style={{ flex: 1 }}>
                Cancel
              </button>
              <button type="button" className="btn btn-pri" onClick={() => submit()} disabled={saving || !name.trim()} style={{ flex: 1 }}>
                {saving ? 'Saving…' : 'Save'}
              </button>
            </div>
          )
        }
      >
        {player && (
          <div className="bcast">
            {/* identity strip */}
            <div className="pid">
              <ShirtNumber number={shirtNumber || player.shirt_number} size="lg" />
              <div className="min-w-0">
                <div className="pn2">{name || player.name}</div>
                {metaParts.length > 0 && <div className="pm">{metaParts.join(' · ')}</div>}
              </div>
            </div>

            {/* 01 · Identity */}
            <div className="panel">
              <div className="ph"><span className="pn">01</span><span className="pt">Identity</span></div>
              <div className="pc">
                <label className="uin">
                  <span className="ul">Name</span>
                  <input type="text" className="field" value={name} onChange={(e) => setName(e.target.value)} />
                </label>
                <div className="g2">
                  <label className="uin">
                    <span className="ul">Shirt #</span>
                    <input
                      type="number"
                      min={0}
                      max={99}
                      className="field num"
                      value={shirtNumber}
                      onChange={(e) => setShirtNumber(e.target.value)}
                      placeholder="—"
                    />
                  </label>
                  <label className="uin">
                    <span className="ul">Birth date</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      placeholder="DD/MM/YYYY"
                      maxLength={10}
                      className="field num"
                      value={birthDate}
                      onChange={(e) => setBirthDate(maskBirthDate(e.target.value))}
                    />
                  </label>
                </div>
                <div className="hint">Renaming to an existing player asks you to merge. Shirt # propagates to every Hall-of-Fame row; use 0 for no number.</div>
                <div className="g2" style={{ marginTop: 6 }}>
                  <label className="uin">
                    <span className="ul">Nation</span>
                    <NationCombobox value={nation} onChange={setNation} placeholder="e.g. Israel" />
                  </label>
                  <label className="uin">
                    <span className="ul">Second nation</span>
                    <NationCombobox value={secondNation} onChange={setSecondNation} placeholder="e.g. Austria" />
                  </label>
                </div>
                <div className="hint">Primary nationality (senior international side) and, optionally, a second passport for dual nationals.</div>
                <label className="uin" style={{ marginTop: 6 }}>
                  <span className="ul">Full name</span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input
                      type="text"
                      className="field"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder={`e.g. Yair ${player.name}`}
                      spellCheck={false}
                      style={{ flex: 1 }}
                    />
                    <button
                      type="button"
                      disabled={savingFullName}
                      onClick={async () => {
                        setSavingFullName(true);
                        try {
                          const trimmed = fullName.trim();
                          const payload = trimmed === '' ? { full_name: null } : { full_name: trimmed };
                          const res = await fetch(`/api/players/${player.id}/full-name`, {
                            method: 'PUT',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify(payload),
                          });
                          if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Save failed');
                          if (trimmed === '') removePlayerFullName(player.name);
                          else upsertPlayerFullName(player.name, trimmed);
                          showToast({ tone: 'success', message: 'Full name saved' });
                          // Tell the parent so anything reading `data.full_name`
                          // — the "Missing data" banner in particular — refetches.
                          onUpdated({ targetId: player.id, name: player.name });
                        } catch (err: unknown) {
                          showToast({ tone: 'error', message: err instanceof Error ? err.message : 'Save failed' });
                        } finally {
                          setSavingFullName(false);
                        }
                      }}
                      style={{
                        padding: '0 12px', borderRadius: 8, border: 'none',
                        background: 'var(--team, #2563eb)', color: '#fff', fontWeight: 700,
                        cursor: savingFullName ? 'not-allowed' : 'pointer', opacity: savingFullName ? 0.5 : 1,
                      }}
                    >
                      {savingFullName ? '…' : 'Save'}
                    </button>
                  </div>
                </label>
                <div className="hint" style={{ marginTop: 4 }}>
                  Real world / FM name in full. Match reports still key on
                  "{player.name}" (the OCR value) — this is display-only.
                  Leave empty to show the last name.
                </div>
                <label className="uin" style={{ marginTop: 6 }}>
                  <span className="ul">Full name in this save (overrides global)</span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input
                      type="text"
                      className="field"
                      value={saveFullName}
                      onChange={(e) => setSaveFullName(e.target.value)}
                      placeholder={fullName ? `Global: ${fullName}` : `e.g. Iyad ${player.name}`}
                      spellCheck={false}
                      style={{ flex: 1 }}
                    />
                    <button
                      type="button"
                      disabled={savingSaveFullName}
                      onClick={async () => {
                        setSavingSaveFullName(true);
                        try {
                          const trimmed = saveFullName.trim();
                          const payload = trimmed === '' ? { full_name: null } : { full_name: trimmed };
                          const res = await fetch(
                            `/api/saves/${saveId}/players/${encodeURIComponent(player.name)}/full-name`,
                            {
                              method: 'PUT',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify(payload),
                            },
                          );
                          if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Save failed');
                          if (trimmed === '') removePlayerFullNameForSave(player.name);
                          else upsertPlayerFullNameForSave(player.name, trimmed);
                          showToast({ tone: 'success', message: 'Save-specific name saved' });
                          onUpdated({ targetId: player.id, name: player.name });
                        } catch (err: unknown) {
                          showToast({ tone: 'error', message: err instanceof Error ? err.message : 'Save failed' });
                        } finally {
                          setSavingSaveFullName(false);
                        }
                      }}
                      style={{
                        padding: '0 12px', borderRadius: 8, border: 'none',
                        background: 'var(--team, #2563eb)', color: '#fff', fontWeight: 700,
                        cursor: savingSaveFullName ? 'not-allowed' : 'pointer', opacity: savingSaveFullName ? 0.5 : 1,
                      }}
                    >
                      {savingSaveFullName ? '…' : 'Save'}
                    </button>
                  </div>
                </label>
                <div className="hint" style={{ marginTop: 4 }}>
                  Use this when the same OCR last name belongs to different
                  real players across saves (e.g. Khalaili = Iyad here, but
                  Anan in another save). Overrides the global full name for
                  this save only. Leave empty to fall back to the global.
                </div>
                <label className="uin" style={{ marginTop: 6 }}>
                  <span className="ul">FM newgen / regen</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <Toggle
                      checked={isRegen}
                      onChange={async (v) => {
                        setIsRegen(v);
                        setSavingRegen(true);
                        try {
                          const res = await fetch(`/api/players/${player.id}/regen`, {
                            method: 'PUT',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ is_regen: v }),
                          });
                          if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Save failed');
                          showToast({ tone: 'success', message: v ? 'Marked as regen' : 'Marked as real player' });
                          onUpdated({ targetId: player.id, name: player.name });
                        } catch (err: unknown) {
                          setIsRegen(!v);
                          showToast({ tone: 'error', message: err instanceof Error ? err.message : 'Save failed' });
                        } finally {
                          setSavingRegen(false);
                        }
                      }}
                      disabled={savingRegen}
                    />
                    <span style={{ fontSize: 12, color: 'var(--ink-3)' }}>
                      {isRegen ? 'Excluded from photo search' : 'Real-world player'}
                    </span>
                  </div>
                </label>
                <div className="hint" style={{ marginTop: 4 }}>
                  Mark a player as a regen when they're an FM-generated
                  youth without a real-world identity. They're then
                  skipped by the bulk photo importer.
                </div>
                <label className="uin" style={{ marginTop: 6 }}>
                  <span className="ul">FM Unique ID</span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input
                      type="number"
                      inputMode="numeric"
                      min={1}
                      className="field num"
                      value={fmId}
                      onChange={(e) => setFmId(e.target.value)}
                      placeholder="e.g. 19012345"
                      style={{ flex: 1 }}
                    />
                    <button
                      type="button"
                      disabled={savingFmId}
                      onClick={async () => {
                        setSavingFmId(true);
                        try {
                          const trimmed = fmId.trim();
                          const payload = trimmed === '' ? { fm_id: null } : { fm_id: Number(trimmed) };
                          const res = await fetch(`/api/players/${player.id}/fm-id`, {
                            method: 'PUT',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify(payload),
                          });
                          if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Save failed');
                          showToast({ tone: 'success', message: 'FM ID saved' });
                          onUpdated({ targetId: player.id, name: player.name });
                        } catch (err: unknown) {
                          showToast({ tone: 'error', message: err instanceof Error ? err.message : 'Save failed' });
                        } finally {
                          setSavingFmId(false);
                        }
                      }}
                      style={{
                        padding: '0 12px', borderRadius: 8, border: 'none',
                        background: 'var(--team, #2563eb)', color: '#fff', fontWeight: 700,
                        cursor: savingFmId ? 'not-allowed' : 'pointer', opacity: savingFmId ? 0.5 : 1,
                      }}
                    >
                      {savingFmId ? '…' : 'Save'}
                    </button>
                  </div>
                </label>
                <div className="hint" style={{ marginTop: 4 }}>
                  The FM database ID. In FM: add a "Unique ID" column to any squad view.
                  Used to bulk-import photos from your facepack.
                </div>
              </div>
            </div>

            {/* Photo */}
            <PlayerPhotoPanel playerId={player.id} playerName={player.name} />

            {/* 02 · Hall of Fame (club context) */}
            {teamName && (
              <div className="panel gold">
                <div className="ph"><span className="pn">02</span><span className="pt">Hall of Fame</span></div>
                <div className="pc">
                  <div className="g3">
                    <label className="uin">
                      <span className="ul">Goals</span>
                      <input type="number" min={0} className="field num" value={rwGoals} onChange={(e) => setRwGoals(e.target.value)} placeholder="0" />
                    </label>
                    <label className="uin">
                      <span className="ul">Assists</span>
                      <input type="number" min={0} className="field num" value={rwAssists} onChange={(e) => setRwAssists(e.target.value)} placeholder="0" />
                    </label>
                    <label className="uin">
                      <span className="ul">Apps</span>
                      <input type="number" min={0} className="field num" value={rwApps} onChange={(e) => setRwApps(e.target.value)} placeholder="0" />
                    </label>
                  </div>
                  <div className="tgl-row">
                    <div>
                      <div className="tt">⭐ Club legend</div>
                      <div className="ts">Show in the club's legends showcase.</div>
                    </div>
                    <Toggle checked={isLegend} onChange={setIsLegend} ariaLabel="Club legend" />
                  </div>
                  <div className="hint">Historical totals for a past or squad player — added on top of this save's FM stats.</div>
                </div>
              </div>
            )}

            {/* 03 · Positions */}
            <div className="panel">
              <div className="ph"><span className="pn">03</span><span className="pt">Positions</span></div>
              <div className="pc">
                <span className="ul">Primary</span>
                <div className="chips">
                  {POSITIONS.map((p) => (
                    <PositionChip
                      key={p}
                      label={p}
                      active={position === p}
                      onClick={() => setPosition((curr) => (curr === p ? '' : p))}
                    />
                  ))}
                </div>
                <span className="ul" style={{ marginTop: 3 }}>Secondary</span>
                <div className="chips">
                  {POSITIONS.filter((p) => p !== position).map((p) => (
                    <PositionChip
                      key={p}
                      label={p}
                      active={secondaries.includes(p)}
                      onClick={() => toggleSecondary(p)}
                    />
                  ))}
                </div>
              </div>
            </div>

            {/* 04 · Status */}
            <div className="panel">
              <div className="ph"><span className="pn">04</span><span className="pt">Status</span></div>
              <div className="pc" style={{ paddingTop: 4, paddingBottom: 4 }}>
                <div className="tgl-row">
                  <div>
                    <div className="tt">Retired</div>
                    <div className="ts">Hides from active squad views; keeps every stat.</div>
                  </div>
                  <Toggle checked={retired} onChange={setRetired} ariaLabel="Retired" />
                </div>
                <div className="tgl-row">
                  <div>
                    <div className="tt">Youth product</div>
                    <div className="ts">Academy graduate — exempt from the "missing transfer" alert.</div>
                  </div>
                  <Toggle checked={isYouth} onChange={setIsYouth} ariaLabel="Youth product" />
                </div>
                <div className="tgl-row">
                  <div>
                    <div className="tt">Show in data alerts</div>
                    <div className="ts">Off for a past / Hall-of-Fame player that can't have a full profile.</div>
                  </div>
                  <Toggle checked={!alertsMuted} onChange={(next) => setAlertsMuted(!next)} ariaLabel="Show in data alerts" />
                </div>
              </div>
            </div>

            {/* 05 · Transfers */}
            <div className="panel">
              <div className="ph"><span className="pn">05</span><span className="pt">Transfers</span></div>
              <div className="pc">
                {transfers.length > 0 && (
                  <div className="tr-list">
                    {transfers.map((t) => {
                      const arrival = ARRIVAL_TYPES.includes(t.transfer_type);
                      return (
                        <div className="tr-item" key={t.id}>
                          <span className={'tag ' + (arrival ? 'in' : 'out')}>{t.transfer_type}</span>
                          <span className="tr-club">{t.club || '—'}</span>
                          {t.fee && <span className="tr-fee">{t.fee}</span>}
                          {(t.season_display || t.season_label) && (
                            <span className="tr-szn">{t.season_display || t.season_label}</span>
                          )}
                          <button type="button" className="tr-x" onClick={() => removeTransfer(t.id)} aria-label="Remove transfer">✕</button>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="g2">
                  <Select
                    className="field w-full"
                    value={newType}
                    onChange={setNewType}
                    aria-label="Transfer type"
                    options={TRANSFER_TYPES.map((t) => ({ value: t, label: t }))}
                  />
                  {customSeasonMode ? (
                    <div className="fee-grp" style={{ display: 'flex', gap: 4 }}>
                      <input
                        type="text"
                        className="field"
                        style={{ flex: 1 }}
                        value={customSeasonInput}
                        onChange={(e) => setCustomSeasonInput(e.target.value)}
                        placeholder="22/23"
                        aria-label="Historical season"
                      />
                      <button
                        type="button"
                        className="field"
                        style={{ flex: 'none', width: 34, padding: 0 }}
                        onClick={() => {
                          setCustomSeasonMode(false);
                          setCustomSeasonInput('');
                        }}
                        aria-label="Back to season list"
                        title="Back to season list"
                      >
                        ↺
                      </button>
                    </div>
                  ) : (
                    <Select
                      className="field w-full"
                      value={newSeason}
                      onChange={(next) => {
                        if (next === '__custom__') {
                          setCustomSeasonMode(true);
                          setCustomSeasonInput('');
                        } else {
                          setNewSeason(next);
                        }
                      }}
                      aria-label="Season"
                      options={[
                        // Keep the current value renderable even if /api/seasons
                        // hasn't returned yet or the label is a not-yet-persisted
                        // one (e.g. activeSeasonName).
                        ...(newSeason && !saveSeasons.some((s) => s.name === newSeason)
                          ? [{ value: newSeason, label: newSeason }]
                          : []),
                        ...saveSeasons.map((s) => ({ value: s.name, label: s.name })),
                        { value: '__custom__', label: '+ Historical season…' },
                      ]}
                    />
                  )}
                </div>
                <div className="g2">
                  <ClubCombobox
                    value={newClub}
                    onChange={setNewClub}
                    options={knownClubs}
                  />
                  {!NO_FEE_TYPES.includes(newType) ? (
                    <div className="fee-grp">
                      <span className="field" style={{ flex: 'none', width: 34, justifyContent: 'center', display: 'flex', alignItems: 'center' }}>€</span>
                      <input
                        type="number"
                        inputMode="decimal"
                        className="field num"
                        style={{ flex: 1 }}
                        value={newFeeAmt}
                        onChange={(e) => setNewFeeAmt(e.target.value)}
                        placeholder="0"
                      />
                      <Select
                        className="field"
                        style={{ flex: 'none', width: 60 }}
                        value={newFeeUnit}
                        onChange={(next) => setNewFeeUnit(next as 'K' | 'M')}
                        aria-label="Fee unit"
                        options={[
                          { value: 'K', label: 'K' },
                          { value: 'M', label: 'M' },
                        ]}
                      />
                    </div>
                  ) : (
                    <div />
                  )}
                </div>
                <button type="button" className="btn btn-ghost btn-sm" onClick={addTransfer} disabled={savingTransfer || !newType}>
                  {savingTransfer ? 'Adding…' : '+ Add transfer'}
                </button>
                <div className="hint">Arrivals &amp; departures feed the ledger and clear the "missing transfer" alert.</div>
              </div>
            </div>

            {/* 06 · Reset this season */}
            {activeSeasonId != null && (
              <div className="panel">
                <div className="ph"><span className="pn">06</span><span className="pt">Reset {activeSeasonName ?? 'season'} stats</span></div>
                <div className="pc">
                  <div className="g2">
                    <button type="button" className="btn btn-danger btn-sm" onClick={() => setResetGoalsOpen(true)} disabled={resetting}>
                      Reset goals
                    </button>
                    <button type="button" className="btn btn-danger btn-sm" onClick={() => setResetAssistsOpen(true)} disabled={resetting}>
                      Reset assists
                    </button>
                  </div>
                  <div className="hint">Wipes this season only. Career totals from other seasons stay intact.</div>
                </div>
              </div>
            )}

            {/* 07 · Split player */}
            <div className="panel">
              <div className="ph"><span className="pn">07</span><span className="pt">Split player</span></div>
              <div className="pc">
                {!splitOpen ? (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => {
                      setSplitOpen(true);
                      loadMatches();
                    }}
                  >
                    Move some matches to a different player…
                  </button>
                ) : (
                  <>
                    <input
                      type="text"
                      className="field"
                      value={splitName}
                      onChange={(e) => setSplitName(e.target.value)}
                      placeholder="New player name"
                    />
                    <div className="splitlist">
                      {matchesLoading ? (
                        <div className="split-meta" style={{ textAlign: 'center', padding: '14px' }}>Loading…</div>
                      ) : splitMatches.length === 0 ? (
                        <div className="split-meta" style={{ textAlign: 'center', padding: '14px' }}>No matches found.</div>
                      ) : (
                        splitMatches.map((m) => {
                          const on = selectedMatches.has(m.match_id);
                          return (
                            <button
                              type="button"
                              key={m.match_id}
                              className={'split-it' + (on ? ' on' : '')}
                              onClick={() => toggleMatch(m.match_id)}
                            >
                              <span className="split-box">✓</span>
                              <div style={{ flex: 1, minWidth: 0 }}>
                                <div className="split-op">
                                  {m.opponent} <span style={{ color: 'var(--ink-3)' }}>{m.competition}</span>
                                </div>
                                <div className="split-meta">
                                  {m.season_name} · {m.match_date ?? '—'} · {m.goals}G {m.assists}A
                                  {m.rating != null ? ` · ${m.rating}` : ''}
                                </div>
                              </div>
                            </button>
                          );
                        })
                      )}
                    </div>
                    <div className="g2">
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => {
                          setSplitOpen(false);
                          setSelectedMatches(new Set());
                          setSplitName('');
                        }}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        className="btn btn-pri btn-sm"
                        onClick={handleSplit}
                        disabled={splitting || selectedMatches.size === 0 || !splitName.trim()}
                      >
                        {splitting
                          ? 'Moving…'
                          : `Move ${selectedMatches.size} ${selectedMatches.size === 1 ? 'match' : 'matches'}`}
                      </button>
                    </div>
                    <div className="hint">Creates the new player if needed and moves the selected matches' goals / assists / ratings to them.</div>
                  </>
                )}
              </div>
            </div>

            {/* 08 · Danger zone */}
            <div className="panel danger">
              <div className="ph"><span className="pn">!</span><span className="pt">Danger zone</span></div>
              <div className="pc">
                <button type="button" className="btn btn-danger" onClick={() => setDeleteOpen(true)} disabled={deleting}>
                  Delete player
                </button>
                <div className="hint">Permanently removes the player and all stats, transfers and Hall-of-Fame entries. Match scores unaffected. Cannot be undone.</div>
              </div>
            </div>

            {error && (
              <div className="note err"><span className="i">✕</span><span>{error}</span></div>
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

      {open && conflict && (
        <MergeConflictDialog
          conflict={conflict}
          saving={saving}
          error={error}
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
    <button type="button" className={'chip' + (active ? ' on' : '')} onClick={onClick}>
      {label}
    </button>
  );
}

function MergeConflictDialog({
  conflict,
  saving,
  error,
  onCancel,
  onPickCurrent,
  onPickExisting,
}: {
  conflict: ConflictState;
  saving: boolean;
  /** Shown here: the sheet's own error line sits behind this dialog. */
  error?: string | null;
  onCancel: () => void;
  onPickCurrent: () => void;
  onPickExisting: () => void;
}) {
  // A Radix dialog of its own: opened from inside the (modal) edit sheet, a
  // plain fixed <div> sat outside the sheet's portal — hidden behind it and
  // unclickable — so the save looked like it did nothing.
  return (
    <DialogPrimitive.Root open onOpenChange={(o) => { if (!o && !saving) onCancel(); }}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[70] bg-black/70 backdrop-blur-sm" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="fixed z-[71] inset-x-0 bottom-0 md:inset-auto md:left-1/2 md:top-1/2 md:-translate-x-1/2 md:-translate-y-1/2 w-full md:max-w-md p-4 md:p-5 space-y-3 border-t md:border md:rounded-2xl max-h-[90vh] overflow-y-auto"
          style={{ background: 'var(--surface)', borderColor: 'var(--line)' }}
        >
        <div>
          <DialogPrimitive.Title className="text-base font-bold text-[color:var(--ink)]" style={{ fontFamily: 'var(--font-exp)' }}>Merge players?</DialogPrimitive.Title>
          <p className="text-[11px] text-[color:var(--ink-3)] mt-1">{conflict.message}</p>
        </div>

        {differentPeople(conflict.currentPlayer, conflict.existingPlayer) && (
          <p role="alert" className="text-[12px] rounded-md px-3 py-2" style={{ color: 'var(--neg)', background: 'var(--field)', border: '1px solid var(--neg)' }}>
            ⚠️ These look like two different players ({differentPeople(conflict.currentPlayer, conflict.existingPlayer)}).
            Don't merge them — Cancel and give this one his own name (e.g. his full name).
          </p>
        )}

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

        {error && (
          <p role="alert" className="text-[12px] rounded-md px-3 py-2" style={{ color: 'var(--neg)', background: 'var(--field)', border: '1px solid var(--line)' }}>
            {error}
          </p>
        )}
        {saving && <p className="text-[12px] text-[color:var(--ink-3)]">Merging…</p>}

        <button
          type="button"
          onClick={onCancel}
          disabled={saving}
          className="w-full px-3 py-2.5 rounded-md text-sm text-[color:var(--ink-2)] hover:text-[color:var(--ink)] disabled:opacity-50"
          style={{ background: 'var(--field)', border: '1px solid var(--line)' }}
        >
          Cancel
        </button>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/** Why two rows are likely two people (players are global — "David" can be
 *  Dean David in one save and Jonathan David in another), or null. */
function differentPeople(a: ConflictPlayer, b: ConflictPlayer): string | null {
  const norm = (x?: string | null) => (x ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
  const why: string[] = [];
  if (a.fm_id && b.fm_id && Number(a.fm_id) !== Number(b.fm_id)) why.push('different FM ids');
  if (norm(a.full_name) && norm(b.full_name) && norm(a.full_name) !== norm(b.full_name)) why.push(`${a.full_name} vs ${b.full_name}`);
  return why.length ? why.join(', ') : null;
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
  player: ConflictPlayer;
  disabled: boolean;
  onClick: () => void;
}) {
  const { stats } = player;
  const who = [
    player.full_name && player.full_name !== player.name ? player.full_name : null,
    player.position,
    player.shirt_number ? `#${player.shirt_number}` : null,
    player.birth_date ? `born ${player.birth_date}` : null,
    player.fm_id ? `FM id ${player.fm_id}` : 'no FM id',
  ].filter(Boolean).join(' · ');
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="text-left rounded-md p-3 disabled:opacity-50"
      style={{ background: 'var(--field)', border: '1px solid var(--line)' }}
    >
      <p className="text-sm font-semibold text-[color:var(--ink)]">{label}</p>
      <p className="text-[11px] text-[color:var(--ink-3)] mt-0.5">{sub}</p>
      <div className="mt-2 rounded-md px-2.5 py-2" style={{ background: 'var(--surface)', border: '1px solid var(--line-soft)' }}>
        <p className="text-[13px] font-semibold text-[color:var(--ink)]">
          Now stored as "{player.name}"
        </p>
        <p className="text-[11px] text-[color:var(--ink-2)] mt-0.5">{who}</p>
        {stats.saves && stats.saves.length > 0 ? (
          <ul className="mt-1.5 space-y-0.5">
            {stats.saves.map((s) => (
              <li key={`${s.save}|${s.club}`} className="text-[11px] text-[color:var(--ink-2)]">
                <span className="font-semibold text-[color:var(--ink)]">{s.save}</span>
                {' '}({s.game}){s.club ? ` · ${s.club}` : ''}{s.seasons ? ` · ${s.seasons}` : ''} · {s.apps} {s.apps === 1 ? 'app' : 'apps'}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[11px] text-[color:var(--ink-3)] mt-1">No matches in any save</p>
        )}
      </div>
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

/* ──────────────────────────────────────────────────────────────────────────
   ClubCombobox — type-to-filter dropdown over the known-clubs registry.

   The previous implementation used an HTML <datalist>, which works on
   desktop but is unreliable on mobile (some browsers don't surface the
   suggestion list, others limit the visible count). This rolls its own
   popover so the same UX shows up everywhere — focusing the field opens
   the first 20 known clubs; typing filters case-insensitively.
   ────────────────────────────────────────────────────────────────────── */
function ClubCombobox({
  value,
  onChange,
  options,
}: {
  value: string;
  onChange: (v: string) => void;
  options: string[];
}) {
  const [open, setOpen] = React.useState(false);
  const [highlight, setHighlight] = React.useState(0);
  const [direction, setDirection] = React.useState<'down' | 'up'>('down');
  const inputRef = React.useRef<HTMLInputElement>(null);
  const closeTimer = React.useRef<number | null>(null);

  // Smaller cap on the visible list so the popover always fits between
  // the input and the mobile keyboard.
  const MAX_VISIBLE = 6;
  // Suggestions only show once the user has started typing — focusing
  // the empty field shouldn't dump the full registry on top of the form.
  const filtered = React.useMemo(() => {
    const q = value.trim().toLowerCase();
    if (!q) return [];
    return options.filter((o) => o.toLowerCase().includes(q)).slice(0, 50);
  }, [value, options]);

  React.useEffect(() => {
    setHighlight(0);
  }, [value, open]);

  React.useEffect(() => {
    return () => { if (closeTimer.current != null) window.clearTimeout(closeTimer.current); };
  }, []);

  // Pick which side of the input has more room. With the soft keyboard
  // open, the input is usually pinned near the bottom of the viewport,
  // so we generally end up opening above. We re-measure whenever the
  // popover opens or the filter shrinks.
  React.useLayoutEffect(() => {
    if (!open || !inputRef.current) return;
    const POPOVER_PX = Math.min(220, MAX_VISIBLE * 36 + 8);
    const rect = inputRef.current.getBoundingClientRect();
    const below = window.innerHeight - rect.bottom;
    const above = rect.top;
    setDirection(below >= POPOVER_PX || below >= above ? 'down' : 'up');
  }, [open, filtered.length]);

  const commit = (v: string) => {
    onChange(v);
    setOpen(false);
  };

  const popStyle: React.CSSProperties = {
    position: 'absolute',
    zIndex: 30,
    left: 0,
    right: 0,
    maxHeight: Math.min(220, MAX_VISIBLE * 36 + 8),
    overflowY: 'auto',
    background: 'var(--surface-2)',
    border: '1px solid var(--line-soft)',
    borderRadius: 8,
    boxShadow: '0 8px 24px -8px rgba(0, 0, 0, 0.45)',
    margin: 0,
    padding: 4,
    listStyle: 'none',
    WebkitOverflowScrolling: 'touch',
  };
  if (direction === 'down') popStyle.top = 'calc(100% + 4px)';
  else popStyle.bottom = 'calc(100% + 4px)';

  return (
    <div style={{ position: 'relative' }}>
      <input
        ref={inputRef}
        type="text"
        className="field"
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
        }}
        onFocus={() => {
          // Don't open until the user actually types — focusing the empty
          // field used to dump six clubs on top of the form.
          if (value.trim()) setOpen(true);
        }}
        onBlur={() => {
          if (closeTimer.current != null) window.clearTimeout(closeTimer.current);
          closeTimer.current = window.setTimeout(() => setOpen(false), 120);
        }}
        onKeyDown={(e) => {
          if (!open || filtered.length === 0) return;
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setHighlight((h) => Math.min(filtered.length - 1, h + 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setHighlight((h) => Math.max(0, h - 1));
          } else if (e.key === 'Enter') {
            const pick = filtered[highlight];
            if (pick) {
              e.preventDefault();
              commit(pick);
            }
          } else if (e.key === 'Escape') {
            setOpen(false);
          }
        }}
        placeholder="Club"
        autoComplete="off"
        aria-autocomplete="list"
        aria-expanded={open}
        role="combobox"
      />
      {open && filtered.length > 0 && (
        <ul role="listbox" style={popStyle}>
          {filtered.map((club, i) => (
            <li
              key={club}
              role="option"
              aria-selected={highlight === i}
              onMouseDown={(e) => {
                e.preventDefault();
                if (closeTimer.current) {
                  window.clearTimeout(closeTimer.current);
                  closeTimer.current = null;
                }
                commit(club);
              }}
              onMouseEnter={() => setHighlight(i)}
              style={{
                padding: '6px 10px',
                borderRadius: 6,
                fontSize: 13,
                lineHeight: 1.35,
                color: 'var(--ink)',
                cursor: 'pointer',
                background: highlight === i ? 'var(--surface-3)' : 'transparent',
              }}
            >
              {club}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ──────────────────────────────────────────────────────────────────────────
   NationCombobox — type-to-filter dropdown over the known-countries
   registry, mirroring ClubCombobox above. Renders the country's flag
   emoji next to each option in the suggestion popover and next to the
   input in the field's right gutter, so the picker matches the rest
   of the UI's country-flag treatment. Beats the native <datalist>
   which on Android renders as a full-screen picker (see the user's
   screenshot).
   ────────────────────────────────────────────────────────────────────── */
export function NationCombobox({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  const options = React.useMemo(() => knownCountries(), []);
  const [open, setOpen] = React.useState(false);
  const [highlight, setHighlight] = React.useState(0);
  const [direction, setDirection] = React.useState<'down' | 'up'>('down');
  const inputRef = React.useRef<HTMLInputElement>(null);
  const closeTimer = React.useRef<number | null>(null);

  const MAX_VISIBLE = 6;
  // Suggestions show as soon as the field is focused — countries are a
  // closed vocabulary and the picker IS the whole point of the field,
  // unlike the clubs picker which sits alongside free-text input.
  const filtered = React.useMemo(() => {
    const q = value.trim().toLowerCase();
    if (!q) return options.slice(0, 50);
    // Prefix matches first (typing "Aust" → Australia, Austria on top),
    // then substring matches, so the "starts with" hit reads first.
    const prefix = options.filter((o) => o.toLowerCase().startsWith(q));
    const rest = options.filter((o) => !o.toLowerCase().startsWith(q) && o.toLowerCase().includes(q));
    return [...prefix, ...rest].slice(0, 50);
  }, [value, options]);

  React.useEffect(() => { setHighlight(0); }, [value, open]);
  React.useEffect(() => {
    return () => { if (closeTimer.current != null) window.clearTimeout(closeTimer.current); };
  }, []);

  React.useLayoutEffect(() => {
    if (!open || !inputRef.current) return;
    const POPOVER_PX = Math.min(240, MAX_VISIBLE * 38 + 8);
    const rect = inputRef.current.getBoundingClientRect();
    const below = window.innerHeight - rect.bottom;
    const above = rect.top;
    setDirection(below >= POPOVER_PX || below >= above ? 'down' : 'up');
  }, [open, filtered.length]);

  const commit = (v: string) => {
    onChange(v);
    setOpen(false);
    inputRef.current?.blur();
  };

  const popStyle: React.CSSProperties = {
    position: 'absolute',
    zIndex: 30,
    left: 0,
    right: 0,
    maxHeight: Math.min(240, MAX_VISIBLE * 38 + 8),
    overflowY: 'auto',
    background: 'var(--surface-2)',
    border: '1px solid var(--line-soft)',
    borderRadius: 8,
    boxShadow: '0 8px 24px -8px rgba(0, 0, 0, 0.45)',
    margin: 0,
    padding: 4,
    listStyle: 'none',
    WebkitOverflowScrolling: 'touch',
  };
  if (direction === 'down') popStyle.top = 'calc(100% + 4px)';
  else popStyle.bottom = 'calc(100% + 4px)';

  return (
    <div style={{ position: 'relative' }}>
      <input
        ref={inputRef}
        type="text"
        className="field"
        value={value}
        onChange={(e) => { onChange(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onBlur={() => {
          if (closeTimer.current != null) window.clearTimeout(closeTimer.current);
          closeTimer.current = window.setTimeout(() => setOpen(false), 120);
        }}
        onKeyDown={(e) => {
          if (!open) { if (e.key === 'ArrowDown') setOpen(true); return; }
          if (filtered.length === 0) return;
          if (e.key === 'ArrowDown') { e.preventDefault(); setHighlight((h) => Math.min(filtered.length - 1, h + 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setHighlight((h) => Math.max(0, h - 1)); }
          else if (e.key === 'Enter') {
            const pick = filtered[highlight];
            if (pick) { e.preventDefault(); commit(pick); }
          } else if (e.key === 'Escape') { setOpen(false); }
        }}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        aria-autocomplete="list"
        aria-expanded={open}
        role="combobox"
        style={{ paddingRight: 32 }}
      />
      {/* Flag preview in the field's right gutter — echoes the roster row. */}
      <span
        aria-hidden
        style={{
          position: 'absolute', right: 8, top: '50%',
          transform: 'translateY(-50%)', fontSize: 16, lineHeight: 1,
          pointerEvents: 'none',
        }}
      >
        {countryToFlag(value.trim() || null)}
      </span>
      {open && filtered.length > 0 && (
        <ul role="listbox" style={popStyle}>
          {filtered.map((country, i) => (
            <li
              key={country}
              role="option"
              aria-selected={highlight === i}
              onMouseDown={(e) => {
                e.preventDefault();
                if (closeTimer.current) { window.clearTimeout(closeTimer.current); closeTimer.current = null; }
                commit(country);
              }}
              onMouseEnter={() => setHighlight(i)}
              style={{
                display: 'flex', alignItems: 'center', gap: 8,
                padding: '7px 10px',
                borderRadius: 6,
                fontSize: 13,
                lineHeight: 1.3,
                color: 'var(--ink)',
                cursor: 'pointer',
                background: highlight === i ? 'var(--surface-3)' : 'transparent',
              }}
            >
              <span aria-hidden style={{ fontSize: 16, lineHeight: 1, flexShrink: 0 }}>
                {countryToFlag(country)}
              </span>
              <span>{country}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ────────────────────────────────────────────────────────────────────────
   PlayerPhotoPanel — upload a small headshot for this player. Same
   client-side downsize as the club LogoPanel (≤128 px WEBP, ~10-20 KiB
   payload). Photo is keyed on players.id so a rename doesn't drop it.
*/
function PlayerPhotoPanel({ playerId, playerName }: { playerId: number; playerName: string }) {
  usePlayerPhotoVersion();
  const currentPhoto = getPlayerPhoto(playerId);
  const [busy, setBusy] = React.useState(false);
  const [previewErr, setPreviewErr] = React.useState<string | null>(null);
  const fileRef = React.useRef<HTMLInputElement | null>(null);
  const { showToast } = useToast();

  const onPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPreviewErr(null);
    setBusy(true);
    try {
      const dataUrl = await downsizeImage(file, 96);
      const res = await fetch(`/api/players/${playerId}/photo`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ photo_data_url: dataUrl }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Upload failed');
      upsertPlayerPhoto(playerId, dataUrl);
      showToast({ tone: 'success', message: 'Photo saved' });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Upload failed';
      setPreviewErr(msg);
      showToast({ tone: 'error', message: msg });
    } finally {
      setBusy(false);
    }
  };

  const clear = async () => {
    if (!currentPhoto) return;
    setBusy(true);
    try {
      await fetch(`/api/players/${playerId}/photo`, { method: 'DELETE' });
      removePlayerPhoto(playerId);
      showToast({ tone: 'success', message: 'Photo cleared' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="panel">
      <div className="ph"><span className="pt">Photo<span className="ct">headshot</span></span></div>
      <div style={{ padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ fontSize: 11, color: 'var(--ink-3)' }}>
          Shown next to {playerName} everywhere the app renders their avatar.
          Downsized to 96 px WEBP on save — pick a square-ish shot for
          the best result.
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <PlayerAvatar playerId={playerId} name={playerName} size={64} radius={32} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: 1 }}>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={busy}
              style={{
                height: 36, padding: '0 12px', borderRadius: 10,
                border: 'none', background: 'var(--team, #2563eb)',
                color: '#fff', fontWeight: 700,
                cursor: busy ? 'not-allowed' : 'pointer',
                opacity: busy ? 0.5 : 1,
              }}
            >
              {busy ? 'Saving…' : currentPhoto ? 'Replace photo' : 'Upload photo'}
            </button>
            {currentPhoto && (
              <button
                type="button"
                onClick={clear}
                disabled={busy}
                style={{
                  height: 32, padding: '0 12px', borderRadius: 10,
                  border: '1px solid var(--line)', background: 'transparent',
                  color: 'var(--ink-3)', fontWeight: 600,
                  cursor: busy ? 'not-allowed' : 'pointer',
                  opacity: busy ? 0.5 : 1,
                }}
              >
                Remove
              </button>
            )}
            {previewErr && <div style={{ fontSize: 11, color: 'var(--neg)' }}>{previewErr}</div>}
          </div>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          onChange={onPick}
          style={{ display: 'none' }}
        />
      </div>
    </div>
  );
}

export async function downsizeImage(file: File, maxDim: number): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('could not decode image'));
      el.src = url;
    });
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas 2d unavailable');
    ctx.drawImage(img, 0, 0, w, h);
    const dataUrl = canvas.toDataURL('image/webp', 0.82);
    if (!dataUrl.startsWith('data:image/webp')) {
      // Safari fallback — WEBP not supported; fall back to JPEG.
      return canvas.toDataURL('image/jpeg', 0.82);
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(url);
  }
}
