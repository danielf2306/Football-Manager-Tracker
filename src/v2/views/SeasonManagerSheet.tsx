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
import { ALL_KNOWN_COMPETITIONS, LEAGUE_COMPETITIONS, LEAGUE_FORMATS } from '@/src/leagues';
import { QUAL, type QualKey } from '@/src/leagueThemes';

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
  /** Active league name (detected from competitions). Drives the
   *  qualification rules editor's default rules + row count. */
  activeLeagueName?: string | null;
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
  /** Open the V9-style Season Review modal for the active season. */
  onReview?: () => void;
  onAchievements?: () => void;
  /** Open the V9 "What If — league only" points simulator. */
  onWhatIf?: () => void;
  /** Generate + download the season share-card PNG. */
  onShareCard?: () => void;
  /** Import matches into this season from a CSV file. */
  onImportCsv?: () => void;
  /** Open the V9 monthly-summary recap for this season. */
  onMonthlySummary?: () => void;
  /** Open the V9 season-level clutch-players breakdown. */
  onClutch?: () => void;
};

type Mode =
  | 'menu'
  | 'create'
  | 'end'
  | 'reopen'
  | 'competitions'
  | 'trophies'
  | 'qualifications';

export function SeasonManagerSheet({
  open,
  activeSave,
  activeSeason,
  existingSeasonNames,
  totalSeasonCount,
  activeLeagueName,
  onClose,
  onChanged,
  onCompare,
  onReview,
  onAchievements,
  onWhatIf,
  onShareCard,
  onImportCsv,
  onMonthlySummary,
  onClutch,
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
                    : mode === 'reopen'
                      ? 'Reopen season'
                      : mode === 'competitions'
                        ? 'Competitions'
                        : mode === 'trophies'
                          ? 'Trophies'
                          : 'Qualification rules'}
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
            hasLeague={!!activeLeagueName}
            onCreate={() => setMode('create')}
            onEnd={() => setMode('end')}
            onReopen={() => setMode('reopen')}
            onDelete={() => setConfirmingDelete(true)}
            onEditCompetitions={() => setMode('competitions')}
            onEditTrophies={() => setMode('trophies')}
            onEditQualifications={() => setMode('qualifications')}
            onCompare={
              onCompare
                ? () => {
                    onClose();
                    onCompare();
                  }
                : undefined
            }
            onReview={
              onReview
                ? () => {
                    onClose();
                    onReview();
                  }
                : undefined
            }
            onAchievements={
              onAchievements
                ? () => {
                    onClose();
                    onAchievements();
                  }
                : undefined
            }
            onWhatIf={
              onWhatIf
                ? () => {
                    onClose();
                    onWhatIf();
                  }
                : undefined
            }
            onShareCard={onShareCard}
            onImportCsv={onImportCsv}
            onMonthlySummary={onMonthlySummary ? () => { onClose(); onMonthlySummary(); } : undefined}
            onClutch={onClutch ? () => { onClose(); onClutch(); } : undefined}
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
        {mode === 'competitions' && activeSeason && (
          <CompetitionsForm
            seasonId={activeSeason.id}
            onCancel={() => setMode('menu')}
            onSaved={() => {
              showToast({ tone: 'success', message: 'Competitions saved' });
              onChanged();
              setMode('menu');
            }}
          />
        )}
        {mode === 'trophies' && activeSeason && (
          <TrophiesForm
            seasonId={activeSeason.id}
            onCancel={() => setMode('menu')}
            onSaved={() => {
              showToast({ tone: 'success', message: 'Trophies updated' });
              onChanged();
              setMode('menu');
            }}
          />
        )}
        {mode === 'qualifications' && activeSeason && (
          <QualificationsForm
            seasonId={activeSeason.id}
            leagueName={activeLeagueName ?? null}
            onCancel={() => setMode('menu')}
            onSaved={() => {
              showToast({ tone: 'success', message: 'Rules saved' });
              onChanged();
              setMode('menu');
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
  hasLeague,
  onCreate,
  onEnd,
  onReopen,
  onDelete,
  onEditCompetitions,
  onEditTrophies,
  onEditQualifications,
  onCompare,
  onReview,
  onAchievements,
  onWhatIf,
  onShareCard,
  onImportCsv,
  onMonthlySummary,
  onClutch,
}: {
  activeSeason: ActiveSeason | null;
  isEnded: boolean;
  totalSeasonCount: number;
  hasLeague: boolean;
  onCreate: () => void;
  onEnd: () => void;
  onReopen: () => void;
  onDelete: () => void;
  onEditCompetitions: () => void;
  onEditTrophies: () => void;
  onEditQualifications: () => void;
  onCompare?: () => void;
  onReview?: () => void;
  onAchievements?: () => void;
  onWhatIf?: () => void;
  onShareCard?: () => void;
  onImportCsv?: () => void;
  onMonthlySummary?: () => void;
  onClutch?: () => void;
}) {
  return (
    <div className="space-y-3">
      {activeSeason && (
        <KpiTile>
          <LabelTiny>Active season</LabelTiny>
          <p className="text-base font-bold text-[color:var(--ink)] mt-1">{activeSeason.name}</p>
          <p className="text-[11px] text-[color:var(--ink-3)] mt-0.5">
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

      {activeSeason && (
        <ActionRow
          title="Edit competitions"
          description="Pick which competitions this season includes — drives trophy + filter options."
          icon="🏟"
          onClick={onEditCompetitions}
        />
      )}

      {activeSeason && (
        <ActionRow
          title="Manage trophies"
          description="Add, edit, or remove the season's silverware and finishes."
          icon="🏆"
          onClick={onEditTrophies}
        />
      )}

      {activeSeason && hasLeague && (
        <ActionRow
          title="Qualification rules"
          description="Override the default Champion / CL / EL slots for this season's league."
          icon="🏅"
          onClick={onEditQualifications}
        />
      )}

      {activeSeason && onReview && (
        <ActionRow
          title="Season review"
          description="W/D/L · awards · trophies · per-competition leaders · delta vs last year."
          icon="🎯"
          onClick={onReview}
        />
      )}

      {activeSeason && onAchievements && (
        <ActionRow
          title="Achievements"
          description="Unlocked badges, in-progress targets, and the locked ones still to chase."
          icon="🏅"
          onClick={onAchievements}
        />
      )}

      {activeSeason && onMonthlySummary && (
        <ActionRow
          title="Monthly summary"
          description="Month-by-month recap — record, averages, Player of the Month, best & worst result."
          icon="🗓"
          onClick={onMonthlySummary}
        />
      )}

      {activeSeason && onClutch && (
        <ActionRow
          title="Clutch players"
          description="Who delivers late, scores winners, and shows up in the big games."
          icon="⚡"
          onClick={onClutch}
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

      {activeSeason && onWhatIf && (
        <ActionRow
          title="What if — league only"
          description="Flip any league result to W/D/L and watch your points total move."
          icon="✨"
          onClick={onWhatIf}
        />
      )}

      {activeSeason && onShareCard && (
        <ActionRow
          title="Share card (PNG)"
          description="Download a 1080×1080 image of this season's headline stats."
          icon="📸"
          onClick={onShareCard}
        />
      )}

      {activeSeason && onImportCsv && (
        <ActionRow
          title="Import matches (CSV)"
          description="Add matches from a CSV in the same shape as the Matches-tab export."
          icon="⬆"
          onClick={onImportCsv}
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
      className="w-full text-left flex items-center gap-3 px-3 py-3 rounded-lg bg-[color:var(--surface-2)] border border-[color:var(--line-soft)] hover:border-[color:var(--line)] hover:bg-white/[0.02] transition-colors"
    >
      <span
        aria-hidden="true"
        className={
          'w-9 h-9 rounded-md flex items-center justify-center text-lg font-bold shrink-0 ' +
          (tone === 'warning'
            ? 'bg-amber-500/10 text-[color:var(--gold)] border border-amber-500/30'
            : tone === 'destructive'
              ? 'bg-rose-500/10 text-[color:var(--neg)] border border-rose-500/30'
              : 'team-bg-soft team-text team-border border')
        }
      >
        {icon}
      </span>
      <div className="min-w-0">
        <p className="text-sm text-[color:var(--ink)] font-semibold">{title}</p>
        <p className="text-[11px] text-[color:var(--ink-3)] truncate">{description}</p>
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
        <span className="text-[10px] uppercase tracking-widest text-[color:var(--ink-3)] font-semibold">
          Season name
        </span>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. 26/27 Season"
          className="mt-1 w-full bg-[color:var(--surface-2)] border border-[color:var(--line-soft)] rounded-md px-3 py-2 text-sm text-[color:var(--ink)] focus:outline-none focus:border-[color:var(--line)]"
          autoFocus
        />
      </label>

      {error && (
        <p className="text-xs text-[color:var(--neg)] bg-rose-500/10 border border-rose-500/30 rounded-md px-3 py-2">
          {error}
        </p>
      )}

      <div className="flex gap-2 pt-1">
        <button
          type="button"
          onClick={onCancel}
          className="flex-1 px-3 py-2.5 rounded-md bg-[color:var(--surface-2)] border border-[color:var(--line-soft)] text-sm text-[color:var(--ink-2)] hover:text-[color:var(--ink)] hover:border-[color:var(--line)]"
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
      <p className="text-xs text-[color:var(--ink-2)]">
        Lock <span className="text-[color:var(--ink)] font-semibold">{season.name}</span>. You can
        still browse the season — new matches just won't go into it.
      </p>

      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-[color:var(--ink-3)] font-semibold">
          Final league position (optional)
        </span>
        <input
          type="number"
          min={1}
          max={50}
          value={position}
          onChange={(e) => setPosition(e.target.value)}
          placeholder="e.g. 4"
          className="mt-1 w-full bg-[color:var(--surface-2)] border border-[color:var(--line-soft)] rounded-md px-3 py-2 text-sm text-[color:var(--ink)] focus:outline-none focus:border-[color:var(--line)]"
          inputMode="numeric"
        />
      </label>

      {error && (
        <p className="text-xs text-[color:var(--neg)] bg-rose-500/10 border border-rose-500/30 rounded-md px-3 py-2">
          {error}
        </p>
      )}

      <div className="flex gap-2 pt-1">
        <button
          type="button"
          onClick={onCancel}
          className="flex-1 px-3 py-2.5 rounded-md bg-[color:var(--surface-2)] border border-[color:var(--line-soft)] text-sm text-[color:var(--ink-2)] hover:text-[color:var(--ink)] hover:border-[color:var(--line)]"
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
      <p className="text-xs text-[color:var(--ink-2)]">
        Unlock <span className="text-[color:var(--ink)] font-semibold">{season.name}</span> so you
        can keep entering matches into it.
      </p>

      {error && (
        <p className="text-xs text-[color:var(--neg)] bg-rose-500/10 border border-rose-500/30 rounded-md px-3 py-2">
          {error}
        </p>
      )}

      <div className="flex gap-2 pt-1">
        <button
          type="button"
          onClick={onCancel}
          className="flex-1 px-3 py-2.5 rounded-md bg-[color:var(--surface-2)] border border-[color:var(--line-soft)] text-sm text-[color:var(--ink-2)] hover:text-[color:var(--ink)] hover:border-[color:var(--line)]"
        >
          Back
        </button>
        <button
          type="button"
          onClick={handleSubmit}
          disabled={saving}
          className="flex-1 px-3 py-2.5 rounded-md bg-[var(--gold)] hover:bg-amber-600 text-sm text-[color:var(--ink)] font-semibold disabled:opacity-50"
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

/* ─── Competitions ────────────────────────────────────────────────────── */

function CompetitionsForm({
  seasonId,
  onCancel,
  onSaved,
}: {
  seasonId: number;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [extra, setExtra] = React.useState('');
  const [search, setSearch] = React.useState('');

  React.useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetch(`/api/seasons/${seasonId}/competitions`)
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((rows: Array<{ competition: string }>) => {
        if (cancelled) return;
        setSelected(new Set(rows.map((r) => r.competition)));
        setLoading(false);
      })
      .catch(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [seasonId]);

  const allOptions = React.useMemo(() => {
    const set = new Set<string>(ALL_KNOWN_COMPETITIONS);
    for (const c of selected) set.add(c); // include any non-canonical comps
    return [...set].sort();
  }, [selected]);

  // Filter for the search box: case-insensitive substring match. Selected
  // items that don't match the query stay above the list as compact chips
  // so the user can still un-tick them without clearing the search.
  const visibleOptions = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return allOptions;
    return allOptions.filter((c) => c.toLowerCase().includes(q));
  }, [allOptions, search]);
  const hiddenSelected = React.useMemo(() => {
    if (!search.trim()) return [] as string[];
    const visibleSet = new Set(visibleOptions);
    return [...selected].filter((c) => !visibleSet.has(c)).sort();
  }, [search, visibleOptions, selected]);

  const toggle = (c: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(c)) next.delete(c);
      else next.add(c);
      return next;
    });
  };

  const addExtra = () => {
    const v = extra.trim();
    if (!v) return;
    setSelected((prev) => new Set(prev).add(v));
    setExtra('');
  };

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/seasons/${seasonId}/competitions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ competitions: [...selected] }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || `HTTP ${res.status}`);
      }
      onSaved();
    } catch (e: any) {
      setError(e.message || 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-3">
      <p className="text-xs text-[color:var(--ink-2)]">
        Pick every competition that runs this season. Trophy results and the
        match-filter chips both use this list.
      </p>

      {loading ? (
        <p className="text-xs text-[color:var(--ink-3)]">Loading…</p>
      ) : (
        <>
          <div className="relative">
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`Search ${allOptions.length} competitions…`}
              aria-label="Search competitions"
              className="w-full bg-[color:var(--surface-2)] border border-[color:var(--line-soft)] rounded-md pl-3 pr-9 py-2 text-sm text-[color:var(--ink)] focus:outline-none focus:border-[color:var(--line)]"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[color:var(--ink-3)] hover:text-[color:var(--ink)] text-base leading-none px-1"
              >
                ✕
              </button>
            )}
          </div>

          {hiddenSelected.length > 0 && (
            <div className="text-[11px] text-[color:var(--ink-3)] -mt-1">
              <span className="mr-1">Selected outside this search:</span>
              {hiddenSelected.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => toggle(c)}
                  className="inline-flex items-center gap-1 mr-1.5 mb-1 px-2 py-0.5 rounded-full bg-[color:var(--surface-2)] border border-[color:var(--line-soft)] text-[color:var(--ink-2)] hover:text-[color:var(--ink)]"
                  title="Click to remove from this season"
                >
                  <span>{c}</span>
                  <span className="opacity-60">✕</span>
                </button>
              ))}
            </div>
          )}

          {visibleOptions.length === 0 ? (
            <p className="text-xs text-[color:var(--ink-3)] italic px-1 py-2">
              No competitions match "{search}". Add it as a custom competition below.
            </p>
          ) : (
            <div className="rounded-md border border-[color:var(--line-soft)] bg-[color:var(--surface-2)] max-h-72 overflow-y-auto divide-y divide-[color:var(--line-soft)]">
              {visibleOptions.map((c) => (
                <label
                  key={c}
                  className="flex items-center gap-2 px-3 py-2 cursor-pointer hover:bg-white/[0.03]"
                >
                  <input
                    type="checkbox"
                    checked={selected.has(c)}
                    onChange={() => toggle(c)}
                    className="accent-[color:var(--team)]"
                  />
                  <span className="text-sm text-[color:var(--ink)]">{c}</span>
                </label>
              ))}
            </div>
          )}
        </>
      )}

      <div className="grid grid-cols-[1fr_auto] gap-2">
        <input
          type="text"
          value={extra}
          onChange={(e) => setExtra(e.target.value)}
          placeholder="Add custom competition"
          className="bg-[color:var(--surface-2)] border border-[color:var(--line-soft)] rounded-md px-3 py-2 text-sm text-[color:var(--ink)] focus:outline-none focus:border-[color:var(--line)]"
        />
        <button
          type="button"
          onClick={addExtra}
          className="px-3 py-2 rounded-md bg-[color:var(--surface-2)] border border-[color:var(--line-soft)] text-sm text-[color:var(--ink-2)] hover:text-[color:var(--ink)] hover:border-[color:var(--line)]"
        >
          Add
        </button>
      </div>

      {error && (
        <p className="text-xs text-[color:var(--neg)] bg-rose-500/10 border border-rose-500/30 rounded-md px-3 py-2">
          {error}
        </p>
      )}

      <div className="flex gap-2 pt-1">
        <button
          type="button"
          onClick={onCancel}
          className="flex-1 px-3 py-2.5 rounded-md bg-[color:var(--surface-2)] border border-[color:var(--line-soft)] text-sm text-[color:var(--ink-2)] hover:text-[color:var(--ink)] hover:border-[color:var(--line)]"
        >
          Back
        </button>
        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="flex-1 px-3 py-2.5 rounded-md team-bg text-sm text-white font-semibold disabled:opacity-50"
        >
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>
    </div>
  );
}

