import { countryToIso } from './countryFlags';

/* ──────────────────────────────────────────────────────────────────────────
   worldMapData — the pure bits behind the Career Atlas world map.

   The 110m Natural Earth outlines have no polygon for small states (Malta,
   the Faroes, Singapore, most of the Caribbean…), so those are drawn as a
   dot at the coordinates below instead. Every ISO the flag registry knows
   is therefore drawable, either as a polygon or as a dot.
   ────────────────────────────────────────────────────────────────────── */

/** ISO alpha-2 → [longitude, latitude] for nations the 110m map can't draw. */
export const SMALL_NATION_COORDS: Record<string, [number, number]> = {
  AD: [1.52, 42.55], AG: [-61.8, 17.1], AI: [-63.05, 18.22], AS: [-170.7, -14.3],
  AW: [-69.97, 12.52], BB: [-59.55, 13.19], BH: [50.55, 26.07], BM: [-64.75, 32.3],
  CK: [-159.78, -21.24], CV: [-23.6, 15.1], CW: [-68.99, 12.17], DM: [-61.37, 15.41],
  FM: [158.2, 6.92], FO: [-6.91, 61.89], GD: [-61.68, 12.12], GF: [-53.1, 3.93],
  GI: [-5.35, 36.14], GP: [-61.55, 16.25], GU: [144.79, 13.44], HK: [114.17, 22.32],
  KI: [173.0, 1.87], KM: [43.87, -11.88], KN: [-62.78, 17.36], KY: [-81.25, 19.3],
  LC: [-60.98, 13.91], LI: [9.55, 47.16], MC: [7.42, 43.74], MF: [-63.08, 18.07],
  MH: [171.18, 7.13], MO: [113.55, 22.2], MP: [145.75, 15.2], MQ: [-61.02, 14.64],
  MS: [-62.19, 16.74], MT: [14.38, 35.94], MU: [57.55, -20.35], MV: [73.22, 3.2],
  NR: [166.93, -0.52], NU: [-169.87, -19.05], PF: [-149.4, -17.65], PW: [134.58, 7.51],
  RE: [55.54, -21.12], SC: [55.49, -4.68], SG: [103.82, 1.35], SM: [12.46, 43.94],
  ST: [6.61, 0.19], SX: [-63.05, 18.04], TC: [-71.8, 21.8], TK: [-171.85, -9.2],
  TO: [-175.2, -21.18], TV: [179.19, -8.52], VA: [12.45, 41.9], VC: [-61.2, 13.25],
  VG: [-64.62, 18.42], VI: [-64.9, 18.34], WF: [-176.2, -13.29], WS: [-172.1, -13.76],
};

/** Features in world-atlas countries-110m that ship without an `id`. They
 *  get one from their name so they still take a colour and a unique key. */
export const UNNAMED_FEATURE_ISO: Record<string, string> = {
  Kosovo: 'XK',
  'N. Cyprus': 'CY',
  Somaliland: 'SO',
};

/** Map key for a nation — home nations collapse onto the single UK polygon
 *  the topojson draws. */
export function mapIsoFor(nation: string | null | undefined): string | null {
  const iso = countryToIso(nation);
  if (!iso) return null;
  return iso.startsWith('GB-') ? 'GB' : iso;
}

/** ISO → number of distinct players with that country as their nation or
 *  second passport. A player whose two nations land on the same shape
 *  (England + Wales → the UK) counts once there, not twice. */
export function countPlayersByMapIso(
  players: ReadonlyArray<{ nation: string | null; second_nation: string | null }>,
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const p of players) {
    const isos = new Set<string>();
    for (const n of [p.nation, p.second_nation]) {
      const iso = mapIsoFor(n);
      if (iso) isos.add(iso);
    }
    for (const iso of isos) counts[iso] = (counts[iso] ?? 0) + 1;
  }
  return counts;
}
