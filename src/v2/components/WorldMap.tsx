import * as React from 'react';
import { geoNaturalEarth1, geoPath } from 'd3-geo';
import { feature } from 'topojson-client';
import worldTopo from 'world-atlas/countries-110m.json';
import { M49_TO_ISO } from '../lib/isoM49';
import { SMALL_NATION_COORDS, UNNAMED_FEATURE_ISO } from '../lib/worldMapData';

/* ──────────────────────────────────────────────────────────────────────────
   WorldMap — chloropleth of the whole world for the Career Atlas. Each
   country the manager has ever coached a player from is painted in the
   accent colour, with the shade stepping up by player count. Countries
   with no players stay in a neutral surface tone, so a glance is enough
   to see where the career has been — and where it hasn't.

   The topojson is the classic Natural Earth 110m outlines (world-atlas
   countries-110m). Country ids are UN M49 numeric codes; we translate
   to ISO alpha-2 via `isoM49` and take counts keyed by alpha-2.

   Interaction: hover / tap a country to see its name and the number of
   players from there. On mobile a tap fires `onSelectCountry` too, so a
   parent can scroll to that nation's card in the list below the map.
   ────────────────────────────────────────────────────────────────────── */

type CountryFeature = {
  type: 'Feature';
  /** Missing on a few features (Kosovo, N. Cyprus, Somaliland). */
  id?: string;
  properties: { name: string };
  geometry: unknown;
};

type CountriesFC = { type: 'FeatureCollection'; features: CountryFeature[] };

// Convert once at module load — the topojson never changes.
const COUNTRIES: CountriesFC = feature(
  worldTopo as any,
  (worldTopo as any).objects.countries,
) as unknown as CountriesFC;

/** Steps for the count-based chloropleth — a bucket returns a tone from
 *  the accent palette. 0 means "no player from here"; the last bucket
 *  clamps everything ≥8. */
const BUCKETS: ReadonlyArray<{ min: number; opacity: number }> = [
  { min: 1, opacity: 0.28 },
  { min: 2, opacity: 0.42 },
  { min: 3, opacity: 0.56 },
  { min: 5, opacity: 0.72 },
  { min: 8, opacity: 0.9 },
];

export function bucketOpacityFor(n: number): number {
  let op = 0;
  for (const b of BUCKETS) if (n >= b.min) op = b.opacity;
  return op;
}

// Natural Earth 1 with the map fit to a 640×340 viewBox — good aspect
// for the sheet layout (roughly 1.88:1, matches the projection's own
// aspect closely enough that the map doesn't clip).
export const VIEW_W = 640;
export const VIEW_H = 340;
export const projection = geoNaturalEarth1()
  .scale(120)
  .translate([VIEW_W / 2, VIEW_H / 2 + 8]);
const pathGen = geoPath(projection);

// Pre-compute every country's projected SVG path once at module load so
// re-renders don't hammer d3-geo. Also drop Antarctica — it dominates
// the frame without contributing anything (no FM saves there).
type PathRow = { iso: string | null; name: string; d: string; key: string };
/** The country outlines with Antarctica left out — also what the in-game
 *  plugin's map is made from (src/worldMapPluginData.test.ts). */
export const MAP_FEATURES: CountryFeature[] = COUNTRIES.features.filter((f) => f.id !== '010');
/** A feature's ISO alpha-2, or null. */
export const featureIso = (f: CountryFeature): string | null =>
  (f.id ? M49_TO_ISO[f.id] : UNNAMED_FEATURE_ISO[f.properties.name]) ?? null;
export const PATHS: PathRow[] = COUNTRIES.features
  .filter((f) => f.id !== '010') // Antarctica
  .map((f) => ({
    iso: (f.id ? M49_TO_ISO[f.id] : UNNAMED_FEATURE_ISO[f.properties.name]) ?? null,
    name: f.properties.name,
    d: pathGen(f as any) ?? '',
    // The id-less features would all share `undefined` — key them by name.
    key: f.id ?? `name:${f.properties.name}`,
  }))
  .filter((r) => r.d.length > 0);

