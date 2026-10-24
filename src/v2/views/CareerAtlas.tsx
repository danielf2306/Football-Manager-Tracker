import * as React from 'react';
import { usePreferences } from '../hooks/PreferencesProvider';
import '../styles/home.css';
import { KpiTile } from '@/src/components/ui/KpiTile';
import { EmptyState } from '@/src/components/ui/EmptyState';
import { useFetch } from '../hooks/useFetch';
import { useToast } from '../hooks/ToastProvider';
import { countryToFlag, countryToIso } from '../lib/countryFlags';
import { playerDisplayName, usePlayerFullNameVersion } from '../lib/playerDisplay';
import { getPlayerPhoto, upsertPlayerPhoto, usePlayerPhotoVersion } from '../lib/playerPhotos';
import { WorldMap } from '../components/WorldMap';
import { countPlayersByMapIso, mapIsoFor } from '../lib/worldMapData';
import { PlayerAvatar } from '../components/PlayerAvatar';
import { TrophyImage } from '../components/TrophyImage';
import { NationCombobox, downsizeImage } from './EditPlayerSheet';
import '../styles/saves.css';
import '../styles/sheets.css';

/* ──────────────────────────────────────────────────────────────────────────
   CareerAtlas — cross-save "nations atlas", a page of its own off Saves
   Home. Every country you've ever managed a player from, painted on a world
   map; tap a country (or its card) to see exactly which players came from
   there — each player once, primary nation first, second passports after.

   The server groups nations by country, not by spelling, so "Israel",
   "israel " and "ישראל" are one country here (see src/nationNames.ts).

   A second tab, **Missing info**, lists every player still without a
   country or a photo, and fixes them inline — set the nation, upload a
   headshot — one player at a time.
   ────────────────────────────────────────────────────────────────────── */

type AtlasStar = {
  id: number;
  name: string;
  full_name: string | null;
  position: string | null;
  shirt_number: number | null;
  nation: string | null;
  second_nation: string | null;
  is_youth: number;
  retired: number;
  apps: number;
  goals: number;
  assists: number;
  avg_rating: number | null;
};

type RosterPlayer = AtlasStar & {
  has_photo: number;
  /** FM newgen — no real-world face exists, so never flagged for a photo.
   *  Missing on an older server response. */
  is_regen?: number;
  saveNames: string[];
};

type AtlasNation = {
  nation: string;
  playerCount: number;
  secondCount?: number;
  saveCount: number;
  totalApps: number;
  totalGoals: number;
  star: AtlasStar | null;
  saveNames: string[];
  playerIds?: number[];
  secondIds?: number[];
};

type TrophyRow = {
  trophyId: number;
  competition: string;
  seasonName: string | null;
  saveName: string | null;
  teamName: string | null;
  uniqueNations: number;
  majorityNation: string | null;
  majorityPct: number | null;
  squadSize: number;
  unsetCount: number;
  /** Full nation breakdown of the winning squad — one chip per nation
   *  with a flag and a count. Ordered majority-first. May be missing
   *  on an older server response. */
  nations?: Array<{ nation: string; count: number }>;
};

type Portrait = {
  mostTrusted: { nation: string; avgRating: number; apps: number; players: number } | null;
  mostUsed: { nation: string; apps: number; players: number } | null;
  topScoring: { nation: string; goals: number; players: number } | null;
  favouriteType: { nation: string; position: string; players: number } | null;
};

type AtlasResponse = {
  totalPlayers: number;
  totalCountries: number;
  totalSaves: number;
  nations: AtlasNation[];
  /** Country name → unique-player count that combines primary nation AND
   *  second passport. Feeds the world-map chloropleth — kept separate from
   *  `nations` so the ranked list still sorts on primary-only counts. */
  mapCounts?: Record<string, number>;
  /** Every player who has appeared in any save, once. */
  roster?: RosterPlayer[];
  trophies?: TrophyRow[];
  portrait?: Portrait;
};

type Tab = 'atlas' | 'missing';

function playerLabel(p: { name: string; full_name: string | null }): string {
  return p.full_name?.trim() || playerDisplayName(p.name);
}

