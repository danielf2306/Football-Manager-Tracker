import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { geoArea, geoCentroid, geoPath } from 'd3-geo';
import { MAP_FEATURES, PATHS, VIEW_H, VIEW_W, bucketOpacityFor, featureIso, projection } from './v2/components/WorldMap';
import { countryIsoTable } from './v2/lib/countryFlags';
import { SMALL_NATION_COORDS } from './v2/lib/worldMapData';

// The in-game plugin (plugin/FMMatchData) draws the Career Atlas map from two
// files made here, both embedded in its DLL:
//  • Data/worldmap.json — where each country sits on the map (a fraction of
//    its width / height) and every spelling of a country → its ISO;
//  • Data/worldmap.svg — the app's own outlines, one path per country,
//    rendered by scripts/render_plugin_worldmap.mjs to Data/worldmap.png (all
//    the land) and Data/worldmap/<ISO>.png (each country alone, cut to the
//    box worldmap.json's `shapes` gives it) — the plugin lays a country's
//    picture over the map, tinted, to paint it as the app does.
// Core/WorldMap.cs ports the lookup; its tests pin the samples below.
const DIR = join(__dirname, '..', 'plugin/FMMatchData/Data');
const HOW = 'UPDATE_GOLDEN=1 npx vitest run src/worldMapPluginData.test.ts && node scripts/render_plugin_worldmap.mjs';

const round = (n: number) => Math.round(n * 10000) / 10000;

/** ISO → [x, y] on the map, 0–1: a country at the middle of its largest
 *  piece of land (France without Guiana, the USA without Alaska), a small
 *  state at its dot. */
function places(): Record<string, [number, number]> {
  const out: Record<string, [number, number]> = {};
  const put = (iso: string, lonLat: [number, number]) => {
    const xy = projection(lonLat);
    if (xy) out[iso] = [round(xy[0] / VIEW_W), round(xy[1] / VIEW_H)];
  };
  for (const f of MAP_FEATURES) {
    const iso = featureIso(f);
    if (!iso || out[iso]) continue;
    const g = f.geometry as { type: string; coordinates: unknown[] };
    const pieces = g.type === 'MultiPolygon'
      ? g.coordinates.map((c) => ({ type: 'Polygon', coordinates: c }))
      : [g];
    const largest = pieces.reduce((a, b) => (geoArea(b as never) > geoArea(a as never) ? b : a));
    put(iso, geoCentroid(largest as never) as [number, number]);
  }
  for (const [iso, lonLat] of Object.entries(SMALL_NATION_COORDS)) if (!out[iso]) put(iso, lonLat);
  return out;
}

/** ISO → the box [x, y, w, h] (0–1 of the map, on whole map units) its
 *  outline fits in — every piece of it (the USA with Alaska). */
function shapes(): Record<string, [number, number, number, number]> {
  const path = geoPath(projection);
  const box: Record<string, [number, number, number, number]> = {};
  for (const f of MAP_FEATURES) {
    const iso = featureIso(f);
    if (!iso) continue;
    const [[x0, y0], [x1, y1]] = path.bounds(f as never);
    if (![x0, y0, x1, y1].every(Number.isFinite)) continue;
    const b = box[iso];
    box[iso] = b ? [Math.min(b[0], x0), Math.min(b[1], y0), Math.max(b[2], x1), Math.max(b[3], y1)] : [x0, y0, x1, y1];
  }
  const out: Record<string, [number, number, number, number]> = {};
  for (const [iso, [x0, y0, x1, y1]] of Object.entries(box)) {
    const l = Math.max(0, Math.floor(x0 - 1)), t = Math.max(0, Math.floor(y0 - 1));
    const r = Math.min(VIEW_W, Math.ceil(x1 + 1)), b = Math.min(VIEW_H, Math.ceil(y1 + 1));
    out[iso] = [round(l / VIEW_W), round(t / VIEW_H), round((r - l) / VIEW_W), round((b - t) / VIEW_H)];
  }
  return out;
}

function expected() {
  const where = places();
  // Home nations sit on the one UK shape, as in the app (mapIsoFor).
  const names: Record<string, string> = {};
  for (const [name, iso] of Object.entries(countryIsoTable())) {
    const mapIso = iso.startsWith('GB-') ? 'GB' : iso;
    if (where[mapIso]) names[name] = mapIso;
  }
  // Every spelling → the ISO its flag is filed under (England keeps its own:
  // Data/flags/GB-ENG.png, drawn by scripts/render_plugin_flags.mjs).
  return { width: VIEW_W, height: VIEW_H, places: where, shapes: shapes(), names, flags: countryIsoTable() };
}

const svg = () =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VIEW_W} ${VIEW_H}" width="${VIEW_W * 2}" height="${VIEW_H * 2}">`
  + `<g fill="#ffffff" stroke="#ffffff" stroke-width="0.3">`
  + [...new Set(PATHS.map((p) => p.iso ?? 'none'))].sort()
    .map((iso) => `<path id="s-${iso}" d="${PATHS.filter((p) => (p.iso ?? 'none') === iso).map((p) => p.d).join(' ')}"/>`).join('')
  + `</g></svg>\n`;

describe('the plugin\'s world map', () => {
  it('worldmap.json holds the app\'s map places and country names', () => {
    const file = join(DIR, 'worldmap.json');
    if (process.env.UPDATE_GOLDEN === '1') writeFileSync(file, JSON.stringify(expected(), null, 1) + '\n');
    expect(existsSync(file), HOW).toBe(true);
    expect(JSON.parse(readFileSync(file, 'utf8')), HOW).toEqual(expected());
  });

  it('worldmap.svg is the app\'s outlines', () => {
    const file = join(DIR, 'worldmap.svg');
    if (process.env.UPDATE_GOLDEN === '1') writeFileSync(file, svg());
    expect(existsSync(file), HOW).toBe(true);
    expect(readFileSync(file, 'utf8') === svg(), HOW).toBe(true);
    expect(existsSync(join(DIR, 'worldmap.png')), HOW).toBe(true);
    for (const iso of Object.keys(shapes())) expect(existsSync(join(DIR, 'worldmap', `${iso}.png`)), `${iso} — ${HOW}`).toBe(true);
  });

  it('every country has its flag picture', () => {
    const how = 'node scripts/render_plugin_flags.mjs <flag-icons folder>';
    for (const iso of new Set(Object.values(countryIsoTable()))) expect(existsSync(join(DIR, 'flags', `${iso}.png`)), `${iso} — ${how}`).toBe(true);
  });

  // The same steps in Core/WorldMap.Shade (WorldMapTests.cs).
  it.each([[0, 0], [1, 0.28], [2, 0.42], [4, 0.56], [5, 0.72], [8, 0.9], [30, 0.9]])('%i players → shade %f', (n, shade) => {
    expect(bucketOpacityFor(n)).toBe(shade);
  });

  // The same names in plugin/FMMatchData.Tests/WorldMapTests.cs.
  it.each([
    ['Israel', 'IL'], ['Côte d\'Ivoire', 'CI'], ['England', 'GB'], ['Malta', 'MT'], ['Atlantis', null],
  ])('%s', (name, iso) => {
    const e = expected();
    const key = name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    expect(e.names[key] ?? null).toBe(iso);
  });
});