/* ─── Trophies ────────────────────────────────────────────────────────── */

type SeasonTrophy = {
  id: number;
  competition: string;
  result: string;
  details: string | null;
};

const TROPHY_RESULTS: Array<{ value: string; label: string }> = [
  { value: 'winner', label: 'Winner' },
  { value: 'runner-up', label: 'Runner Up' },
  { value: 'semi-final', label: 'Semi-final' },
  { value: 'quarter-final', label: 'Quarter-final' },
  { value: 'round-of-16', label: 'Round of 16' },
  { value: 'playoff', label: 'Playoff' },
  { value: 'group-stage', label: 'Group / League stage' },
  { value: 'qualifying-round', label: 'Qualifying round' },
  { value: 'qualified', label: 'Qualified' },
  { value: 'not-qualified', label: 'Not qualified' },
  { value: 'other', label: 'Other' },
];

function ordinalLabel(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
}

function resultsForCompetition(competition: string) {
  if (!LEAGUE_COMPETITIONS.has(competition)) return TROPHY_RESULTS;
  // For leagues: Winner (1st), Runner Up (2nd), then every finishing
  // position 3..N based on the league size registered in LEAGUE_FORMATS
  // (falls back to 20 for unknown formats).
  const totalTeams = LEAGUE_FORMATS[competition]?.totalTeams ?? 20;
  const results: Array<{ value: string; label: string }> = [
    { value: 'winner', label: 'Winner (Champion)' },
    { value: 'runner-up', label: 'Runner Up (2nd)' },
  ];
  for (let pos = 3; pos <= totalTeams; pos++) {
    results.push({ value: `position-${pos}`, label: `${ordinalLabel(pos)} place` });
  }
  return results;
}