export function CareerAtlas({ onBack }: { onBack: () => void }) {
  usePlayerFullNameVersion();
  // Bumps whenever a photo is saved, so the missing-photo counts refresh.
  const photoVersion = usePlayerPhotoVersion();
  const { data, loading, error, refetch } = useFetch<AtlasResponse>('/api/nations/atlas', {
    persistKey: 'nations-atlas-v2',
  });
  const [tab, setTab] = React.useState<Tab>('atlas');
  // The countries open in the panel under the map. Usually one; tapping the
  // UK polygon opens every home nation you have players from.
  const [selected, setSelected] = React.useState<string[] | null>(null);
  const panelRef = React.useRef<HTMLDivElement | null>(null);

  const roster = data?.roster ?? [];
  const rosterById = React.useMemo(() => {
    const m = new Map<number, RosterPlayer>();
    for (const p of roster) m.set(p.id, p);
    return m;
  }, [roster]);

  // ISO alpha-2 → player count for the WorldMap, plus the nations behind
  // each polygon. Counted per player from the roster, so someone whose two
  // passports share a shape (England + Wales → the UK) counts once. Older
  // servers without a roster fall back to `mapCounts` / primary-only counts.
  const { countsByIso, displayNameByIso, nationsByIso } = React.useMemo(() => {
    const counts: Record<string, number> = {};
    const displayNames: Record<string, string> = {};
    const byIso: Record<string, string[]> = {};
    const source: Array<{ nation: string; count: number }> = data?.mapCounts
      ? Object.entries(data.mapCounts).map(([nation, count]) => ({ nation, count }))
      : (data?.nations ?? []).map((n) => ({ nation: n.nation, count: n.playerCount }));
    for (const { nation, count } of source) {
      const key = mapIsoFor(nation);
      if (!key) continue;
      counts[key] = (counts[key] ?? 0) + count;
      if (!byIso[key]) byIso[key] = [];
      if (!byIso[key].includes(nation)) byIso[key].push(nation);
    }
    for (const [key, names] of Object.entries(byIso)) displayNames[key] = names.join(' · ');
    const countsByIso = data?.roster ? countPlayersByMapIso(data.roster) : counts;
    return { countsByIso, displayNameByIso: displayNames, nationsByIso: byIso };
  }, [data]);

  const hasPhoto = React.useCallback(
    (p: RosterPlayer) => p.has_photo === 1 || !!getPlayerPhoto(p.id),
    [],
  );
  // A missing photo only counts for real players — regens are never
  // flagged for one (a missing country still is).
  const needsPhoto = React.useCallback(
    (p: RosterPlayer) => p.is_regen !== 1 && !hasPhoto(p),
    [hasPhoto],
  );
  const missingTotal = React.useMemo(
    () => roster.filter((p) => !p.nation || !countryToIso(p.nation) || needsPhoto(p)).length,
    [roster, needsPhoto, photoVersion],
  );

  const openNations = React.useCallback((names: string[]) => {
    setSelected(names);
    // Let the panel mount before scrolling to it.
    window.requestAnimationFrame(() => {
      panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }, []);
  const onSelectCountry = React.useCallback((iso: string) => {
    const names = nationsByIso[iso];
    if (names && names.length) openNations(names);
  }, [nationsByIso, openNations]);

  const selectedNations = React.useMemo(
    () => (selected ?? [])
      .map((n) => data?.nations.find((x) => x.nation === n))
      .filter((n): n is AtlasNation => !!n),
    [selected, data],
  );
  const selectedIso = selectedNations.length ? mapIsoFor(selectedNations[0].nation) : null;

  const onChanged = React.useCallback(() => refetch(), [refetch]);

  const body = (() => {
    if (error && !data) {
      return (
        <EmptyState icon={<span>⚠️</span>} title="Couldn't load the atlas" description={error} />
      );
    }
    if (!data) {
      return (
        <div className="text-center text-[color:var(--ink-3)] py-12 text-sm">
          {loading ? 'Loading…' : null}
        </div>
      );
    }
    if (tab === 'missing') {
      return (
        <MissingInfo
          roster={roster}
          hasPhoto={hasPhoto}
          needsPhoto={needsPhoto}
          photoVersion={photoVersion}
          onChanged={onChanged}
          legacy={!data.roster}
        />
      );
    }
    if (data.nations.length === 0) {
      return (
        <EmptyState
          icon={<span>🌍</span>}
          title="No nations yet"
          description="Set the Nation field on your players and they'll show up here — the Missing info tab lists everyone still without one."
        />
      );
    }
    return (
      <>
        <div className="grid grid-cols-3 gap-2" style={{ marginBottom: 4 }}>
          <MiniKpi label="Countries" value={data.totalCountries} />
          <MiniKpi label="Players" value={data.totalPlayers} />
          <MiniKpi label="Saves" value={data.totalSaves} />
        </div>

        {/* The map — every nation you've managed a player from painted in
           the accent tone, everything else neutral. Tap a country to open
           its players below. */}
        <SectionLabel>World map</SectionLabel>
        <WorldMap
          countsByIso={countsByIso}
          displayNameByIso={displayNameByIso}
          onSelectCountry={onSelectCountry}
          selectedIso={selectedIso}
        />

        <div ref={panelRef} style={{ scrollMarginTop: 16 }}>
          {selectedNations.length > 0 ? (
            <CountryPanel
              nations={selectedNations}
              rosterById={rosterById}
              hasPhoto={hasPhoto}
              needsPhoto={needsPhoto}
              onClose={() => setSelected(null)}
              onChanged={onChanged}
            />
          ) : (
            <div style={{ marginTop: 10, fontSize: 12, fontWeight: 600, color: 'var(--ink-3)', textAlign: 'center' }}>
              Tap a country on the map — or a card below — to see its players.
            </div>
          )}
        </div>

        {/* Manager portrait — the cross-save personality readout. */}
        {data.portrait && <ManagerPortrait portrait={data.portrait} />}

        {/* Trophies by nation — one card per won trophy with the squad
           composition of that season. */}
        {data.trophies && data.trophies.length > 0 && (
          <TrophiesByNation trophies={data.trophies} />
        )}

        <SectionLabel>Nations</SectionLabel>
        <div className="flex flex-col at-grid" style={{ gap: 10 }}>
          {data.nations.map((n) => (
            <NationCard
              key={n.nation}
              nation={n}
              active={!!selected?.includes(n.nation)}
              onOpen={() => openNations([n.nation])}
            />
          ))}
        </div>
      </>
    );
  })();

  const legacyUi = usePreferences().legacy;
  return (
    <div className="fmsaves">
      <div className="stage" aria-hidden />
      <div className="scr">
        <div className={'sv-top' + (legacyUi ? '' : ' uv-top')} style={legacyUi ? undefined : { maxWidth: 860 }}>
          <div className="min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="eyebrow"
              style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0, marginBottom: 6 }}
            >
              ← My Saves
            </button>
            <div className="ttl">Career Atlas 🌍</div>
            <div className="sub">
              {data
                ? `${data.totalPlayers} player${data.totalPlayers === 1 ? '' : 's'} from ${data.totalCountries} nation${data.totalCountries === 1 ? '' : 's'} across ${data.totalSaves} save${data.totalSaves === 1 ? '' : 's'}`
                : 'Every country you have managed a player from, across every save.'}
            </div>
          </div>
        </div>

        <div className="fmx-gutter" style={{ maxWidth: 860, width: '100%', margin: '0 auto', paddingTop: 14, paddingBottom: 40 }}>
          <div
            role="tablist"
            aria-label="Career atlas view"
            className="flex"
            style={{
              gap: 4, padding: 4, borderRadius: 12, marginBottom: 14,
              background: 'var(--surface-2)', border: '1px solid var(--line-soft)',
            }}
          >
            <TabButton active={tab === 'atlas'} onClick={() => setTab('atlas')}>Atlas</TabButton>
            <TabButton active={tab === 'missing'} onClick={() => setTab('missing')}>
              Missing info
              {data?.roster && missingTotal > 0 && (
                <span
                  className="fmx-num"
                  style={{
                    marginLeft: 6, padding: '1px 7px', borderRadius: 999, fontSize: 10.5,
                    background: 'var(--neg-soft)', color: 'var(--neg)',
                  }}
                >
                  {missingTotal}
                </span>
              )}
            </TabButton>
          </div>
          {body}
        </div>
      </div>
    </div>
  );
}

