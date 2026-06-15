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

type PlayerCategory = (typeof PLAYER_CATEGORIES)[number]['id'];
type Category = PlayerCategory | 'trophy' | 'record';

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

type HofResponse = {
  rawEntries: RawEntry[];
};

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
  const [loading, setLoading] = React.useState(false);
  const [editing, setEditing] = React.useState<RawEntry | 'new' | null>(null);
  const [deletingId, setDeletingId] = React.useState<number | null>(null);
  const [deleting, setDeleting] = React.useState(false);
  const [profilePlayer, setProfilePlayer] = React.useState<EditablePlayer | null>(null);
  const [profileLoading, setProfileLoading] = React.useState(false);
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
      if (!name || profileLoading) return;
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
        setProfileLoading(false);
      }
    },
    [fetchPlayerRecord, profileLoading, showToast],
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

  // For "trophy" we filter on the trophy_ prefix; everything else is an
  // exact category match.
  const filtered = React.useMemo(() => {
    if (activeCategory === 'trophy') {
      return entries.filter((e) => (e.category ?? '').startsWith('trophy_'));
    }
    return entries.filter((e) => e.category === activeCategory);
  }, [entries, activeCategory]);

  const handleDelete = async () => {
    if (deletingId == null || deleting) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/hall-of-fame/${deletingId}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || `HTTP ${res.status}`);
      }
      showToast({ tone: 'success', message: 'Entry deleted' });
      setDeletingId(null);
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
                {editing ? (editing === 'new' ? 'Add entry' : 'Edit entry') : 'Hall of Fame'}
              </SheetTitle>
              <SheetDescription>{teamName}</SheetDescription>
            </div>
            <SheetCloseButton>✕</SheetCloseButton>
          </>
        }
      >
        {editing ? (
          <EntryForm
            initial={editing === 'new' ? null : editing}
            category={activeCategory}
            teamName={teamName}
            onCancel={() => setEditing(null)}
            onSaved={() => {
              setEditing(null);
              onChanged();
              refetch();
            }}
          />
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
              <CategoryChip
                label="Trophies"
                active={activeCategory === 'trophy'}
                onClick={() => setActiveCategory('trophy')}
              />
              <CategoryChip
                label="Records"
                active={activeCategory === 'record'}
                onClick={() => setActiveCategory('record')}
              />
            </div>

            <button
              type="button"
              onClick={() => setEditing('new')}
              className="w-full px-3 py-2 rounded-md border border-dashed border-[#2a2a3a] text-xs uppercase tracking-widest font-semibold text-[color:var(--ink-2)] hover:text-[color:var(--ink)] hover:border-[#3a3a4a]"
            >
              + Add{' '}
              {activeCategory === 'trophy'
                ? 'trophy'
                : activeCategory === 'record'
                  ? 'record'
                  : PLAYER_CATEGORIES.find((c) => c.id === activeCategory)?.label
                      .toLowerCase()
                      .replace(/s$/, '')}
            </button>

            {loading ? (
              <p className="text-center text-[11px] text-[color:var(--ink-3)] py-6">Loading…</p>
            ) : filtered.length === 0 ? (
              <p className="text-center text-[11px] text-[color:var(--ink-3)] py-6">
                Nothing seeded yet. Add the first entry above.
              </p>
            ) : (
              <ul className="divide-y divide-[#1f2030] rounded-md border border-[#1f2030] overflow-hidden">
                {filtered.map((e) => (
                  <li
                    key={e.id}
                    className="flex items-start gap-3 px-3 py-2.5 bg-[#0a0a15]"
                  >
                    <div className="flex-1 min-w-0">
                      <p className="text-sm text-[color:var(--ink)] font-semibold truncate">
                        {e.player_name ?? e.value ?? '—'}
                        {e.shirt_number != null && (
                          <span className="ml-1.5 text-[10px] text-[color:var(--ink-3)]">
                            #{e.shirt_number}
                          </span>
                        )}
                      </p>
                      <p className="text-[10px] text-[color:var(--ink-3)] truncate">
                        {summary(activeCategory, e)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {activeCategory !== 'trophy' &&
                        activeCategory !== 'record' &&
                        e.player_name && (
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
                        onClick={() => setDeletingId(e.id)}
                        aria-label="Delete"
                        className="text-[color:var(--ink-3)] hover:text-[color:var(--neg)] text-xs px-1.5 py-1"
                      >
                        ✕
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Sheet>

      <ConfirmDialog
        open={deletingId != null}
        onClose={() => setDeletingId(null)}
        onConfirm={handleDelete}
        tone="destructive"
        icon="🗑"
        title="Delete this entry?"
        description="The Hall-of-Fame row is permanently removed from this club. FM-derived data (from current saves) is still merged automatically and won't be affected."
        confirmLabel={deleting ? 'Deleting…' : 'Delete'}
      />

      <EditPlayerSheet
        open={profilePlayer != null}
        player={profilePlayer}
        saveId={saveId}
        activeSeasonId={null}
        activeSeasonName={null}
        onClose={() => setProfilePlayer(null)}
        onUpdated={() => {
          setProfilePlayer(null);
          onChanged();
          refetch();
        }}
      />
    </>
  );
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
          : 'bg-[#0a0a15] border-[#1f2030] text-[color:var(--ink-2)] hover:text-[color:var(--ink)] hover:border-[#2a2a3a]')
      }
    >
      {label}
    </button>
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
            className="w-full bg-[#0c0c14] border border-[#1f2030] rounded-md px-3 py-2 text-sm text-[color:var(--ink)] focus:outline-none focus:border-[#2a2a3a]"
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
            className="w-full bg-[#0c0c14] border border-[#1f2030] rounded-md px-3 py-2 text-sm text-[color:var(--ink)] focus:outline-none focus:border-[#2a2a3a]"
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
            className="w-full bg-[#0c0c14] border border-[#1f2030] rounded-md px-3 py-2 text-sm text-[color:var(--ink)] focus:outline-none focus:border-[#2a2a3a]"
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
            className="w-full bg-[#0c0c14] border border-[#1f2030] rounded-md px-3 py-2 text-sm text-[color:var(--ink)] tabular-nums focus:outline-none focus:border-[#2a2a3a]"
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
          className="w-full bg-[#0c0c14] border border-[#1f2030] rounded-md px-3 py-2 text-sm text-[color:var(--ink)] focus:outline-none focus:border-[#2a2a3a]"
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
            className="w-full bg-[#0c0c14] border border-[#1f2030] rounded-md px-3 py-2 text-sm text-[color:var(--ink)] tabular-nums focus:outline-none focus:border-[#2a2a3a]"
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
          className="flex-1 px-3 py-2.5 rounded-md bg-[#0a0a15] border border-[#1f2030] text-sm text-[color:var(--ink-2)] hover:text-[color:var(--ink)] disabled:opacity-50"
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
