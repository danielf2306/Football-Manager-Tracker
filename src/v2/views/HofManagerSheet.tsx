import * as React from 'react';
import {
  Sheet,
  SheetTitle,
  SheetDescription,
  SheetCloseButton,
} from '@/src/components/ui/Sheet';
import { ConfirmDialog } from '@/src/components/ui/ConfirmDialog';
import { LabelTiny } from '@/src/components/ui/LabelTiny';
import { useToast } from '../hooks/ToastProvider';
import { COUNTRIES } from '@/src/leagues';
import { EditPlayerSheet, type EditablePlayer } from './EditPlayerSheet';
import { PlayerProfileSheet } from './PlayerProfileSheet';

/* Country-aware trophy list — mirrors the V9 "Add Trophy" dropdown so the
   slug we store matches the seed / FM-import convention the server groups by. */
function slugForTrophyCompetition(country: string | undefined, comp: string): string {
  if (country === 'Israel') {
    if (comp === "Ligat Ha'Al") return 'trophy_league';
    if (comp === 'State Cup') return 'trophy_cup';
    if (comp === 'Toto Cup') return 'trophy_toto';
    if (comp === 'Super Cup') return 'trophy_super';
  }
  return 'trophy_' + comp.toLowerCase().replace(/\s+/g, '_').replace(/[^a-z0-9_]/g, '');
}

const TEAM_COUNTRY_MAP: Record<string, string> = (() => {
  const map: Record<string, string> = {};
  for (const [country, data] of Object.entries(COUNTRIES)) {
    for (const team of data.teams) map[team] = country;
  }
  return map;
})();

function getAvailableTrophiesForCountry(
  country: string | undefined,
): { slug: string; label: string }[] {
  const c = country ? COUNTRIES[country] : null;
  if (!c) {
    return [
      { slug: 'trophy_league', label: "Ligat Ha'Al" },
      { slug: 'trophy_cup', label: 'State Cup' },
      { slug: 'trophy_toto', label: 'Toto Cup' },
      { slug: 'trophy_super', label: 'Super Cup' },
    ];
  }
  const comps: string[] = [...Object.keys(c.leagues), ...c.cups, ...c.superCups];
  return comps.map((comp) => ({ slug: slugForTrophyCompetition(country, comp), label: comp }));
}

/* ──────────────────────────────────────────────────────────────────────────
   HofManagerSheet — CRUD for every Hall-of-Fame category of the active
   club:

     #15 Top scorers / Top assisters / Most appearances / Legends
     #16 Trophy cabinet — seeded historical years (comma-separated) plus
         the FM years the server merges in automatically.

   The Records tab opens this sheet via a Manage button so the public
   leaderboards stay read-only and the edit affordances live on a single
   focused surface.
   ────────────────────────────────────────────────────────────────────── */

const PLAYER_CATEGORIES = [
  { id: 'top_scorer', label: 'Top scorers', valueLabel: 'Goals' },
  { id: 'top_assister', label: 'Top assisters', valueLabel: 'Assists' },
  { id: 'most_appearances', label: 'Most apps', valueLabel: 'Apps' },
  { id: 'legend', label: 'Legends', valueLabel: 'Honours' },
] as const;

// The three numeric player records each get a viewing tab, but adding /
// editing happens on one shared "Add player" form (name + goals + assists +
// apps), which writes all three entries at once.
const STAT_CATEGORIES = ['top_scorer', 'top_assister', 'most_appearances'] as const;
type StatCategory = (typeof STAT_CATEGORIES)[number];
const isStatCategory = (c: Category): c is StatCategory =>
  (STAT_CATEGORIES as readonly string[]).includes(c);

type Category = StatCategory | 'legend' | 'trophy' | 'record';

type RawEntry = {
  id: number;
  team_name: string;
  category: string;
  player_name: string | null;
  value: string | null;
  numeric_value: number | null;
  detail: string | null;
  shirt_number: number | null;
  is_from_fm: number;
  sort_order: number | null;
};

// One row per player, aggregating their goals / assists / apps entries.
type PlayerRow = {
  name: string;
  shirt: number | null;
  detail: string | null;
  goals: number;
  assists: number;
  apps: number;
  ids: Partial<Record<StatCategory, number>>;
};

function mergePlayers(entries: RawEntry[]): Map<string, PlayerRow> {
  const map = new Map<string, PlayerRow>();
  for (const e of entries) {
    if (!STAT_CATEGORIES.includes(e.category as StatCategory) || !e.player_name) continue;
    const row =
      map.get(e.player_name) ??
      { name: e.player_name, shirt: null, detail: null, goals: 0, assists: 0, apps: 0, ids: {} };
    const num = e.numeric_value != null ? Number(e.numeric_value) : 0;
    if (e.category === 'top_scorer') { row.goals = num; row.ids.top_scorer = e.id; }
    else if (e.category === 'top_assister') { row.assists = num; row.ids.top_assister = e.id; }
    else if (e.category === 'most_appearances') { row.apps = num; row.ids.most_appearances = e.id; }
    if (e.shirt_number != null) row.shirt = e.shirt_number;
    if (e.detail && !row.detail) row.detail = e.detail;
    map.set(e.player_name, row);
  }
  return map;
}

