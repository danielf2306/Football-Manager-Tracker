import * as React from 'react';
import {
  Sheet,
  SheetTitle,
  SheetDescription,
  SheetCloseButton,
} from '@/src/components/ui/Sheet';
import { KpiTile } from '@/src/components/ui/KpiTile';
import { LabelTiny } from '@/src/components/ui/LabelTiny';
import { ConfirmDialog } from '@/src/components/ui/ConfirmDialog';
import { useToast } from '../hooks/ToastProvider';

/* ──────────────────────────────────────────────────────────────────────────
   SeasonManagerSheet — create / end / reopen seasons from inside a save.

   The active season is identified by id; everything else (tenure, club
   colour) comes from the active save. After any successful mutation the
   parent refetches its /api/seasons list and, for create, switches the
   picker to the freshly created season.
   ────────────────────────────────────────────────────────────────────── */

export type ActiveSeason = {
  id: number;
  name: string;
  is_ended?: number | null;
  league_position?: number | null;
};

export type ActiveSaveLite = {
  id: number;
  team_name: string | null;
  team_color: string | null;
  current_tenure_id: number | null;
};

export type SeasonManagerSheetProps = {
  open: boolean;
  activeSave: ActiveSaveLite;
  activeSeason: ActiveSeason | null;
  /** Names of every existing season — used to pre-fill the next year suggestion. */
  existingSeasonNames: string[];
  /** Total number of saved seasons — drives whether "Compare" is offered. */
  totalSeasonCount: number;
  onClose: () => void;
  /**
   * Fires after any successful mutation. The parent refetches seasons; the
   * `createdSeasonId` argument tells it to switch the picker to that id.
   */
  onChanged: (
    createdSeasonId?: number,
    action?: 'created' | 'ended' | 'reopened' | 'deleted',
  ) => void;
  /** Open the compare-seasons sheet. Routed via the parent so it can mount it. */
  onCompare?: () => void;
};

type Mode = 'menu' | 'create' | 'end' | 'reopen';

