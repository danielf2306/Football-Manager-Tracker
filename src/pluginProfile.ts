/* ──────────────────────────────────────────────────────────────────────────
   pluginProfile — a player's profile screen in FM, read by the plugin (INS).

   FM27's profile header (fixture plugin/FMMatchData.Tests/fixtures/
   fm27-player-profile-dasa; the C# twin is Core/Screens/ProfileParser):
     …/PlayerReportHeaderRemapper<x>/<L>/Person/{Name,DateOfBirth,
        PositionCombinedStringLong,SquadNumber}
     …/<L>/<n>/Nation/Name · …/<L>/<n>/Team/Name
     …/PictureTeamRemapper<n>/<L>/1/Person/UniqueId
   <L> was 3, and 4 after an FM27 update (fixture fm27-player-profile-brazao).
   It is the one screen that carries a player's birth date and nation, so it
   fills the player's card: FM's values win, except the primary position the
   app already has when FM still lists it (as the squad read does).
   ────────────────────────────────────────────────────────────────────── */

import { decodeGameDate, decodeLinkText, fmPositions, type BindingLine } from './pluginScreens';

export interface PlayerProfileScreen {
  kind: 'player_profile';
  fmId: number;
  /** As FM shows him ("Eli Dasa"). */
  name: string;
  /** From the link's tooltip ("Elazar Dasa"). */
  fullName: string | null;
  birthDate: string | null;
  nation: string | null;
  /** The app's codes, in FM's (pitch) order. */
  positions: string[];
  shirtNumber: number | null;
  club: string | null;
}

const ROLES: Array<[string, string]> = [
  ['goalkeeper', 'GK'], ['defensive midfielder', 'DM'], ['attacking midfielder', 'AM'], ['wing-back', 'WB'],
  ['defender', 'D'], ['midfielder', 'M'], ['striker', 'ST'], ['forward', 'ST'],
];

/** FM's long position text → the app's codes, through the short form
 *  fmPositions reads: "Defender/Wing-Back (Right)" → "D/WB (R)" → RB, RWB. */
export function longPositions(text: string | null | undefined): string[] {
  const groups: string[] = [];
  for (const g of String(text ?? '').matchAll(/([^,(]+?)\s*(?:\(([^)]*)\))?\s*(?:,|$)/g)) {
    const codes = g[1].trim().split('/').map((r) => ROLES.find(([w]) => w === r.trim().toLowerCase())?.[1]).filter(Boolean);
    if (codes.length === 0) continue;
    const sides = (g[2] ?? '').split(/[,/\s]+/).map((s) => {
      const k = s.toLowerCase();
      return k === 'right' ? 'R' : k === 'left' ? 'L' : k === 'centre' || k === 'center' || k === 'central' ? 'C' : '';
    }).join('');
    groups.push(codes.join('/') + (sides ? ` (${sides})` : ''));
  }
  return fmPositions(groups.join(', '));
}

const HEADER = /^(.*\/PlayerReportHeaderRemapper[^/]*)\/(.*)$/;

export function parsePlayerProfile(lines: BindingLine[]): PlayerProfileScreen | null {
  let root: string | null = null;
  const f: Record<string, string> = {};
  for (const l of lines) {
    const m = l.path.match(HEADER);
    if (!m) continue;
    root ??= m[1];
    if (m[1] !== root) continue;
    const rest = m[2];
    // The header's own level was 3 until an FM27 update made it 4 (fixture
    // fm27-player-profile-brazao) — any one-digit level is read.
    const key = /^PictureTeamRemapper\d+\/[0-9A-F]\/1\/Person\/UniqueId$/.test(rest) ? 'id'
      : /^[0-9A-F]\/Person\/Name$/.test(rest) ? 'name'
      : /^[0-9A-F]\/Person\/DateOfBirth$/.test(rest) ? 'dob'
      : /^[0-9A-F]\/Person\/PositionCombinedStringLong$/.test(rest) ? 'positions'
      : /^[0-9A-F]\/Person\/SquadNumber$/.test(rest) ? 'shirt'
      : /^[0-9A-F]\/[0-9A-F]+\/Nation\/Name$/.test(rest) ? 'nation'
      : /^[0-9A-F]\/[0-9A-F]+\/Team\/Name$/.test(rest) ? 'club'
      : null;
    if (key && !(key in f)) f[key] = l.value;
  }
  const id = Number(f.id);
  if (!root || !Number.isInteger(id) || id <= 0 || !f.name) return null;
  const link = decodeLinkText(f.name);
  if (!link.display) return null;
  const text = (v: string | undefined) => (v ? decodeLinkText(v).display.trim() || null : null);
  const shirt = Number(f.shirt);
  return {
    kind: 'player_profile',
    fmId: id,
    name: link.display,
    fullName: link.full && link.full !== link.display ? link.full : null,
    birthDate: decodeGameDate(f.dob),
    nation: text(f.nation),
    positions: longPositions(f.positions),
    shirtNumber: Number.isInteger(shirt) && shirt > 0 ? shirt : null,
    club: text(f.club),
  };
}

export interface ProfilePlayerRow {
  name: string;
  fmId: number | null;
  fullName: string | null;
  birthDate: string | null;
  nation: string | null;
  position: string | null;
  secondaryPositions: string | null;
  shirtNumber: number | null;
}

export interface ProfilePlan {
  /** players columns → their new values (only what differs). */
  set: Record<string, string | number | null>;
  /** What changed, for the log / the push ("born 1992-12-03", "Israel", …). */
  changes: string[];
}

/** What a profile read changes on the player's card. FM's values win; the
 *  app's primary position stays when FM still lists it. */
export function planProfile(p: PlayerProfileScreen, row: ProfilePlayerRow): ProfilePlan {
  const set: ProfilePlan['set'] = {};
  const changes: string[] = [];
  if (row.fmId == null) set.fm_id = p.fmId;
  if (!row.fullName && p.fullName && p.fullName !== row.name) set.full_name = p.fullName;
  if (p.birthDate && p.birthDate !== row.birthDate) { set.birth_date = p.birthDate; changes.push(`born ${p.birthDate}`); }
  if (p.nation && p.nation !== row.nation) { set.nation = p.nation; changes.push(p.nation); }
  if (p.shirtNumber != null && p.shirtNumber !== row.shirtNumber) { set.shirt_number = p.shirtNumber; changes.push(`#${p.shirtNumber}`); }
  if (p.positions.length > 0) {
    const primary = row.position && p.positions.includes(row.position) ? row.position : p.positions[0];
    const secondary = p.positions.filter((x) => x !== primary).join(',') || null;
    const before = [row.position, row.secondaryPositions].filter(Boolean).join(',');
    if (primary !== row.position) set.position = primary;
    if (secondary !== (row.secondaryPositions || null)) set.secondary_positions = secondary;
    if (('position' in set || 'secondary_positions' in set) && [primary, secondary].filter(Boolean).join(',') !== before) {
      changes.push([primary, secondary].filter(Boolean).join(', ').replace(/,(?! )/g, ', '));
    }
  }
  return { set, changes };
}