// A merged leaderboard row (manual real-world total + the current save's FM
// total combined), normalised across the three stat categories.
type StatItem = {
  name: string;
  total: number;
  realWorld: number;
  fm: number;
  shirt: number | null;
};

type HofResponse = {
  rawEntries: RawEntry[];
  topScorers?: { name: string; goals: number; realWorldGoals: number; fmGoals: number; shirtNumber: number | null }[];
  topAssisters?: { name: string; assists: number; realWorldAssists: number; fmAssists: number; shirtNumber: number | null }[];
  mostAppearances?: { name: string; apps: number; realWorldApps: number; fmApps: number; shirtNumber: number | null }[];
};

function normaliseStatLists(json: HofResponse): Record<StatCategory, StatItem[]> {
  return {
    top_scorer: (json.topScorers ?? []).map((s) => ({
      name: s.name, total: s.goals, realWorld: s.realWorldGoals, fm: s.fmGoals, shirt: s.shirtNumber ?? null,
    })),
    top_assister: (json.topAssisters ?? []).map((s) => ({
      name: s.name, total: s.assists, realWorld: s.realWorldAssists, fm: s.fmAssists, shirt: s.shirtNumber ?? null,
    })),
    most_appearances: (json.mostAppearances ?? []).map((s) => ({
      name: s.name, total: s.apps, realWorld: s.realWorldApps, fm: s.fmApps, shirt: s.shirtNumber ?? null,
    })),
  };
}

export type HofManagerSheetProps = {
  open: boolean;
  teamName: string;
  saveId: number;
  onClose: () => void;
  onChanged: () => void;
};

