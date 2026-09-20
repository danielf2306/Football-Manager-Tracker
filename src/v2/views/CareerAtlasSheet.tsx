import * as React from 'react';
import {
  Sheet,
  SheetTitle,
  SheetDescription,
  SheetCloseButton,
} from '@/src/components/ui/Sheet';
import { KpiTile } from '@/src/components/ui/KpiTile';
import { useFetch } from '../hooks/useFetch';
import { countryToFlag, countryToIso } from '../lib/countryFlags';
import { playerDisplayName, usePlayerFullNameVersion } from '../lib/playerDisplay';
import { WorldMap } from '../components/WorldMap';

/* ──────────────────────────────────────────────────────────────────────────
   CareerAtlasSheet — cross-save "nations atlas". Every country you've
   ever managed a player from, ranked by count, with the ⭐ Star of that
   nation across every save and the save names the country has appeared
   in. Meant for the Saves Home / Universe context — not scoped to any
   single save.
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

type AtlasNation = {
  nation: string;
  playerCount: number;
  saveCount: number;
  totalApps: number;
  totalGoals: number;
  star: AtlasStar | null;
  saveNames: string[];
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
  /** Free-text country name → unique-player count that combines
   *  primary nation AND second passport. Feeds the world-map
   *  chloropleth — kept separate from `nations` so the ranked list
   *  still sorts on primary-only counts. */
  mapCounts?: Record<string, number>;
  trophies?: TrophyRow[];
  portrait?: Portrait;
};