function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className="flex-1 inline-flex items-center justify-center"
      style={{
        height: 36, borderRadius: 9, border: 'none', cursor: 'pointer',
        fontSize: 12.5, fontWeight: 800, letterSpacing: '.02em',
        background: active ? 'var(--surface)' : 'transparent',
        color: active ? 'var(--ink)' : 'var(--ink-3)',
        boxShadow: active ? '0 1px 3px rgba(0,0,0,.18)' : 'none',
      }}
    >
      {children}
    </button>
  );
}

/* ── Country panel — the players of the tapped country, each exactly once.
   Primary nationals first (by apps), then players who hold it as a second
   passport. ── */
function CountryPanel({
  nations,
  rosterById,
  hasPhoto,
  needsPhoto,
  onClose,
  onChanged,
}: {
  nations: AtlasNation[];
  rosterById: Map<number, RosterPlayer>;
  hasPhoto: (p: RosterPlayer) => boolean;
  needsPhoto: (p: RosterPlayer) => boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  return (
    <KpiTile noPadding className="overflow-hidden" style={{ marginTop: 12 }}>
      {nations.map((n, i) => {
        const seen = new Set<number>();
        const pick = (ids: number[] | undefined) => {
          const out: RosterPlayer[] = [];
          for (const id of ids ?? []) {
            if (seen.has(id)) continue;
            const p = rosterById.get(id);
            if (!p) continue;
            seen.add(id);
            out.push(p);
          }
          return out;
        };
        const primary = pick(n.playerIds);
        const second = pick(n.secondIds);
        const legacy = !n.playerIds;
        return (
          <div key={n.nation} style={{ borderTop: i > 0 ? '1px solid var(--line)' : undefined }}>
            <div className="flex items-center" style={{ gap: 10, padding: '12px 13px', borderBottom: '1px solid var(--line-soft)' }}>
              <span aria-hidden style={{ fontSize: 26, lineHeight: 1 }}>{countryToFlag(n.nation)}</span>
              <div className="flex-1 min-w-0">
                <div style={{ fontWeight: 800, fontSize: 15, color: 'var(--ink)' }}>{n.nation}</div>
                <div className="fmx-num" style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--ink-3)', marginTop: 1 }}>
                  {n.playerCount > 0 ? `${n.playerCount} player${n.playerCount === 1 ? '' : 's'}` : null}
                  {n.playerCount > 0 && (n.secondCount ?? 0) > 0 ? ' · ' : null}
                  {(n.secondCount ?? 0) > 0 ? `${n.secondCount} via second passport` : null}
                </div>
              </div>
              {i === 0 && (
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close country"
                  style={{
                    width: 28, height: 28, borderRadius: 8, border: 'none', cursor: 'pointer',
                    background: 'var(--surface-2)', color: 'var(--ink-3)', fontSize: 13,
                  }}
                >
                  ✕
                </button>
              )}
            </div>
            {legacy ? (
              <div style={{ padding: 13, fontSize: 12, color: 'var(--ink-3)' }}>Refreshing player list…</div>
            ) : (
              <ul className="divide-y divide-[color:var(--line-soft)]">
                {primary.map((p) => (
                  <PlayerRow key={p.id} player={p} hasPhoto={hasPhoto(p)} needsPhoto={needsPhoto(p)} onChanged={onChanged} />
                ))}
                {second.length > 0 && (
                  <li style={{ padding: '9px 13px 5px' }}>
                    <span style={{ fontSize: 9.5, fontWeight: 800, letterSpacing: '.1em', textTransform: 'uppercase', color: 'var(--ink-4)' }}>
                      Second passport
                    </span>
                  </li>
                )}
                {second.map((p) => (
                  <PlayerRow key={p.id} player={p} hasPhoto={hasPhoto(p)} needsPhoto={needsPhoto(p)} onChanged={onChanged} secondary />
                ))}
              </ul>
            )}
          </div>
        );
      })}
    </KpiTile>
  );
}