export function HofManagerSheet({
  open,
  teamName,
  saveId,
  onClose,
  onChanged,
}: HofManagerSheetProps) {
  const [activeCategory, setActiveCategory] =
    React.useState<Category>('top_scorer');
  const [entries, setEntries] = React.useState<RawEntry[]>([]);
  const [statLists, setStatLists] = React.useState<Record<StatCategory, StatItem[]>>({
    top_scorer: [],
    top_assister: [],
    most_appearances: [],
  });
  const [loading, setLoading] = React.useState(false);
  const [editing, setEditing] = React.useState<RawEntry | PlayerRow | 'new' | null>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<{ ids: number[]; label: string } | null>(null);
  const [deleting, setDeleting] = React.useState(false);
  const [profilePlayer, setProfilePlayer] = React.useState<EditablePlayer | null>(null);
  const [profileLoading, setProfileLoading] = React.useState(false);
  const profileLoadingRef = React.useRef(false);
  const [profileViewName, setProfileViewName] = React.useState<string | null>(null);
  const { showToast } = useToast();

  const fetchPlayerRecord = React.useCallback(
    async (name: string): Promise<EditablePlayer | null> => {
      const res = await fetch(
        `/api/players/${encodeURIComponent(name)}/seasons?saveId=${saveId}`,
      );
      if (!res.ok) return null;
      const d = await res.json();
      if (d?.playerId == null) return null;
      return {
        id: d.playerId,
        name: d.playerName ?? name,
        position: d.position ?? null,
        secondary_positions: d.secondary_positions ?? null,
        retired: d.retired ?? 0,
        is_youth: d.is_youth ?? 0,
        birth_date: d.birth_date ?? null,
        shirt_number: d.shirt_number ?? null,
        realWorld: d.realWorld ?? { goals: 0, assists: 0, apps: 0 },
        is_legend: d.is_legend ?? 0,
        legend_entry_id: d.legend_entry_id ?? null,
        alerts_muted: d.alerts_muted ?? 0,
      };
    },
    [saveId],
  );

  // Open the full profile editor for a Hall-of-Fame player. HoF entries are
  // name-only, so resolve the name to a players row — creating a stub via
  // /api/player-rename if the legend has never appeared in a tracked match
  // (mirrors how V9's HoF player card persists positions / birth date).
  const openProfile = React.useCallback(
    async (name: string) => {
      if (!name || profileLoadingRef.current) return;
      profileLoadingRef.current = true;
      setProfileLoading(true);
      try {
        let rec = await fetchPlayerRecord(name);
        if (!rec) {
          await fetch('/api/player-rename', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ oldName: name, retired: 0 }),
          });
          rec = await fetchPlayerRecord(name);
        }
        if (!rec) throw new Error('Could not load this player');
        setProfilePlayer(rec);
      } catch (e: any) {
        showToast({ tone: 'error', message: e.message || 'Could not open profile' });
      } finally {
        profileLoadingRef.current = false;
        setProfileLoading(false);
      }
    },
    [fetchPlayerRecord, showToast],
  );

  const refetch = React.useCallback(async () => {
    if (!teamName) return;
    setLoading(true);
    try {
      const res = await fetch(
        `/api/hall-of-fame/${encodeURIComponent(teamName)}?saveId=${saveId}`,
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as HofResponse;
      setEntries(json.rawEntries ?? []);
      setStatLists(normaliseStatLists(json));
    } catch (e: any) {
      showToast({ tone: 'error', message: e.message || 'Load failed' });
    } finally {
      setLoading(false);
    }
  }, [teamName, saveId, showToast]);

  // Refetch every time the sheet opens — keeps the list in sync with edits
  // made elsewhere (FM imports, V9 sessions, etc.) while it's been closed.
  React.useEffect(() => {
    if (open) refetch();
    else setEditing(null);
  }, [open, refetch]);

  // "trophy" matches the trophy_ prefix; legend / record are exact matches.
  const filtered = React.useMemo(
    () => entries.filter((e) => e.category === activeCategory),
    [entries, activeCategory],
  );
  const trophyEntries = React.useMemo(
    () => entries.filter((e) => (e.category ?? '').startsWith('trophy_')),
    [entries],
  );
  // Name → the player's manually-entered real-world totals + entry ids, used
  // to prefill the editor and to know which rows have a deletable manual row.
  const playersByName = React.useMemo(() => mergePlayers(entries), [entries]);
  // Name → the player's legend entry id (so the player form can toggle it).
  const legendIdByName = React.useMemo(() => {
    const map = new Map<string, number>();
    for (const e of entries) {
      if (e.category === 'legend' && e.player_name) map.set(e.player_name, e.id);
    }
    return map;
  }, [entries]);

  const handleDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      for (const id of deleteTarget.ids) {
        const res = await fetch(`/api/hall-of-fame/${id}`, { method: 'DELETE' });
        if (!res.ok) {
          const j = await res.json().catch(() => ({}));
          throw new Error(j.error || `HTTP ${res.status}`);
        }
      }
      showToast({ tone: 'success', message: 'Entry deleted' });
      setDeleteTarget(null);
      onChanged();
      refetch();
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
        desktopWidth={520}
        ariaLabel="Manage Hall of Fame"
        header={
          <>
            <div className="min-w-0">
              <SheetTitle>
                {editing
                  ? `${editing === 'new' ? 'Add' : 'Edit'} ${isStatCategory(activeCategory) ? 'player' : activeCategory === 'trophy' ? 'trophy' : activeCategory === 'record' ? 'record' : 'legend'}`
                  : 'Hall of Fame'}
              </SheetTitle>
              <SheetDescription>{teamName}</SheetDescription>
            </div>
            <SheetCloseButton>✕</SheetCloseButton>
          </>
        }
      >
        {editing ? (
          isStatCategory(activeCategory) ? (
            <PlayerForm
              initial={editing === 'new' ? null : (editing as PlayerRow)}
              teamName={teamName}
              legendId={
                editing && editing !== 'new'
                  ? legendIdByName.get((editing as PlayerRow).name) ?? null
                  : null
              }
              onCancel={() => setEditing(null)}
              onSaved={() => {
                setEditing(null);
                onChanged();
                refetch();
              }}
            />
          ) : (
            <EntryForm
              initial={editing === 'new' ? null : (editing as RawEntry)}
              category={activeCategory}
              teamName={teamName}
              onCancel={() => setEditing(null)}
              onSaved={() => {
                setEditing(null);
                onChanged();
                refetch();
              }}
            />
          )
        ) : (
          <div className="p-4 space-y-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {PLAYER_CATEGORIES.map((c) => (
                <CategoryChip
                  key={c.id}
                  label={c.label}
                  active={activeCategory === c.id}
                  onClick={() => setActiveCategory(c.id)}
                />
              ))}
              <CategoryChip label="Trophies" active={activeCategory === 'trophy'} onClick={() => setActiveCategory('trophy')} />
              <CategoryChip label="Records" active={activeCategory === 'record'} onClick={() => setActiveCategory('record')} />
            </div>

            <button
              type="button"
              onClick={() => setEditing('new')}
              className="w-full px-3 py-2 rounded-md border border-dashed border-[color:var(--line)] text-xs uppercase tracking-widest font-semibold text-[color:var(--ink-2)] hover:text-[color:var(--ink)] hover:border-[color:var(--line)]"
            >
              + Add{' '}
              {isStatCategory(activeCategory)
                ? 'player'
                : activeCategory === 'trophy'
                  ? 'trophy'
                  : activeCategory === 'record'
                    ? 'record'
                    : 'legend'}
            </button>

            {loading ? (
              <p className="text-center text-[11px] text-[color:var(--ink-3)] py-6">Loading…</p>
            ) : isStatCategory(activeCategory) ? (
              (() => {
                const statCat = activeCategory;
                const list = statLists[statCat];
                if (list.length === 0) {
                  return (
                    <p className="text-center text-[11px] text-[color:var(--ink-3)] py-6">
                      No players yet. Add real-world totals above — FM players from
                      this save appear here automatically.
                    </p>
                  );
                }
                return (
                  <ul className="divide-y divide-[color:var(--line-soft)] rounded-md border border-[color:var(--line-soft)] overflow-hidden">
                    {list.slice(0, 10).map((item, i) => {
                      const manual = playersByName.get(item.name);
                      const manualId = manual?.ids[statCat];
                      const hasFm = item.fm > 0;
                      const hasRw = item.realWorld > 0;
                      const splitParts = [
                        hasFm ? `${item.fm} FM Stats` : null,
                        hasRw ? `${item.realWorld} real-world` : null,
                      ]
                        .filter(Boolean)
                        .join(' · ');
                      return (
                        <li
                          key={`${item.name}-${i}`}
                          className="flex items-center gap-3 px-3 py-2.5 bg-[color:var(--surface-2)]"
                        >
                          <span className="text-[11px] font-bold tabular-nums text-[color:var(--ink-3)] w-5 text-right">
                            {i + 1}
                          </span>
                          <button
                            type="button"
                            onClick={() => setProfileViewName(item.name)}
                            className="flex-1 min-w-0 text-left"
                            aria-label={`Open ${item.name}`}
                          >
                            <p
                              className={
                                'text-sm font-semibold truncate ' +
                                (hasFm ? 'team-text' : 'text-[color:var(--ink)]')
                              }
                            >
                              {item.name}
                              {hasFm && <span className="team-text" title="Includes stats from the save"> ★</span>}
                              {item.shirt != null && (
                                <span className="ml-1.5 text-[10px] text-[color:var(--ink-3)] font-normal">#{item.shirt}</span>
                              )}
                            </p>
                            <p className="text-[10px] text-[color:var(--ink-3)] truncate tabular-nums">
                              {splitParts}
                            </p>
                          </button>
                          <span
                            className={
                              'text-sm font-bold tabular-nums shrink-0 ' +
                              (hasFm ? 'team-text' : 'text-[color:var(--ink)]')
                            }
                          >
                            {item.total}
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => openProfile(item.name)}
                              disabled={profileLoading}
                              aria-label="Edit player profile"
                              title="Edit player profile (positions, birth date, transfers…)"
                              className="text-[color:var(--ink-3)] hover:text-[color:var(--ink)] text-xs px-1.5 py-1 disabled:opacity-50"
                            >
                              👤
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setEditing(
                                  manual ?? {
                                    name: item.name,
                                    shirt: item.shirt,
                                    detail: null,
                                    goals: 0,
                                    assists: 0,
                                    apps: 0,
                                    ids: {},
                                  },
                                )
                              }
                              aria-label="Edit real-world totals"
                              title="Edit real-world goals / assists / apps"
                              className="text-[color:var(--ink-3)] hover:text-[color:var(--ink)] text-xs px-1.5 py-1"
                            >
                              ✎
                            </button>
                            {manualId != null && (
                              <button
                                type="button"
                                onClick={() => setDeleteTarget({ ids: [manualId], label: item.name })}
                                aria-label="Delete real-world entry"
                                title="Remove the real-world entry (FM total stays)"
                                className="text-[color:var(--ink-3)] hover:text-[color:var(--neg)] text-xs px-1.5 py-1"
                              >
                                ✕
                              </button>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                );
              })()
            ) : (
              (() => {
                const list = activeCategory === 'trophy' ? trophyEntries : filtered;
                if (list.length === 0) {
                  return (
                    <p className="text-center text-[11px] text-[color:var(--ink-3)] py-6">
                      Nothing seeded yet. Add the first entry above.
                    </p>
                  );
                }
                return (
                  <ul className="divide-y divide-[color:var(--line-soft)] rounded-md border border-[color:var(--line-soft)] overflow-hidden">
                    {list.map((e) => (
                      <li key={e.id} className="flex items-start gap-3 px-3 py-2.5 bg-[color:var(--surface-2)]">
                        {activeCategory === 'legend' && e.player_name ? (
                          <button
                            type="button"
                            onClick={() => setProfileViewName(e.player_name!)}
                            className="flex-1 min-w-0 text-left"
                            aria-label={`Open ${e.player_name}`}
                          >
                            <p className="text-sm text-[color:var(--ink)] font-semibold truncate">
                              {e.player_name}
                              {e.shirt_number != null && (
                                <span className="ml-1.5 text-[10px] text-[color:var(--ink-3)] font-normal">#{e.shirt_number}</span>
                              )}
                            </p>
                            <p className="text-[10px] text-[color:var(--ink-3)] truncate">
                              {rwPreview(playersByName.get(e.player_name)) ||
                                summary(activeCategory, e)}
                            </p>
                          </button>
                        ) : (
                          <div className="flex-1 min-w-0">
                            <p className="text-sm text-[color:var(--ink)] font-semibold truncate">
                              {e.player_name ?? e.value ?? '—'}
                              {e.shirt_number != null && (
                                <span className="ml-1.5 text-[10px] text-[color:var(--ink-3)]">#{e.shirt_number}</span>
                              )}
                            </p>
                            <p className="text-[10px] text-[color:var(--ink-3)] truncate">
                              {summary(activeCategory, e)}
                            </p>
                          </div>
                        )}
                        <div className="flex items-center gap-1 shrink-0">
                          {activeCategory === 'legend' && e.player_name && (
                            <button
                              type="button"
                              onClick={() => openProfile(e.player_name!)}
                              disabled={profileLoading}
                              aria-label="Edit player profile"
                              title="Edit player profile (positions, birth date, transfers…)"
                              className="text-[color:var(--ink-3)] hover:text-[color:var(--ink)] text-xs px-1.5 py-1 disabled:opacity-50"
                            >
                              👤
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setEditing(e)}
                            aria-label="Edit"
                            className="text-[color:var(--ink-3)] hover:text-[color:var(--ink)] text-xs px-1.5 py-1"
                          >
                            ✎
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setDeleteTarget({ ids: [e.id], label: e.player_name ?? e.value ?? 'entry' })
                            }
                            aria-label="Delete"
                            className="text-[color:var(--ink-3)] hover:text-[color:var(--neg)] text-xs px-1.5 py-1"
                          >
                            ✕
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                );
              })()
            )}
          </div>
        )}
      </Sheet>

      <ConfirmDialog
        open={deleteTarget != null}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        tone="destructive"
        icon="🗑"
        title={deleteTarget ? `Delete ${deleteTarget.label}?` : 'Delete this entry?'}
        description="The Hall-of-Fame row is permanently removed from this club. FM-derived data (from current saves) is still merged automatically and won't be affected."
        confirmLabel={deleting ? 'Deleting…' : 'Delete'}
      />

      <EditPlayerSheet
        open={profilePlayer != null}
        player={profilePlayer}
        saveId={saveId}
        teamName={teamName}
        activeSeasonId={null}
        activeSeasonName={null}
        onClose={() => setProfilePlayer(null)}
        onUpdated={() => {
          setProfilePlayer(null);
          onChanged();
          refetch();
        }}
      />

      <PlayerProfileSheet
        player={profileViewName ? { name: profileViewName, position: null } : null}
        saveId={saveId}
        onClose={() => setProfileViewName(null)}
        onPlayerUpdated={() => {
          onChanged();
          refetch();
        }}
      />
    </>
  );
}

// Real-world G/A/Apps preview for a legend — pulled from the player's
// top_scorer / top_assister / most_appearances entries (zeros omitted).
function rwPreview(row: PlayerRow | undefined): string {
  if (!row) return '';
  const parts: string[] = [];
  if (row.goals > 0) parts.push(`${row.goals}G`);
  if (row.assists > 0) parts.push(`${row.assists}A`);
  if (row.apps > 0) parts.push(`${row.apps} apps`);
  return parts.join(' · ');
}

function summary(category: Category, e: RawEntry): string {
  if (category === 'trophy') {
    const years = e.detail?.trim() ?? '';
    return years ? `Years: ${years}` : 'No years recorded';
  }
  if (category === 'record') {
    const num = e.numeric_value != null ? Number(e.numeric_value) : null;
    return (
      [num != null && num !== 0 ? String(num) : null, e.detail].filter(Boolean).join(' · ') || '—'
    );
  }
  const num = e.numeric_value != null ? Number(e.numeric_value) : null;
  const valueLabel = PLAYER_CATEGORIES.find(
    (c) => c.id === category,
  )?.valueLabel.toLowerCase();
  const numPart = num != null && num > 0 ? `${num} ${valueLabel}` : null;
  return [numPart, e.detail].filter(Boolean).join(' · ') || '—';
}

function CategoryChip({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  key?: React.Key;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={
        'px-2.5 py-1 rounded-md text-[10px] uppercase tracking-widest font-semibold border ' +
        (active
          ? 'team-bg-soft team-text team-border'
          : 'bg-[color:var(--surface-2)] border-[color:var(--line-soft)] text-[color:var(--ink-2)] hover:text-[color:var(--ink)] hover:border-[color:var(--line)]')
      }
    >
      {label}
    </button>
  );
}

/* ─── Player form — one player, all three stat records at once ─────────── */

const HOF_INPUT_CLASS =
  'w-full bg-[color:var(--field)] border border-[color:var(--line-soft)] rounded-md px-3 py-2 text-sm text-[color:var(--ink)] focus:outline-none focus:border-[color:var(--line)]';

function PlayerForm({
  initial,
  teamName,
  legendId,
  onCancel,
  onSaved,
}: {
  initial: PlayerRow | null;
  teamName: string;
  legendId: number | null;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = React.useState(initial?.name ?? '');
  const [goals, setGoals] = React.useState(
    initial && initial.goals > 0 ? String(initial.goals) : '',
  );
  const [assists, setAssists] = React.useState(
    initial && initial.assists > 0 ? String(initial.assists) : '',
  );
  const [apps, setApps] = React.useState(
    initial && initial.apps > 0 ? String(initial.apps) : '',
  );
  const [detail, setDetail] = React.useState(initial?.detail ?? '');
  const [shirtNumber, setShirtNumber] = React.useState(
    initial?.shirt != null ? String(initial.shirt) : '',
  );
  const [isLegend, setIsLegend] = React.useState(legendId != null);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const handleSave = async () => {
    if (saving) return;
    setError(null);
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Player name is required.');
      return;
    }
    const g = Number(goals) || 0;
    const a = Number(assists) || 0;
    const ap = Number(apps) || 0;
    if (!initial && g <= 0 && a <= 0 && ap <= 0) {
      setError('Enter at least one of goals, assists or appearances.');
      return;
    }
    const renamed = !!initial && initial.name !== trimmed;
    const shirt = shirtNumber.trim() ? Number(shirtNumber) : null;
    const det = detail.trim() || null;
    const stats: { cat: StatCategory; val: number }[] = [
      { cat: 'top_scorer', val: g },
      { cat: 'top_assister', val: a },
      { cat: 'most_appearances', val: ap },
    ];
    setSaving(true);
    try {
      for (const s of stats) {
        const existingId = initial?.ids[s.cat];
        if (s.val > 0) {
          const res = await fetch(`/api/hall-of-fame/${encodeURIComponent(teamName)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              category: s.cat,
              playerName: trimmed,
              value: trimmed,
              numericValue: s.val,
              detail: det,
              shirtNumber: shirt,
              isFromFm: false,
            }),
          });
          if (!res.ok) {
            const j = await res.json().catch(() => ({}));
            throw new Error(j.error || `HTTP ${res.status}`);
          }
          // Renaming creates fresh rows under the new name; drop the old one.
          if (renamed && existingId != null) {
            await fetch(`/api/hall-of-fame/${existingId}`, { method: 'DELETE' });
          }
        } else if (existingId != null) {
          // Cleared a stat — remove its entry.
          const res = await fetch(`/api/hall-of-fame/${existingId}`, { method: 'DELETE' });
          if (!res.ok) {
            const j = await res.json().catch(() => ({}));
            throw new Error(j.error || `HTTP ${res.status}`);
          }
        }
      }
      // Club-legend flag.
      if (isLegend) {
        await fetch(`/api/hall-of-fame/${encodeURIComponent(teamName)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            category: 'legend', playerName: trimmed, value: 'Club Legend',
            numericValue: 0, detail: det, shirtNumber: shirt, isFromFm: false,
          }),
        }).catch(() => {});
        if (renamed && legendId != null) {
          await fetch(`/api/hall-of-fame/${legendId}`, { method: 'DELETE' }).catch(() => {});
        }
      } else if (legendId != null) {
        await fetch(`/api/hall-of-fame/${legendId}`, { method: 'DELETE' }).catch(() => {});
      }
      onSaved();
    } catch (e: any) {
      setError(e.message || 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="p-4 space-y-4">
      <section className="space-y-1.5">
        <LabelTiny>Player name</LabelTiny>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className={HOF_INPUT_CLASS}
        />
      </section>

      <div className="grid grid-cols-3 gap-2">
        <section className="space-y-1.5">
          <LabelTiny>Goals</LabelTiny>
          <input
            type="number"
            min={0}
            value={goals}
            onChange={(e) => setGoals(e.target.value)}
            placeholder="0"
            className={HOF_INPUT_CLASS + ' tabular-nums'}
          />
        </section>
        <section className="space-y-1.5">
          <LabelTiny>Assists</LabelTiny>
          <input
            type="number"
            min={0}
            value={assists}
            onChange={(e) => setAssists(e.target.value)}
            placeholder="0"
            className={HOF_INPUT_CLASS + ' tabular-nums'}
          />
        </section>
        <section className="space-y-1.5">
          <LabelTiny>Apps</LabelTiny>
          <input
            type="number"
            min={0}
            value={apps}
            onChange={(e) => setApps(e.target.value)}
            placeholder="0"
            className={HOF_INPUT_CLASS + ' tabular-nums'}
          />
        </section>
      </div>
      <p className="text-[10px] text-[color:var(--ink-3)] -mt-2">
        Real-world totals. FM totals from current saves are added on top
        automatically. Leave a stat blank to skip it.
      </p>

      <section className="space-y-1.5">
        <LabelTiny>Detail / description</LabelTiny>
        <input
          type="text"
          value={detail}
          onChange={(e) => setDetail(e.target.value)}
          className={HOF_INPUT_CLASS}
        />
      </section>

      <section className="space-y-1.5">
        <LabelTiny>Shirt number (optional)</LabelTiny>
        <input
          type="number"
          min={0}
          max={99}
          value={shirtNumber}
          onChange={(e) => setShirtNumber(e.target.value)}
          className={HOF_INPUT_CLASS + ' tabular-nums'}
        />
      </section>

      <label className="flex items-center justify-between gap-3 bg-[color:var(--field)] border border-[color:var(--line-soft)] rounded-md px-3 py-2.5 cursor-pointer">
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

      {error && (
        <p className="text-xs text-[color:var(--neg)] bg-rose-500/10 border border-rose-500/30 rounded-md px-3 py-2">
          {error}
        </p>
      )}

      <div className="flex items-center gap-2 pt-2">
        <button
          type="button"
          onClick={onCancel}
          disabled={saving}
          className="flex-1 px-3 py-2.5 rounded-md bg-[color:var(--surface-2)] border border-[color:var(--line-soft)] text-sm text-[color:var(--ink-2)] hover:text-[color:var(--ink)] disabled:opacity-50"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="flex-1 px-3 py-2.5 rounded-md team-bg text-sm text-white font-semibold disabled:opacity-50"
        >
          {saving ? 'Saving…' : initial ? 'Save changes' : 'Add'}
        </button>
      </div>
    </div>
  );
}

/* ─── Entry form ──────────────────────────────────────────────────────── */

function EntryForm({
  initial,
  category,
  teamName,
  onCancel,
  onSaved,
}: {
  initial: RawEntry | null;
  category: Category;
  teamName: string;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const isTrophy = category === 'trophy';
  const isRecord = category === 'record';
  const isPlayer = !isTrophy && !isRecord;
  const isEdit = initial !== null;
  // New trophies are picked from the club's country-specific list (V9 parity);
  // editing an existing trophy keeps its original slug + free-text name.
  const trophyOptions = React.useMemo(
    () => getAvailableTrophiesForCountry(TEAM_COUNTRY_MAP[teamName]),
    [teamName],
  );
  const useTrophyDropdown = isTrophy && !isEdit;
  const [trophySlug, setTrophySlug] = React.useState<string>(
    initial?.category ?? trophyOptions[0]?.slug ?? 'trophy_league',
  );
  const [playerName, setPlayerName] = React.useState(
    initial?.player_name ?? '',
  );
  // Holds the trophy name (trophy) or the record description (record).
  const [valueText, setValueText] = React.useState(
    initial?.value ?? (useTrophyDropdown ? (trophyOptions[0]?.label ?? '') : ''),
  );
  const [numericValue, setNumericValue] = React.useState(
    initial?.numeric_value != null && Number(initial.numeric_value) > 0
      ? String(initial.numeric_value)
      : '',
  );
  const [detail, setDetail] = React.useState(initial?.detail ?? '');
  const [shirtNumber, setShirtNumber] = React.useState(
    initial?.shirt_number != null ? String(initial.shirt_number) : '',
  );
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const { showToast } = useToast();

  const valueLabel =
    PLAYER_CATEGORIES.find((c) => c.id === category)?.valueLabel ?? 'Value';

  const handleSave = async () => {
    if (saving) return;
    setError(null);
    const value =
      isTrophy || isRecord ? valueText.trim() : (initial?.value ?? playerName.trim());
    if ((isTrophy || isRecord) && !value) {
      setError(isTrophy ? 'Trophy name is required.' : 'Record description is required.');
      return;
    }
    if (isPlayer && !playerName.trim()) {
      setError('Player name is required.');
      return;
    }

    const body: Record<string, unknown> = {
      playerName: isPlayer ? playerName.trim() : null,
      value,
      numericValue: isTrophy ? 0 : Number(numericValue) || 0,
      detail: detail.trim() || null,
      shirtNumber: isPlayer && shirtNumber.trim() ? Number(shirtNumber) : null,
      isFromFm: false,
    };

    setSaving(true);
    try {
      if (isEdit && initial) {
        body.category = initial.category;
        const res = await fetch(`/api/hall-of-fame/${initial.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        if (!res.ok) {
          const j = await res.json().catch(() => ({}));
          throw new Error(j.error || `HTTP ${res.status}`);
        }
      } else {
        const slug = isTrophy
          ? trophySlug
          : category;
        body.category = slug;
        const res = await fetch(
          `/api/hall-of-fame/${encodeURIComponent(teamName)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          },
        );
        if (!res.ok) {
          const j = await res.json().catch(() => ({}));
          throw new Error(j.error || `HTTP ${res.status}`);
        }
      }
      showToast({ tone: 'success', message: isEdit ? 'Entry updated' : 'Entry added' });
      onSaved();
    } catch (e: any) {
      setError(e.message || 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="p-4 space-y-4">
      {isPlayer ? (
        <section className="space-y-1.5">
          <LabelTiny>Player name</LabelTiny>
          <input
            type="text"
            value={playerName}
            onChange={(e) => setPlayerName(e.target.value)}
            className="w-full bg-[color:var(--field)] border border-[color:var(--line-soft)] rounded-md px-3 py-2 text-sm text-[color:var(--ink)] focus:outline-none focus:border-[color:var(--line)]"
          />
        </section>
      ) : useTrophyDropdown ? (
        <section className="space-y-1.5">
          <LabelTiny>Trophy type</LabelTiny>
          <select
            value={trophySlug}
            onChange={(e) => {
              const slug = e.target.value;
              setTrophySlug(slug);
              const opt = trophyOptions.find((o) => o.slug === slug);
              if (opt) setValueText(opt.label);
            }}
            className="w-full bg-[color:var(--field)] border border-[color:var(--line-soft)] rounded-md px-3 py-2 text-sm text-[color:var(--ink)] focus:outline-none focus:border-[color:var(--line)]"
          >
            {trophyOptions.map((o) => (
              <option key={o.slug} value={o.slug}>
                {o.label}
              </option>
            ))}
          </select>
        </section>
      ) : (
        <section className="space-y-1.5">
          <LabelTiny>{isTrophy ? 'Trophy name' : 'Record description'}</LabelTiny>
          <input
            type="text"
            value={valueText}
            onChange={(e) => setValueText(e.target.value)}
            placeholder={isTrophy ? 'State Cup' : 'Most wins in a season'}
            className="w-full bg-[color:var(--field)] border border-[color:var(--line-soft)] rounded-md px-3 py-2 text-sm text-[color:var(--ink)] focus:outline-none focus:border-[color:var(--line)]"
          />
          {isTrophy && (
            <p className="text-[10px] text-[color:var(--ink-3)]">
              Editing an existing trophy keeps its original slug.
            </p>
          )}
        </section>
      )}

      {!isTrophy && (
        <section className="space-y-1.5">
          <LabelTiny>{isRecord ? 'Value' : valueLabel}</LabelTiny>
          <input
            type="number"
            min={0}
            value={numericValue}
            onChange={(e) => setNumericValue(e.target.value)}
            placeholder={isRecord ? 'e.g. 28' : '0'}
            className="w-full bg-[color:var(--field)] border border-[color:var(--line-soft)] rounded-md px-3 py-2 text-sm text-[color:var(--ink)] tabular-nums focus:outline-none focus:border-[color:var(--line)]"
          />
          <p className="text-[10px] text-[color:var(--ink-3)]">
            {isRecord
              ? 'The record figure (optional).'
              : 'Real-world total. FM totals from current saves are added on top automatically.'}
          </p>
        </section>
      )}

      <section className="space-y-1.5">
        <LabelTiny>
          {isTrophy
            ? 'Years (comma-separated)'
            : isRecord
              ? 'Season'
              : 'Detail / description'}
        </LabelTiny>
        <input
          type="text"
          value={detail}
          onChange={(e) => setDetail(e.target.value)}
          placeholder={isTrophy ? '1995/96, 1996/97, 2001/02' : isRecord ? '1993/94' : ''}
          className="w-full bg-[color:var(--field)] border border-[color:var(--line-soft)] rounded-md px-3 py-2 text-sm text-[color:var(--ink)] focus:outline-none focus:border-[color:var(--line)]"
        />
      </section>

      {isPlayer && (
        <section className="space-y-1.5">
          <LabelTiny>Shirt number (optional)</LabelTiny>
          <input
            type="number"
            min={0}
            max={99}
            value={shirtNumber}
            onChange={(e) => setShirtNumber(e.target.value)}
            className="w-full bg-[color:var(--field)] border border-[color:var(--line-soft)] rounded-md px-3 py-2 text-sm text-[color:var(--ink)] tabular-nums focus:outline-none focus:border-[color:var(--line)]"
          />
          <p className="text-[10px] text-[color:var(--ink-3)]">
            Propagates to every category for this player, so the ShirtNumber
            chip lines up across V10.
          </p>
        </section>
      )}

      {error && (
        <p className="text-xs text-[color:var(--neg)] bg-rose-500/10 border border-rose-500/30 rounded-md px-3 py-2">
          {error}
        </p>
      )}

      <div className="flex items-center gap-2 pt-2">
        <button
          type="button"
          onClick={onCancel}
          disabled={saving}
          className="flex-1 px-3 py-2.5 rounded-md bg-[color:var(--surface-2)] border border-[color:var(--line-soft)] text-sm text-[color:var(--ink-2)] hover:text-[color:var(--ink)] disabled:opacity-50"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="flex-1 px-3 py-2.5 rounded-md team-bg text-sm text-white font-semibold disabled:opacity-50"
        >
          {saving ? 'Saving…' : isEdit ? 'Save changes' : 'Add'}
        </button>
      </div>
    </div>
  );
}