// Small states with no polygon at 110m, drawn as a dot instead.
type DotRow = { iso: string; x: number; y: number };
const DOTS: DotRow[] = Object.entries(SMALL_NATION_COORDS).flatMap(([iso, lonLat]) => {
  const xy = projection(lonLat);
  return xy ? [{ iso, x: xy[0], y: xy[1] }] : [];
});

/** Every ISO the map can show — as a polygon or as a dot. */
export const DRAWABLE_ISOS: ReadonlySet<string> = new Set([
  ...PATHS.map((r) => r.iso).filter((iso): iso is string => !!iso),
  ...DOTS.map((d) => d.iso),
]);

export type WorldMapProps = {
  /** ISO alpha-2 → player count. Countries not in the map are treated
   *  as zero and paint in the "empty" tone. */
  countsByIso: Record<string, number>;
  /** Optional: alpha-2 → free-text country name (as stored in the
   *  registry). Lets a parent supply the display name we know rather
   *  than the topojson's short one ("W. Sahara" → "Western Sahara"). */
  displayNameByIso?: Record<string, string>;
  /** Fires when a country is tapped. The parent typically scrolls to
   *  that country's card. */
  onSelectCountry?: (iso: string) => void;
  /** Alpha-2 of the country currently open below the map — drawn with a
   *  heavier outline so the selection is visible on the map too. */
  selectedIso?: string | null;
};