export function SeasonManagerSheet({
  open,
  activeSave,
  activeSeason,
  existingSeasonNames,
  totalSeasonCount,
  onClose,
  onChanged,
  onCompare,
}: SeasonManagerSheetProps) {
  const [mode, setMode] = React.useState<Mode>('menu');
  const [confirmingDelete, setConfirmingDelete] = React.useState(false);
  const [deleting, setDeleting] = React.useState(false);
  const { showToast } = useToast();

  // Reset to the menu every time the sheet opens fresh.
  React.useEffect(() => {
    if (open) {
      setMode('menu');
      setConfirmingDelete(false);
    }
  }, [open]);

  const isEnded = (activeSeason?.is_ended ?? 0) === 1;

  const handleDelete = async () => {
    if (!activeSeason || deleting) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/seasons/${activeSeason.id}`, { method: 'DELETE' });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || `HTTP ${res.status}`);
      }
      setConfirmingDelete(false);
      onChanged(undefined, 'deleted');
      onClose();
    } catch (e: any) {
      showToast({ tone: 'error', message: e.message || 'Delete failed' });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      desktopWidth={460}
      ariaLabel="Manage seasons"
      header={
        <>
          <div className="min-w-0">
            <SheetTitle>
              {mode === 'menu'
                ? 'Seasons'
                : mode === 'create'
                  ? 'New season'
                  : mode === 'end'
                    ? 'End season'
                    : 'Reopen season'}
            </SheetTitle>
            <SheetDescription>
              {mode === 'menu'
                ? 'Create the next season, or end / reopen the active one.'
                : activeSeason?.name ?? ''}
            </SheetDescription>
          </div>
          <SheetCloseButton>✕</SheetCloseButton>
        </>
      }
    >
      <div className="p-4 space-y-3">
        {mode === 'menu' && (
          <Menu
            activeSeason={activeSeason}
            isEnded={isEnded}
            totalSeasonCount={totalSeasonCount}
            onCreate={() => setMode('create')}
            onEnd={() => setMode('end')}
            onReopen={() => setMode('reopen')}
            onDelete={() => setConfirmingDelete(true)}
            onCompare={
              onCompare
                ? () => {
                    onClose();
                    onCompare();
                  }
                : undefined
            }
          />
        )}
        {mode === 'create' && (
          <CreateForm
            activeSave={activeSave}
            existingNames={existingSeasonNames}
            onCancel={() => setMode('menu')}
            onCreated={(id) => {
              onChanged(id, 'created');
              onClose();
            }}
          />
        )}
        {mode === 'end' && activeSeason && (
          <EndForm
            season={activeSeason}
            onCancel={() => setMode('menu')}
            onEnded={() => {
              onChanged(undefined, 'ended');
              onClose();
            }}
          />
        )}
        {mode === 'reopen' && activeSeason && (
          <ReopenForm
            season={activeSeason}
            onCancel={() => setMode('menu')}
            onReopened={() => {
              onChanged(undefined, 'reopened');
              onClose();
            }}
          />
        )}
      </div>

      {activeSeason && (
        <ConfirmDialog
          open={confirmingDelete}
          onClose={() => setConfirmingDelete(false)}
          onConfirm={handleDelete}
          tone="destructive"
          icon="🗑"
          title={`Delete ${activeSeason.name}?`}
          description="Every match, player stat, and goal event in this season is removed. The save itself stays."
          confirmLabel={deleting ? 'Deleting…' : 'Delete season'}
        />
      )}
    </Sheet>
  );
}

/* ─── Menu ────────────────────────────────────────────────────────────── */

function Menu({
  activeSeason,
  isEnded,
  totalSeasonCount,
  onCreate,
  onEnd,
  onReopen,
  onDelete,
  onCompare,
}: {
  activeSeason: ActiveSeason | null;
  isEnded: boolean;
  totalSeasonCount: number;
  onCreate: () => void;
  onEnd: () => void;
  onReopen: () => void;
  onDelete: () => void;
  onCompare?: () => void;
}) {
  return (
    <div className="space-y-3">
      {activeSeason && (
        <KpiTile>
          <LabelTiny>Active season</LabelTiny>
          <p className="text-base font-bold text-white mt-1">{activeSeason.name}</p>
          <p className="text-[11px] text-gray-500 mt-0.5">
            {isEnded
              ? activeSeason.league_position
                ? `Ended · finished ${ordinal(activeSeason.league_position)}`
                : 'Ended'
              : 'In progress'}
          </p>
        </KpiTile>
      )}

      <ActionRow
        title="Create new season"
        description="Carry the squad into next year."
        icon="＋"
        onClick={onCreate}
      />

      {activeSeason && !isEnded && (
        <ActionRow
          title="End this season"
          description="Lock the stats, optionally with a final league position."
          icon="✓"
          onClick={onEnd}
        />
      )}

      {activeSeason && isEnded && (
        <ActionRow
          title="Reopen this season"
          description="Unlock the stats — use if you've still got matches to enter."
          icon="↺"
          onClick={onReopen}
          tone="warning"
        />
      )}

      {onCompare && totalSeasonCount >= 2 && (
        <ActionRow
          title="Compare seasons"
          description="Side-by-side stats for any two or more seasons of this save."
          icon="⇄"
          onClick={onCompare}
        />
      )}

      {activeSeason && (
        <ActionRow
          title="Delete this season"
          description="Permanently removes the season and every match in it."
          icon="🗑"
          onClick={onDelete}
          tone="destructive"
        />
      )}
    </div>
  );
}

function ActionRow({
  title,
  description,
  icon,
  onClick,
  tone = 'default',
}: {
  title: string;
  description: string;
  icon: string;
  onClick: () => void;
  tone?: 'default' | 'warning' | 'destructive';
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full text-left flex items-center gap-3 px-3 py-3 rounded-lg bg-[#0a0a15] border border-[#1f2030] hover:border-[#2a2a3a] hover:bg-white/[0.02] transition-colors"
    >
      <span
        aria-hidden="true"
        className={
          'w-9 h-9 rounded-md flex items-center justify-center text-lg font-bold shrink-0 ' +
          (tone === 'warning'
            ? 'bg-amber-500/10 text-amber-400 border border-amber-500/30'
            : tone === 'destructive'
              ? 'bg-rose-500/10 text-rose-400 border border-rose-500/30'
              : 'team-bg-soft team-text team-border border')
        }
      >
        {icon}
      </span>
      <div className="min-w-0">
        <p className="text-sm text-white font-semibold">{title}</p>
        <p className="text-[11px] text-gray-500 truncate">{description}</p>
      </div>
    </button>
  );
}

/* ─── Create ──────────────────────────────────────────────────────────── */

function CreateForm({
  activeSave,
  existingNames,
  onCancel,
  onCreated,
}: {
  activeSave: ActiveSaveLite;
  existingNames: string[];
  onCancel: () => void;
  onCreated: (newId: number) => void;
}) {
  const [name, setName] = React.useState(() => suggestNextSeasonName(existingNames));
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const canSubmit = name.trim().length > 0 && !saving;

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch('/api/seasons', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          team_name: activeSave.team_name,
          team_color: activeSave.team_color,
          tenureId: activeSave.current_tenure_id,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      onCreated(Number(json.id));
    } catch (e: any) {
      setError(e.message || 'Failed to create season');
      setSaving(false);
    }
  };

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        handleSubmit();
      }}
    >
      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-gray-500 font-semibold">
          Season name
        </span>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. 26/27 Season"
          className="mt-1 w-full bg-[#0a0a15] border border-[#1f2030] rounded-md px-3 py-2 text-sm text-white focus:outline-none focus:border-[#2a2a3a]"
          autoFocus
        />
      </label>

      {error && (
        <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/30 rounded-md px-3 py-2">
          {error}
        </p>
      )}

      <div className="flex gap-2 pt-1">
        <button
          type="button"
          onClick={onCancel}
          className="flex-1 px-3 py-2.5 rounded-md bg-[#0a0a15] border border-[#1f2030] text-sm text-gray-300 hover:text-white hover:border-[#2a2a3a]"
        >
          Back
        </button>
        <button
          type="submit"
          disabled={!canSubmit}
          className="flex-1 px-3 py-2.5 rounded-md team-bg text-sm text-white font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {saving ? 'Creating…' : 'Create'}
        </button>
      </div>
    </form>
  );
}

/* ─── End ─────────────────────────────────────────────────────────────── */

function EndForm({
  season,
  onCancel,
  onEnded,
}: {
  season: ActiveSeason;
  onCancel: () => void;
  onEnded: () => void;
}) {
  const [position, setPosition] = React.useState<string>('');
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const handleSubmit = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/seasons/${season.id}/end`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          league_position: position ? Number(position) : null,
        }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || `HTTP ${res.status}`);
      }
      onEnded();
    } catch (e: any) {
      setError(e.message || 'Failed to end season');
      setSaving(false);
    }
  };

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        handleSubmit();
      }}
    >
      <p className="text-xs text-gray-400">
        Lock <span className="text-white font-semibold">{season.name}</span>. You can
        still browse the season — new matches just won't go into it.
      </p>

      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-gray-500 font-semibold">
          Final league position (optional)
        </span>
        <input
          type="number"
          min={1}
          max={50}
          value={position}
          onChange={(e) => setPosition(e.target.value)}
          placeholder="e.g. 4"
          className="mt-1 w-full bg-[#0a0a15] border border-[#1f2030] rounded-md px-3 py-2 text-sm text-white focus:outline-none focus:border-[#2a2a3a]"
          inputMode="numeric"
        />
      </label>

      {error && (
        <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/30 rounded-md px-3 py-2">
          {error}
        </p>
      )}

      <div className="flex gap-2 pt-1">
        <button
          type="button"
          onClick={onCancel}
          className="flex-1 px-3 py-2.5 rounded-md bg-[#0a0a15] border border-[#1f2030] text-sm text-gray-300 hover:text-white hover:border-[#2a2a3a]"
        >
          Back
        </button>
        <button
          type="submit"
          disabled={saving}
          className="flex-1 px-3 py-2.5 rounded-md team-bg text-sm text-white font-semibold disabled:opacity-50"
        >
          {saving ? 'Ending…' : 'End season'}
        </button>
      </div>
    </form>
  );
}