function TrophiesForm({
  seasonId,
  onCancel,
  onSaved,
}: {
  seasonId: number;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const [trophies, setTrophies] = React.useState<SeasonTrophy[]>([]);
  const [competitions, setCompetitions] = React.useState<string[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  // Draft for the inline add row.
  const [newCompetition, setNewCompetition] = React.useState('');
  const [newResult, setNewResult] = React.useState('winner');
  const [newDetails, setNewDetails] = React.useState('');

  React.useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetch(`/api/seasons/${seasonId}/trophies`).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); }),
      fetch(`/api/seasons/${seasonId}/competitions`).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); }),
    ])
      .then(([t, c]) => {
        if (cancelled) return;
        setTrophies(t as SeasonTrophy[]);
        // Only offer competitions that are actually configured for THIS
        // season. If the user wants a trophy for a competition they haven't
        // added yet, they add it via "Edit competitions" first.
        const seasonComps = Array.from(
          new Set((c as Array<{ competition: string }>).map((x) => x.competition)),
        );
        setCompetitions(seasonComps);
        setNewCompetition(seasonComps[0] ?? '');
        setLoading(false);
      })
      .catch(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [seasonId]);

  const handleAdd = async () => {
    if (!newCompetition.trim() || !newResult || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/seasons/${seasonId}/trophies`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          competition: newCompetition.trim(),
          result: newResult,
          details: newDetails.trim() || null,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      setTrophies(Array.isArray(json) ? (json as SeasonTrophy[]) : trophies);
      setNewDetails('');
    } catch (e: any) {
      setError(e.message || 'Add failed');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (trophyId: number) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/seasons/${seasonId}/trophies/${trophyId}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || `HTTP ${res.status}`);
      }
      setTrophies((prev) => prev.filter((t) => t.id !== trophyId));
    } catch (e: any) {
      setError(e.message || 'Delete failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <p className="text-xs text-[color:var(--ink-2)]">
        Record how each competition finished. Wins surface in the Records
        cabinet and the dashboard trophies strip.
      </p>

      {loading ? (
        <p className="text-xs text-[color:var(--ink-3)]">Loading…</p>
      ) : trophies.length === 0 ? (
        <p className="text-xs text-[color:var(--ink-3)] italic">No trophies recorded yet.</p>
      ) : (
        <ul className="divide-y divide-[color:var(--line-soft)] rounded-md border border-[color:var(--line-soft)] bg-[color:var(--surface-2)]">
          {trophies.map((t) => (
            <li
              key={t.id}
              className="flex items-center gap-2 px-3 py-2"
            >
              <div className="min-w-0 flex-1">
                <p className="text-sm text-[color:var(--ink)] truncate font-semibold">
                  {t.competition}
                </p>
                <p className="text-[11px] text-[color:var(--ink-3)] truncate">
                  {labelForResult(t.result)}
                  {t.details ? ` · ${t.details}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleDelete(t.id)}
                aria-label="Remove trophy"
                className="w-7 h-7 rounded-md bg-rose-500/10 border border-rose-500/30 text-rose-300 hover:text-[color:var(--ink)] hover:bg-rose-500/20 text-xs"
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="space-y-2 rounded-md border border-dashed border-[color:var(--line)] p-3">
        <p className="text-[10px] uppercase tracking-widest text-[color:var(--ink-3)] font-semibold">
          Add trophy
        </p>
        {competitions.length === 0 ? (
          <p className="text-xs text-[color:var(--ink-3)] italic">
            No competitions configured for this season yet — add one from
            "Edit competitions" first.
          </p>
        ) : (
          <>
            <select
              value={newCompetition}
              onChange={(e) => {
                const next = e.target.value;
                setNewCompetition(next);
                if (!resultsForCompetition(next).some((r) => r.value === newResult)) {
                  setNewResult('winner');
                }
              }}
              className="w-full bg-[color:var(--surface-2)] border border-[color:var(--line-soft)] rounded-md px-3 py-2 text-sm text-[color:var(--ink)] focus:outline-none focus:border-[color:var(--line)]"
            >
              {competitions.map((c) => (
                <option key={c} value={c} className="bg-[color:var(--surface-2)]">
                  {c}
                </option>
              ))}
            </select>
            <select
              value={newResult}
              onChange={(e) => setNewResult(e.target.value)}
              className="w-full bg-[color:var(--surface-2)] border border-[color:var(--line-soft)] rounded-md px-3 py-2 text-sm text-[color:var(--ink)] focus:outline-none focus:border-[color:var(--line)]"
            >
              {resultsForCompetition(newCompetition).map((r) => (
                <option key={r.value} value={r.value} className="bg-[color:var(--surface-2)]">
                  {r.label}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={newDetails}
              onChange={(e) => setNewDetails(e.target.value)}
              placeholder="Details (optional, e.g. final vs X)"
              className="w-full bg-[color:var(--surface-2)] border border-[color:var(--line-soft)] rounded-md px-3 py-2 text-sm text-[color:var(--ink)] focus:outline-none focus:border-[color:var(--line)]"
            />
            <button
              type="button"
              onClick={handleAdd}
              disabled={busy || !newCompetition}
              className="w-full px-3 py-2 rounded-md team-bg text-sm text-white font-semibold disabled:opacity-50"
            >
              {busy ? 'Working…' : '+ Add trophy'}
            </button>
          </>
        )}
      </div>

      {error && (
        <p className="text-xs text-[color:var(--neg)] bg-rose-500/10 border border-rose-500/30 rounded-md px-3 py-2">
          {error}
        </p>
      )}

      <div className="flex gap-2 pt-1">
        <button
          type="button"
          onClick={onCancel}
          className="flex-1 px-3 py-2.5 rounded-md bg-[color:var(--surface-2)] border border-[color:var(--line-soft)] text-sm text-[color:var(--ink-2)] hover:text-[color:var(--ink)] hover:border-[color:var(--line)]"
        >
          Back
        </button>
        <button
          type="button"
          onClick={onSaved}
          className="flex-1 px-3 py-2.5 rounded-md team-bg text-sm text-white font-semibold"
        >
          Done
        </button>
      </div>
    </div>
  );
}

function labelForResult(value: string): string {
  const known = TROPHY_RESULTS.find((r) => r.value === value);
  if (known) return known.label;
  // Position-N tokens: 1 = Winner, 2 = Runner Up, 3+ = "3rd place" etc.
  const m = /^position-(\d+)$/.exec(value);
  if (m) {
    const n = Number(m[1]);
    if (n === 1) return 'Winner';
    if (n === 2) return 'Runner Up';
    return `${ordinalLabel(n)} place`;
  }
  return value;
}

/* ─── Qualification rules ─────────────────────────────────────────────── */

const QUAL_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: '— Use default —' },
  { value: 'None', label: '— None —' },
  ...(Object.entries(QUAL) as Array<[QualKey, { label: string }]>).map(
    ([, q]) => ({ value: q.label, label: q.label }),
  ),
];