export function WorldMap({ countsByIso, displayNameByIso, onSelectCountry, selectedIso }: WorldMapProps) {
  const [hover, setHover] = React.useState<{ iso: string | null; name: string; count: number } | null>(null);

  // How many countries are actually painted — only ones the map can draw.
  const paintedCount = React.useMemo(
    () => Object.entries(countsByIso).filter(([iso, n]) => n > 0 && DRAWABLE_ISOS.has(iso)).length,
    [countsByIso],
  );
  // Small states only show once they have players — an empty dot per
  // micro-nation would just be noise.
  const dots = React.useMemo(
    () => DOTS.filter((d) => (countsByIso[d.iso] ?? 0) > 0),
    [countsByIso],
  );

  return (
    <div style={{ position: 'relative' }}>
      <svg
        viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label={`World map showing ${paintedCount} nation${paintedCount === 1 ? '' : 's'} you have managed players from`}
        style={{
          width: '100%',
          height: 'auto',
          display: 'block',
          background: 'var(--surface-2)',
          borderRadius: 12,
          border: '1px solid var(--line-soft)',
        }}
        onMouseLeave={() => setHover(null)}
      >
        {/* Ocean fill = the SVG background — countries sit on top. */}
        {PATHS.map((r) => {
          const count = r.iso ? countsByIso[r.iso] ?? 0 : 0;
          const opacity = bucketOpacityFor(count);
          const painted = opacity > 0;
          const displayName = r.iso ? displayNameByIso?.[r.iso] ?? r.name : r.name;
          return (
            <path
              key={r.key}
              d={r.d}
              fill={painted ? 'var(--accent)' : 'var(--surface-3)'}
              fillOpacity={painted ? opacity : 1}
              stroke="var(--line)"
              strokeWidth={0.35}
              style={{ cursor: r.iso ? 'pointer' : 'default', outline: 'none' }}
              onMouseEnter={() => setHover({ iso: r.iso, name: displayName, count })}
              onFocus={() => setHover({ iso: r.iso, name: displayName, count })}
              onClick={() => {
                if (r.iso && count > 0 && onSelectCountry) onSelectCountry(r.iso);
              }}
              onKeyDown={(e) => {
                if ((e.key === 'Enter' || e.key === ' ') && r.iso && count > 0 && onSelectCountry) {
                  e.preventDefault();
                  onSelectCountry(r.iso);
                }
              }}
              tabIndex={r.iso && count > 0 ? 0 : -1}
            >
              <title>{count > 0 ? `${displayName} · ${count} player${count === 1 ? '' : 's'}` : displayName}</title>
            </path>
          );
        })}
        {dots.map((d) => {
          const count = countsByIso[d.iso] ?? 0;
          const name = displayNameByIso?.[d.iso] ?? d.iso;
          const selected = d.iso === selectedIso;
          return (
            <circle
              key={`dot-${d.iso}`}
              cx={d.x}
              cy={d.y}
              r={3.2}
              fill="var(--accent)"
              fillOpacity={Math.max(bucketOpacityFor(count), 0.72)}
              stroke={selected ? 'var(--ink)' : 'var(--surface)'}
              strokeWidth={selected ? 1.1 : 0.8}
              style={{ cursor: 'pointer', outline: 'none' }}
              onMouseEnter={() => setHover({ iso: d.iso, name, count })}
              onFocus={() => setHover({ iso: d.iso, name, count })}
              onClick={() => onSelectCountry?.(d.iso)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelectCountry?.(d.iso); }
              }}
              tabIndex={0}
            >
              <title>{`${name} · ${count} player${count === 1 ? '' : 's'}`}</title>
            </circle>
          );
        })}
        {/* Selection outline — drawn after every country so neighbours
           can't paint over it. */}
        {selectedIso && PATHS.filter((r) => r.iso === selectedIso).map((r) => (
          <path
            key={`sel-${r.key}`}
            d={r.d}
            fill="none"
            stroke="var(--ink)"
            strokeWidth={1.1}
            style={{ pointerEvents: 'none' }}
          />
        ))}
      </svg>

      {/* Legend — the accent-tone scale so a glance decodes the shading. */}
      <div
        className="flex items-center"
        style={{ gap: 8, marginTop: 8, fontSize: 10.5, fontWeight: 700, color: 'var(--ink-3)' }}
      >
        <span style={{ letterSpacing: '.05em', textTransform: 'uppercase' }}>Players</span>
        <span className="flex items-center" style={{ gap: 3 }}>
          <LegendChip label="0" tone="empty" />
          <LegendChip label="1" opacity={BUCKETS[0].opacity} />
          <LegendChip label="2" opacity={BUCKETS[1].opacity} />
          <LegendChip label="3" opacity={BUCKETS[2].opacity} />
          <LegendChip label="5+" opacity={BUCKETS[3].opacity} />
          <LegendChip label="8+" opacity={BUCKETS[4].opacity} />
        </span>
        <span className="fmx-num" style={{ marginLeft: 'auto' }}>
          {paintedCount} nation{paintedCount === 1 ? '' : 's'} coloured
        </span>
      </div>

      {/* Hover / tap readout — pinned bottom-left of the map. */}
      {hover && (
        <div
          role="status"
          aria-live="polite"
          style={{
            position: 'absolute',
            left: 10,
            bottom: 44,
            padding: '6px 10px',
            borderRadius: 8,
            background: 'var(--surface)',
            border: '1px solid var(--line)',
            fontSize: 12,
            fontWeight: 700,
            color: 'var(--ink)',
            pointerEvents: 'none',
            boxShadow: '0 4px 14px rgba(0,0,0,.25)',
          }}
        >
          {hover.name}
          {hover.count > 0 ? (
            <span className="fmx-num" style={{ color: 'var(--ink-3)', marginLeft: 6 }}>
              · {hover.count} player{hover.count === 1 ? '' : 's'}
            </span>
          ) : (
            <span style={{ color: 'var(--ink-4)', marginLeft: 6, fontWeight: 600 }}>· never managed</span>
          )}
        </div>
      )}
    </div>
  );
}

function LegendChip({ label, opacity, tone }: { label: string; opacity?: number; tone?: 'empty' }) {
  return (
    <span className="flex items-center" style={{ gap: 3 }}>
      <i
        style={{
          width: 12,
          height: 12,
          borderRadius: 3,
          background: tone === 'empty' ? 'var(--surface-3)' : 'var(--accent)',
          opacity: tone === 'empty' ? 1 : opacity ?? 1,
          border: '1px solid var(--line)',
        }}
      />
      <span className="fmx-num" style={{ color: 'var(--ink-3)' }}>{label}</span>
    </span>
  );
}