/* ─── Reopen ──────────────────────────────────────────────────────────── */

function ReopenForm({
  season,
  onCancel,
  onReopened,
}: {
  season: ActiveSeason;
  onCancel: () => void;
  onReopened: () => void;
}) {
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const handleSubmit = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/seasons/${season.id}/reopen`, { method: 'PUT' });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || `HTTP ${res.status}`);
      }
      onReopened();
    } catch (e: any) {
      setError(e.message || 'Failed to reopen season');
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <p className="text-xs text-gray-400">
        Unlock <span className="text-white font-semibold">{season.name}</span> so you
        can keep entering matches into it.
      </p>

      {error && (
        <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/30 rounded-md px-3 py-2">
          {error}
        </p>
      )}

      <div className="flex gap-2 pt-1">
        <button
          type="button"
          onClick={onCancel}
          className="flex-1 px-3 py-2.5 rounded-md bg-[#0a0a15] border border-[#1f2030] text-sm text-gray-300 hover:text-white hover:border-[#2a2a3a]"
        >
          Back
        </button>
        <button
          type="button"
          onClick={handleSubmit}
          disabled={saving}
          className="flex-1 px-3 py-2.5 rounded-md bg-amber-500 hover:bg-amber-600 text-sm text-white font-semibold disabled:opacity-50"
        >
          {saving ? 'Reopening…' : 'Reopen'}
        </button>
      </div>
    </div>
  );
}

/* ─── Helpers ─────────────────────────────────────────────────────────── */

/**
 * Suggest the next season name from the existing list. We look for a
 * 25/26-style range in the most-recent name and bump both halves; if we
 * can't parse anything we fall back to a sensible placeholder.
 */
function suggestNextSeasonName(existing: string[]): string {
  for (let i = existing.length - 1; i >= 0; i--) {
    const m = /(\d{2,4})\s*\/\s*(\d{2,4})/.exec(existing[i]);
    if (m) {
      const a = Number(m[1]);
      const b = Number(m[2]);
      if (!Number.isNaN(a) && !Number.isNaN(b)) {
        const nextA = (a + 1).toString().padStart(m[1].length, '0');
        const nextB = (b + 1).toString().padStart(m[2].length, '0');
        return existing[i].replace(m[0], `${nextA}/${nextB}`);
      }
    }
  }
  return '';
}

function ordinal(n: number): string {
  const s = n % 100;
  if (s >= 11 && s <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}