/* ── Missing info — everyone still without a country or a photo. ── */
type MissingFilter = 'all' | 'nation' | 'photo' | 'unknown';
const PAGE = 60;

function MissingInfo({
  roster,
  hasPhoto,
  needsPhoto,
  photoVersion,
  onChanged,
  legacy,
}: {
  roster: RosterPlayer[];
  hasPhoto: (p: RosterPlayer) => boolean;
  needsPhoto: (p: RosterPlayer) => boolean;
  photoVersion: number;
  onChanged: () => void;
  legacy: boolean;
}) {
  const [filter, setFilter] = React.useState<MissingFilter>('all');
  const [query, setQuery] = React.useState('');
  const [limit, setLimit] = React.useState(PAGE);
  // '' = every save. The same rules apply in every save — this only
  // narrows the list so one save can be worked through at a time.
  const [saveName, setSaveName] = React.useState('');
  React.useEffect(() => { setLimit(PAGE); }, [filter, query, saveName]);

  const saveNames = React.useMemo(() => {
    const out: string[] = [];
    for (const p of roster) for (const sn of p.saveNames) if (!out.includes(sn)) out.push(sn);
    return out.sort((a, b) => a.localeCompare(b));
  }, [roster]);
  const scoped = React.useMemo(
    () => (saveName ? roster.filter((p) => p.saveNames.includes(saveName)) : roster),
    [roster, saveName],
  );
  const counts = React.useMemo(() => {
    let nation = 0;
    let photo = 0;
    let unknown = 0;
    for (const p of scoped) {
      if (!p.nation) nation += 1;
      else if (!countryToIso(p.nation)) unknown += 1;
      if (needsPhoto(p)) photo += 1;
    }
    return { nation, photo, unknown };
  }, [scoped, needsPhoto, photoVersion]);

  const rows = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return scoped.filter((p) => {
      const noNation = !p.nation;
      const unknown = !!p.nation && !countryToIso(p.nation);
      const noPhoto = needsPhoto(p);
      const keep =
        filter === 'nation' ? noNation
          : filter === 'photo' ? noPhoto
            : filter === 'unknown' ? unknown
              : noNation || unknown || noPhoto;
      if (!keep) return false;
      if (!q) return true;
      return p.name.toLowerCase().includes(q) || (p.full_name ?? '').toLowerCase().includes(q);
    });
    // Fixed rows stay put until the list is re-filtered (filter / search /
    // a fresh atlas) — so a photo upload doesn't yank the row away mid-edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scoped, filter, query]);

  if (legacy) {
    return <div className="text-center text-[color:var(--ink-3)] py-12 text-sm">Loading players…</div>;
  }

  return (
    <>
      <div className="grid grid-cols-3 gap-2">
        <MiniKpi label="No country" value={counts.nation} tone={counts.nation > 0 ? 'var(--neg)' : undefined} />
        <MiniKpi label="No photo" value={counts.photo} tone={counts.photo > 0 ? 'var(--gold)' : undefined} />
        <MiniKpi label="Not on map" value={counts.unknown} tone={counts.unknown > 0 ? 'var(--neg)' : undefined} />
      </div>
      <div style={{ fontSize: 11.5, color: 'var(--ink-3)', fontWeight: 600, margin: '10px 2px 0', lineHeight: 1.5 }}>
        Every player who has appeared in a save and is missing a country or a photo.
        Regens are never flagged for a photo — only for a missing country.
        “Not on map” means the country is set but spelled in a way the map doesn't recognise — pick it from the list to fix it.
      </div>

      {saveNames.length > 1 && (
        <div className="flex flex-wrap items-center" style={{ gap: 6, marginTop: 12 }}>
          <FilterChip active={saveName === ''} onClick={() => setSaveName('')}>All saves</FilterChip>
          {saveNames.map((sn) => (
            <FilterChip key={sn} active={saveName === sn} onClick={() => setSaveName(sn)}>💾 {sn}</FilterChip>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center" style={{ gap: 6, marginTop: 8 }}>
        <FilterChip active={filter === 'all'} onClick={() => setFilter('all')}>All</FilterChip>
        <FilterChip active={filter === 'nation'} onClick={() => setFilter('nation')}>No country · {counts.nation}</FilterChip>
        <FilterChip active={filter === 'photo'} onClick={() => setFilter('photo')}>No photo · {counts.photo}</FilterChip>
        {counts.unknown > 0 && (
          <FilterChip active={filter === 'unknown'} onClick={() => setFilter('unknown')}>Not on map · {counts.unknown}</FilterChip>
        )}
      </div>
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search players…"
        aria-label="Search players"
        style={{
          width: '100%', marginTop: 10, height: 38, padding: '0 12px', borderRadius: 10,
          border: '1px solid var(--line)', background: 'var(--surface-2)', color: 'var(--ink)',
          fontSize: 13, outline: 'none',
        }}
      />

      {rows.length === 0 ? (
        <div className="text-center text-[color:var(--ink-3)] py-10 text-sm">
          {query ? 'No players match.' : 'Nothing missing here — every player is complete. 🎉'}
        </div>
      ) : (
        <KpiTile noPadding className="overflow-hidden" style={{ marginTop: 10 }}>
          <ul className="divide-y divide-[color:var(--line-soft)]">
            {rows.slice(0, limit).map((p) => (
              <PlayerRow key={p.id} player={p} hasPhoto={hasPhoto(p)} needsPhoto={needsPhoto(p)} onChanged={onChanged} showSaves />
            ))}
          </ul>
          {rows.length > limit && (
            <button
              type="button"
              onClick={() => setLimit((l) => l + PAGE)}
              style={{
                width: '100%', height: 40, border: 'none', borderTop: '1px solid var(--line-soft)',
                background: 'transparent', color: 'var(--accent)', fontWeight: 800, fontSize: 12.5, cursor: 'pointer',
              }}
            >
              Show more ({rows.length - limit} left)
            </button>
          )}
        </KpiTile>
      )}
    </>
  );
}

function FilterChip({ active, onClick, children }: { key?: React.Key; active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className="fmx-num"
      style={{
        padding: '5px 11px', borderRadius: 999, cursor: 'pointer',
        fontSize: 11.5, fontWeight: 800,
        border: `1px solid ${active ? 'var(--accent)' : 'var(--line)'}`,
        background: active ? 'var(--accent-soft)' : 'transparent',
        color: active ? 'var(--ink)' : 'var(--ink-3)',
      }}
    >
      {children}
    </button>
  );
}

/* ── One player — avatar, line, what's missing, and an inline fixer for
   the country and the photo. Shared by the country panel and the Missing
   info list. ── */
type PlayerRowProps = {
  key?: React.Key;
  player: RosterPlayer;
  hasPhoto: boolean;
  /** No photo AND not a regen — the only case flagged as missing. */
  needsPhoto: boolean;
  onChanged: () => void;
  /** Listed under a country they hold as a second passport. */
  secondary?: boolean;
  showSaves?: boolean;
};
function PlayerRow({ player, hasPhoto, needsPhoto, onChanged, secondary, showSaves }: PlayerRowProps) {
  const { showToast } = useToast();
  const [open, setOpen] = React.useState(false);
  const [nation, setNation] = React.useState(player.nation ?? '');
  const [saving, setSaving] = React.useState(false);
  const [uploading, setUploading] = React.useState(false);
  const fileRef = React.useRef<HTMLInputElement | null>(null);
  React.useEffect(() => { setNation(player.nation ?? ''); }, [player.nation]);

  const noNation = !player.nation;
  const unknown = !!player.nation && !countryToIso(player.nation);
  const needsFix = noNation || unknown || needsPhoto;
  const label = playerLabel(player);

  const saveNation = async () => {
    const v = nation.trim();
    if (!v || saving) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/players/${player.id}/nation`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nation: v }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
      showToast({ tone: 'success', message: `${label} → ${v}` });
      onChanged();
    } catch (err: unknown) {
      showToast({ tone: 'error', message: err instanceof Error ? err.message : 'Save failed' });
    } finally {
      setSaving(false);
    }
  };

  const onPickPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    try {
      const dataUrl = await downsizeImage(file, 96);
      const res = await fetch(`/api/players/${player.id}/photo`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ photo_data_url: dataUrl }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Upload failed');
      upsertPlayerPhoto(player.id, dataUrl);
      showToast({ tone: 'success', message: `Photo saved for ${label}` });
    } catch (err: unknown) {
      showToast({ tone: 'error', message: err instanceof Error ? err.message : 'Upload failed' });
    } finally {
      setUploading(false);
    }
  };

  return (
    <li style={{ padding: '10px 13px' }}>
      <div className="flex items-center" style={{ gap: 10 }}>
        <PlayerAvatar playerId={player.id} name={label} shirtNumber={player.shirt_number} size={38} />
        <div className="flex-1 min-w-0">
          <div className="flex items-center" style={{ gap: 6 }}>
            <span className="truncate" style={{ fontWeight: 800, fontSize: 13.5, color: 'var(--ink)' }}>{label}</span>
            {player.nation && (
              <span aria-hidden title={player.nation} style={{ fontSize: 13, lineHeight: 1 }}>{countryToFlag(player.nation)}</span>
            )}
            {player.second_nation && (
              <span aria-hidden title={player.second_nation} style={{ fontSize: 11, lineHeight: 1, opacity: 0.85 }}>
                {countryToFlag(player.second_nation)}
              </span>
            )}
          </div>
          <div className="fmx-num truncate" style={{ fontSize: 10.5, color: 'var(--ink-3)', fontWeight: 700, marginTop: 1 }}>
            {player.position ?? '–'} · {player.apps} apps · {player.goals}G {player.assists}A
            {player.avg_rating != null ? ` · ${player.avg_rating.toFixed(2)}` : ''}
            {secondary && player.nation ? ` · ${player.nation} first` : ''}
            {showSaves && player.saveNames.length > 0 ? ` · ${player.saveNames.join(', ')}` : ''}
          </div>
          {needsFix && (
            <div className="flex flex-wrap" style={{ gap: 4, marginTop: 5 }}>
              {noNation && <Badge tone="var(--neg)" soft="var(--neg-soft)">🏳️ No country</Badge>}
              {unknown && <Badge tone="var(--neg)" soft="var(--neg-soft)">🌐 “{player.nation}” not on map</Badge>}
              {needsPhoto && <Badge tone="var(--gold)" soft="var(--gold-soft)">📷 No photo</Badge>}
            </div>
          )}
        </div>
        {needsFix && (
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            style={{
              height: 30, padding: '0 12px', borderRadius: 9, cursor: 'pointer', flexShrink: 0,
              border: '1px solid var(--line)', fontSize: 12, fontWeight: 800,
              background: open ? 'var(--surface-3)' : 'var(--surface-2)', color: 'var(--ink)',
            }}
          >
            {open ? 'Done' : 'Fix'}
          </button>
        )}
      </div>

      {open && (
        <div className="bcast" style={{ padding: '10px 0 2px 48px', gap: 10 }}>
          <div className="uin">
            <span className="ul">Country</span>
            <div className="flex items-center" style={{ gap: 8 }}>
              <div className="flex-1 min-w-0">
                <NationCombobox value={nation} onChange={setNation} placeholder="e.g. Israel" />
              </div>
              <button
                type="button"
                onClick={saveNation}
                disabled={saving || !nation.trim() || nation.trim() === (player.nation ?? '')}
                style={{
                  height: 38, padding: '0 14px', borderRadius: 9, border: 'none', flexShrink: 0,
                  background: 'var(--accent)', color: 'var(--on-accent, #fff)', fontWeight: 800, fontSize: 12.5,
                  cursor: saving ? 'wait' : 'pointer',
                  opacity: saving || !nation.trim() || nation.trim() === (player.nation ?? '') ? 0.5 : 1,
                }}
              >
                {saving ? 'Saving…' : 'Save'}
              </button>
            </div>
          </div>
          <div className="flex items-center" style={{ gap: 10 }}>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={uploading}
              style={{
                height: 34, padding: '0 12px', borderRadius: 9, cursor: uploading ? 'wait' : 'pointer',
                border: '1px solid var(--line)', background: 'var(--surface-2)', color: 'var(--ink)',
                fontWeight: 800, fontSize: 12,
              }}
            >
              {uploading ? 'Uploading…' : hasPhoto ? '📷 Replace photo' : '📷 Upload photo'}
            </button>
            <span style={{ fontSize: 10.5, color: 'var(--ink-3)' }}>Square-ish headshot works best.</span>
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              onChange={onPickPhoto}
              style={{ display: 'none' }}
            />
          </div>
        </div>
      )}
    </li>
  );
}

function Badge({ tone, soft, children }: { tone: string; soft: string; children: React.ReactNode }) {
  return (
    <span
      style={{
        fontSize: 10, fontWeight: 800, padding: '2px 7px', borderRadius: 999,
        color: tone, background: soft, whiteSpace: 'nowrap',
      }}
    >
      {children}
    </span>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div
      style={{
        fontSize: 10, fontWeight: 800, letterSpacing: '.13em',
        color: 'var(--ink-3)', textTransform: 'uppercase',
        margin: '20px 2px 8px',
      }}
    >
      {children}
    </div>
  );
}

function ManagerPortrait({ portrait }: { portrait: Portrait }) {
  const rows: Array<{ tag: string; body: React.ReactNode }> = [];
  if (portrait.mostTrusted) {
    rows.push({
      tag: 'Most trusted',
      body: (
        <>
          <span aria-hidden style={{ fontSize: 18, lineHeight: 1 }}>
            {countryToFlag(portrait.mostTrusted.nation)}
          </span>
          <span style={{ fontWeight: 800 }}>{portrait.mostTrusted.nation}</span>
          <span className="fmx-num" style={{ color: 'var(--ink-3)', fontSize: 11 }}>
            {portrait.mostTrusted.avgRating.toFixed(2)} avg · {portrait.mostTrusted.apps} apps · {portrait.mostTrusted.players} player{portrait.mostTrusted.players === 1 ? '' : 's'}
          </span>
        </>
      ),
    });
  }
  if (portrait.mostUsed) {
    rows.push({
      tag: 'Most used',
      body: (
        <>
          <span aria-hidden style={{ fontSize: 18, lineHeight: 1 }}>
            {countryToFlag(portrait.mostUsed.nation)}
          </span>
          <span style={{ fontWeight: 800 }}>{portrait.mostUsed.nation}</span>
          <span className="fmx-num" style={{ color: 'var(--ink-3)', fontSize: 11 }}>
            {portrait.mostUsed.apps} apps · {portrait.mostUsed.players} player{portrait.mostUsed.players === 1 ? '' : 's'}
          </span>
        </>
      ),
    });
  }
  if (portrait.topScoring) {
    rows.push({
      tag: 'Top-scoring',
      body: (
        <>
          <span aria-hidden style={{ fontSize: 18, lineHeight: 1 }}>
            {countryToFlag(portrait.topScoring.nation)}
          </span>
          <span style={{ fontWeight: 800 }}>{portrait.topScoring.nation}</span>
          <span className="fmx-num" style={{ color: 'var(--ink-3)', fontSize: 11 }}>
            {portrait.topScoring.goals} goals · {portrait.topScoring.players} player{portrait.topScoring.players === 1 ? '' : 's'}
          </span>
        </>
      ),
    });
  }
  if (portrait.favouriteType) {
    rows.push({
      tag: 'Favourite type',
      body: (
        <>
          <span aria-hidden style={{ fontSize: 18, lineHeight: 1 }}>
            {countryToFlag(portrait.favouriteType.nation)}
          </span>
          <span style={{ fontWeight: 800 }}>{portrait.favouriteType.nation}</span>
          <span style={{ color: 'var(--ink-2)', fontWeight: 700 }}>· {portrait.favouriteType.position}</span>
          <span className="fmx-num" style={{ color: 'var(--ink-3)', fontSize: 11 }}>
            {portrait.favouriteType.players} signed
          </span>
        </>
      ),
    });
  }
  if (rows.length === 0) return null;
  return (
    <>
      <SectionLabel>Manager portrait</SectionLabel>
      <KpiTile noPadding className="overflow-hidden">
        <ul className="divide-y divide-[color:var(--line-soft)]">
          {rows.map((r) => (
            <li
              key={r.tag}
              className="flex items-center flex-wrap"
              style={{ gap: 8, padding: '11px 13px' }}
            >
              <span
                style={{
                  fontSize: 9.5, fontWeight: 800, letterSpacing: '.08em',
                  textTransform: 'uppercase', color: 'var(--ink-4)',
                  minWidth: 92,
                }}
              >
                {r.tag}
              </span>
              <span className="flex items-center flex-wrap" style={{ gap: 6 }}>
                {r.body}
              </span>
            </li>
          ))}
        </ul>
      </KpiTile>
    </>
  );
}

function TrophiesByNation({ trophies }: { trophies: TrophyRow[] }) {
  return (
    <>
      <SectionLabel>Trophies · nation makeup</SectionLabel>
      <div className="flex flex-col at-grid" style={{ gap: 8 }}>
        {trophies.map((t) => (
          <TrophyCard key={t.trophyId} trophy={t} />
        ))}
      </div>
    </>
  );
}

type TrophyCardProps = { key?: React.Key; trophy: TrophyRow };
function TrophyCard({ trophy }: TrophyCardProps) {
  return (
    <KpiTile noPadding style={{ padding: '11px 13px' }}>
      <div className="flex items-center" style={{ gap: 10 }}>
        <TrophyImage competition={trophy.competition} size={22} />

        <div className="flex-1 min-w-0">
          <div className="truncate" style={{ fontWeight: 800, fontSize: 13.5, color: 'var(--ink)' }}>
            {trophy.competition}
            {trophy.teamName ? <span style={{ color: 'var(--ink-3)', fontWeight: 700 }}> · {trophy.teamName}</span> : null}
          </div>
          <div style={{ fontSize: 10.5, color: 'var(--ink-3)', fontWeight: 700, marginTop: 1 }}>
            {trophy.seasonName ?? 'Historical'}
            {trophy.saveName ? ` · ${trophy.saveName}` : ''}
          </div>
        </div>
      </div>
      {trophy.squadSize > 0 ? (
        <>
          <div
            className="flex items-center flex-wrap"
            style={{
              gap: 7, marginTop: 9, paddingTop: 9,
              borderTop: '1px solid var(--line-soft)',
              fontSize: 11.5, color: 'var(--ink-2)', fontWeight: 700,
            }}
          >
            {trophy.majorityNation ? (
              <span className="inline-flex items-center" style={{ gap: 4 }}>
                <span aria-hidden style={{ fontSize: 15, lineHeight: 1 }}>
                  {countryToFlag(trophy.majorityNation)}
                </span>
                <span>{trophy.majorityNation}</span>
                {trophy.majorityPct != null ? (
                  <span className="fmx-num" style={{ color: 'var(--ink-3)' }}>· {trophy.majorityPct}%</span>
                ) : null}
              </span>
            ) : null}
            <span className="fmx-num" style={{ color: 'var(--ink-3)' }}>
              {trophy.uniqueNations} nation{trophy.uniqueNations === 1 ? '' : 's'} · {trophy.squadSize} player{trophy.squadSize === 1 ? '' : 's'}
              {trophy.unsetCount > 0 ? ` · ${trophy.unsetCount} unset` : ''}
            </span>
          </div>
          {trophy.nations && trophy.nations.length > 0 && (
            <div
              className="flex items-center flex-wrap"
              style={{ gap: 5, marginTop: 8 }}
              aria-label="Squad nation makeup"
            >
              {trophy.nations.map((n) => (
                <span
                  key={n.nation}
                  className="inline-flex items-center"
                  title={`${n.nation} · ${n.count} player${n.count === 1 ? '' : 's'}`}
                  style={{
                    gap: 4,
                    padding: '2px 7px',
                    borderRadius: 999,
                    background: 'var(--surface-2)',
                    border: '1px solid var(--line-soft)',
                    fontSize: 10.5,
                    fontWeight: 700,
                    color: 'var(--ink-2)',
                  }}
                >
                  <span aria-hidden style={{ fontSize: 12, lineHeight: 1 }}>
                    {countryToFlag(n.nation)}
                  </span>
                  <span>{n.nation}</span>
                  <span className="fmx-num" style={{ color: 'var(--ink-3)' }}>{n.count}</span>
                </span>
              ))}
            </div>
          )}
        </>
      ) : null}
    </KpiTile>
  );
}

function MiniKpi({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return (
    <KpiTile noPadding className="text-center" style={{ padding: '10px 8px' }}>
      <div className="fmx-num" style={{ fontSize: 22, fontWeight: 800, letterSpacing: '-.02em', color: tone ?? 'var(--ink)' }}>
        {value}
      </div>
      <div style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: '.06em', textTransform: 'uppercase', color: 'var(--ink-4)', marginTop: 2 }}>
        {label}
      </div>
    </KpiTile>
  );
}

type NationCardProps = { key?: React.Key; nation: AtlasNation; active: boolean; onOpen: () => void };
function NationCard({ nation, active, onOpen }: NationCardProps) {
  const star = nation.star;
  const starName = star ? (star.full_name?.trim() || playerDisplayName(star.name)) : null;
  const secondFlag = star && star.second_nation && star.second_nation !== star.nation
    ? countryToFlag(star.second_nation)
    : null;
  return (
    <KpiTile
      noPadding
      className="overflow-hidden"
      role="button"
      tabIndex={0}
      aria-pressed={active}
      aria-label={`Show players from ${nation.nation}`}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(); }
      }}
      style={{
        padding: 13, cursor: 'pointer',
        outline: active ? '2px solid var(--accent)' : undefined,
        outlineOffset: active ? -2 : undefined,
      }}
    >
      <div className="flex items-center" style={{ gap: 12 }}>
        <span aria-hidden style={{ fontSize: 32, lineHeight: 1 }} title={nation.nation}>
          {countryToFlag(nation.nation)}
        </span>
        <div className="flex-1 min-w-0">
          <div style={{ fontWeight: 800, fontSize: 15, letterSpacing: '.01em', color: 'var(--ink)' }}>
            {nation.nation}
            {!countryToIso(nation.nation) && (
              <span style={{ marginLeft: 6, fontSize: 10, fontWeight: 800, color: 'var(--neg)' }}>· not on map</span>
            )}
          </div>
          <div className="fmx-num" style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--ink-3)', marginTop: 2 }}>
            {nation.playerCount > 0
              ? `${nation.playerCount} player${nation.playerCount === 1 ? '' : 's'}`
              : `${nation.secondCount ?? 0} player${nation.secondCount === 1 ? '' : 's'} via second passport`}
            {nation.playerCount > 0 && (nation.secondCount ?? 0) > 0 ? ` (+${nation.secondCount} second passport)` : ''}
            {nation.playerCount > 0 && (
              <>
                {' · '}
                {nation.saveCount} save{nation.saveCount === 1 ? '' : 's'}
                {' · '}
                {nation.totalApps} apps · {nation.totalGoals}G
              </>
            )}
          </div>
        </div>
        <span aria-hidden style={{ color: 'var(--ink-4)', fontSize: 16, fontWeight: 800 }}>›</span>
      </div>
      {star && starName && (
        <div
          className="flex items-center"
          style={{
            gap: 8, marginTop: 10, paddingTop: 10,
            borderTop: '1px solid var(--line-soft)',
          }}
        >
          <span aria-hidden style={{ fontSize: 12, lineHeight: 1 }}>⭐</span>
          <div className="flex-1 min-w-0">
            <div className="flex items-center" style={{ gap: 5 }}>
              <span style={{ fontSize: 8.5, fontWeight: 800, letterSpacing: '.06em', color: 'var(--ink-4)', textTransform: 'uppercase' }}>
                Star
              </span>
              <span className="truncate" style={{ fontWeight: 700, fontSize: 13, color: 'var(--ink)' }}>
                {starName}
              </span>
              {secondFlag && (
                <span aria-hidden style={{ fontSize: 11, lineHeight: 1, opacity: 0.85 }}>
                  {secondFlag}
                </span>
              )}
            </div>
            <div className="fmx-num" style={{ fontSize: 10, color: 'var(--ink-3)', fontWeight: 700, marginTop: 1 }}>
              {star.position ?? '–'}
              {' · '}
              {star.apps} apps · {star.goals}G {star.assists}A
              {star.avg_rating != null ? ` · ${star.avg_rating.toFixed(2)} avg` : ''}
            </div>
          </div>
        </div>
      )}
      {nation.saveNames.length > 0 && (
        <div className="flex flex-wrap" style={{ gap: 5, marginTop: 8 }}>
          {nation.saveNames.map((sn) => (
            <span
              key={sn}
              className="fmx-num"
              style={{
                fontSize: 9.5, fontWeight: 700, letterSpacing: '.03em',
                padding: '2px 7px', borderRadius: 999,
                background: 'var(--surface-2)', color: 'var(--ink-3)',
                border: '1px solid var(--line-soft)',
              }}
            >
              {sn}
            </span>
          ))}
        </div>
      )}
    </KpiTile>
  );
}
