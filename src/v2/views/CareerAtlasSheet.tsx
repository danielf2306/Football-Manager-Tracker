import * as React from 'react';
import {
  Sheet,
  SheetTitle,
  SheetDescription,
  SheetCloseButton,
} from '@/src/components/ui/Sheet';
import { KpiTile } from '@/src/components/ui/KpiTile';
import { useFetch } from '../hooks/useFetch';
import { countryToFlag } from '../lib/countryFlags';
import { playerDisplayName, usePlayerFullNameVersion } from '../lib/playerDisplay';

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

type AtlasResponse = {
  totalPlayers: number;
  totalCountries: number;
  totalSaves: number;
  nations: AtlasNation[];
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
          <div className="flex flex-col" style={{ gap: 10 }}>
            {data.nations.map((n) => (
              <NationCard nation={n} />
            ))}
          </div>
        </>
      )}
    </Sheet>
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
    <KpiTile noPadding className="overflow-hidden" style={{ padding: 13 }}>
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