function QualificationsForm({
  seasonId,
  leagueName,
  onCancel,
  onSaved,
}: {
  seasonId: number;
  leagueName: string | null;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const fmt = leagueName ? LEAGUE_FORMATS[leagueName] : undefined;
  const totalTeams = fmt?.totalTeams ?? 20;
  const defaults = fmt?.defaultRules ?? {};

  // Sparse map: position → override value. Empty / missing means "use the
  // default" (which is what the standings already paint without any rules).
  const [overrides, setOverrides] = React.useState<Record<number, string>>({});
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetch(`/api/seasons/${seasonId}/league-qualifications`)
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((json: { rules: Array<{ position: number; competition: string }> }) => {
        if (cancelled) return;
        const map: Record<number, string> = {};
        for (const r of json.rules ?? []) map[r.position] = r.competition;
        setOverrides(map);
        setLoading(false);
      })
      .catch(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [seasonId]);

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      // Send only non-default, non-empty overrides; the backend wipes the
      // existing rule set and inserts whatever we hand it.
      const rules = Object.entries(overrides)
        .filter(([, v]) => v && v !== '')
        .map(([pos, v]) => ({ position: Number(pos), competition: v }));
      const res = await fetch(`/api/seasons/${seasonId}/league-qualifications`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rules }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || `HTTP ${res.status}`);
      }
      onSaved();
    } catch (e: any) {
      setError(e.message || 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const positions = Array.from({ length: totalTeams }, (_, i) => i + 1);

  return (
    <div className="space-y-3">
      <p className="text-xs text-[color:var(--ink-2)]">
        Override the league's default qualification for this season only.
        Leave a position at "Use default" to fall back to the standard rule.
      </p>

      {leagueName ? (
        <p className="text-[11px] text-[color:var(--ink-3)]">
          League: <span className="text-[color:var(--ink)]">{leagueName}</span> · {totalTeams} teams
        </p>
      ) : (
        <p className="text-[11px] text-[color:var(--gold)] bg-amber-500/10 border border-amber-500/30 rounded-md px-3 py-2">
          League not detected yet. Pick competitions first so the rules editor
          knows which league this season runs in.
        </p>
      )}

      {loading ? (
        <p className="text-xs text-[color:var(--ink-3)]">Loading…</p>
      ) : (
        <div className="max-h-80 overflow-y-auto rounded-md border border-[color:var(--line-soft)] divide-y divide-[color:var(--line-soft)]">
          {positions.map((p) => {
            const def = defaults[p];
            const value = overrides[p] ?? '';
            return (
              <div
                key={p}
                className="grid grid-cols-[44px_1fr] gap-2 px-3 py-2 items-center bg-[color:var(--surface-2)]"
              >
                <span className="text-xs text-[color:var(--ink-2)] tabular-nums font-semibold">
                  #{p}
                </span>
                <select
                  value={value}
                  onChange={(e) =>
                    setOverrides((prev) => ({ ...prev, [p]: e.target.value }))
                  }
                  className="bg-[color:var(--field)] border border-[color:var(--line-soft)] rounded px-2 py-1.5 text-xs text-[color:var(--ink)] focus:outline-none focus:border-[color:var(--line)]"
                >
                  {QUAL_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value} className="bg-[color:var(--surface-2)]">
                      {opt.value === '' && def
                        ? `— Default: ${def} —`
                        : opt.label}
                    </option>
                  ))}
                </select>
              </div>
            );
          })}
        </div>
      )}

      {error && (
        <p className="text-xs text-[color:var(--neg)] bg-rose-500/10 border border-rose-500/30 rounded-md px-3 py-2">
          {error}
        </p>
      )}

      <div className="flex gap-2 pt-1">
        <button
          type="button"
          onClick={onCancel}
          className="flex-1 px-3 py-2.5 rounded-md bg-[color:var(--surface-2)] border border-[color:var(--line-soft)] text-sm text-[color:var(--ink-2)] hover:text-[color:var(--ink)] hover:border-[color:var(--line)]"
        >
          Back
        </button>
        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="flex-1 px-3 py-2.5 rounded-md team-bg text-sm text-white font-semibold disabled:opacity-50"
        >
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>
    </div>
  );
}