export function CareerAtlasSheet({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  usePlayerFullNameVersion();
  const { data, loading, error } = useFetch<AtlasResponse>(
    open ? '/api/nations/atlas' : null,
    { persistKey: 'nations-atlas' },
  );

  // Build the ISO-alpha-2 → player-count map for the WorldMap. Uses the
  // server's `mapCounts` (which sums primary nation + second passport
  // per player) when present, so a Shtaifman with an Austrian second
  // nation lights up Austria as well as Israel. Falls back to the
  // primary-only counts on older servers. Home-nation codes
  // (GB-ENG / GB-SCT / GB-WLS) collapse to GB in the topojson we render,
  // so their counts sum onto that single polygon.
  const { countsByIso, displayNameByIso, nationByIso } = React.useMemo(() => {
    const counts: Record<string, number> = {};
    const displayNames: Record<string, string> = {};
    const nationByIsoMap: Record<string, string> = {};
    const source: Array<{ nation: string; count: number }> = data?.mapCounts
      ? Object.entries(data.mapCounts).map(([nation, count]) => ({ nation, count }))
      : (data?.nations ?? []).map((n) => ({ nation: n.nation, count: n.playerCount }));
    for (const { nation, count } of source) {
      const iso = countryToIso(nation);
      if (!iso) continue;
      const key = iso.startsWith('GB-') ? 'GB' : iso;
      counts[key] = (counts[key] ?? 0) + count;
      // First-seen name wins for the display map — good enough for hover.
      if (!displayNames[key]) displayNames[key] = nation;
      if (!nationByIsoMap[key]) nationByIsoMap[key] = nation;
    }
    return { countsByIso: counts, displayNameByIso: displayNames, nationByIso: nationByIsoMap };
  }, [data]);

  // Scroll the tapped country's card into view. Rows are keyed by the
  // raw nation name — same as the CareerAtlasSheet Nations list below.
  const nationsListRef = React.useRef<HTMLDivElement | null>(null);
  const onSelectCountry = React.useCallback((iso: string) => {
    const name = nationByIso[iso];
    if (!name || !nationsListRef.current) return;
    const el = nationsListRef.current.querySelector<HTMLElement>(`[data-nation="${cssEscape(name)}"]`);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [nationByIso]);

  return (
    <Sheet
      open={open}
      onClose={onClose}
      desktopWidth={760}
      ariaLabel="Career atlas"
      header={
        <>
          <div className="min-w-0">
            <SheetTitle>Career atlas 🌍</SheetTitle>
            <SheetDescription>
              {data
                ? `${data.totalPlayers} player${data.totalPlayers === 1 ? '' : 's'} from ${data.totalCountries} nation${data.totalCountries === 1 ? '' : 's'} across ${data.totalSaves} save${data.totalSaves === 1 ? '' : 's'}`
                : 'Every country you have managed a player from, across every save.'}
            </SheetDescription>
          </div>
          <SheetCloseButton><span className="bc-x" aria-hidden>✕</span></SheetCloseButton>
        </>
      }
    >
      {loading && !data && (
        <div className="text-center text-[color:var(--ink-3)] py-12 text-sm">Loading…</div>
      )}
      {error && (
        <div className="text-center text-[color:var(--neg)] py-12 text-sm">
          Failed to load: {error}
        </div>
      )}
      {data && data.nations.length === 0 && (
        <div className="text-center text-[color:var(--ink-3)] py-12 text-sm">
          Set the Nation field on some of your players and they'll show up here.
        </div>
      )}
      {data && data.nations.length > 0 && (
        <>
          <div className="grid grid-cols-3 gap-2" style={{ marginBottom: 16 }}>
            <MiniKpi label="Countries" value={data.totalCountries} />
            <MiniKpi label="Players" value={data.totalPlayers} />
            <MiniKpi label="Saves" value={data.totalSaves} />
          </div>

          {/* The map — every nation you've managed a player from painted
             in the accent tone, everything else neutral. Tap a country
             to jump to its card in the list below. */}
          <SectionLabel>World map</SectionLabel>
          <WorldMap
            countsByIso={countsByIso}
            displayNameByIso={displayNameByIso}
            onSelectCountry={onSelectCountry}
          />

          {/* Manager portrait — the cross-save personality readout. */}
          {data.portrait && (
            <ManagerPortrait portrait={data.portrait} />
          )}

          {/* Trophies by nation — one card per won trophy with the squad
             composition of that season. */}
          {data.trophies && data.trophies.length > 0 && (
            <TrophiesByNation trophies={data.trophies} />
          )}

          <SectionLabel>Nations</SectionLabel>
          <div ref={nationsListRef} className="flex flex-col" style={{ gap: 10 }}>
            {data.nations.map((n) => (
              <NationCard key={n.nation} nation={n} />
            ))}
          </div>
        </>
      )}
    </Sheet>
  );
}

// CSS.escape() polyfill for older Safari + Android WebView. The nation
// names we key on include a dot ("St. Kitts") and apostrophes ("Cote
// d'Ivoire"); a raw querySelector would treat those as CSS syntax.
function cssEscape(s: string): string {
  if (typeof (window as any).CSS?.escape === 'function') return (window as any).CSS.escape(s);
  return s.replace(/([\0-\x1f\x7f"#$%&'()*+,./:;<=>?@[\\\]^`{|}~])/g, '\\$1');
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
      <div className="flex flex-col" style={{ gap: 8 }}>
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
        <span aria-hidden style={{ fontSize: 20, lineHeight: 1 }}>🏆</span>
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

function MiniKpi({ label, value }: { label: string; value: number }) {
  return (
    <KpiTile noPadding className="text-center" style={{ padding: '10px 8px' }}>
      <div className="fmx-num" style={{ fontSize: 22, fontWeight: 800, letterSpacing: '-.02em', color: 'var(--ink)' }}>
        {value}
      </div>
      <div style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: '.06em', textTransform: 'uppercase', color: 'var(--ink-4)', marginTop: 2 }}>
        {label}
      </div>
    </KpiTile>
  );
}

type NationCardProps = { key?: React.Key; nation: AtlasNation };
function NationCard({ nation }: NationCardProps) {
  const star = nation.star;
  const starName = star ? (star.full_name?.trim() || playerDisplayName(star.name)) : null;
  const secondFlag = star && star.second_nation && star.second_nation !== star.nation
    ? countryToFlag(star.second_nation)
    : null;
  return (
    <KpiTile noPadding className="overflow-hidden" data-nation={nation.nation} style={{ padding: 13 }}>
      <div className="flex items-center" style={{ gap: 12 }}>
        <span aria-hidden style={{ fontSize: 32, lineHeight: 1 }} title={nation.nation}>
          {countryToFlag(nation.nation)}
        </span>
        <div className="flex-1 min-w-0">
          <div style={{ fontWeight: 800, fontSize: 15, letterSpacing: '.01em', color: 'var(--ink)' }}>
            {nation.nation}
          </div>
          <div className="fmx-num" style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--ink-3)', marginTop: 2 }}>
            {nation.playerCount} player{nation.playerCount === 1 ? '' : 's'}
            {' · '}
            {nation.saveCount} save{nation.saveCount === 1 ? '' : 's'}
            {' · '}
            {nation.totalApps} apps · {nation.totalGoals}G
          </div>
        </div>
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
