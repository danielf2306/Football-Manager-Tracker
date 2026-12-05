/* ──────────────────────────────────────────────────────────────────────────
   offlineExport — the app's matches in the in-game plugin's shape
   (plugin/FMMatchData Core/Store.cs: StoredMatch / StoredPlayer / StoredGoal),
   for GET /api/offline-export → the plugin's one-off import.json.

   Everything a match carries goes across, so the plugin starts from the
   whole history: ratings, minutes, cards and their minutes, every FM number
   per player (fm_stats), both teams' stats, our goals with minute / assister /
   penalty / own goal, their goals, their rated players, manager, stadium,
   attendance, weather, player of the match. Pure; rows in, objects out.
   ────────────────────────────────────────────────────────────────────── */

const json = (v: unknown): any => {
  if (v == null || v === '') return undefined;
  if (typeof v === 'object') return v;
  try { return JSON.parse(String(v)); } catch { return undefined; }
};
const n = (v: unknown): number | undefined => (v == null || v === '' || !Number.isFinite(Number(v)) ? undefined : Number(v));
const s = (v: unknown): string | undefined => (v == null || String(v).trim() === '' ? undefined : String(v));
const b = (v: unknown): boolean | undefined => (v == null ? undefined : v === true || Number(v) === 1 || v === 't' || v === 'true');

/** A number map with numbers only (fm_stats, a team-stats side). */
function numbers(v: unknown): Record<string, number> | undefined {
  const o = json(v);
  if (!o || typeof o !== 'object' || Array.isArray(o)) return undefined;
  const out: Record<string, number> = {};
  for (const [k, x] of Object.entries(o)) if (typeof x === 'number' && Number.isFinite(x)) out[k] = x;
  return Object.keys(out).length ? out : undefined;
}

export function exportPlayer(r: any): Record<string, unknown> {
  const rating = n(r.rating);
  return {
    name: String(r.name ?? ''),
    goals: n(r.goals) ?? 0,
    assists: n(r.assists) ?? 0,
    rating: rating != null && rating > 0 ? rating : undefined,
    fmId: n(r.fm_id),
    position: s(r.position),
    started: b(r.started),
    minutes: n(r.minutes_played),
    subOn: n(r.sub_on_minute),
    subOff: n(r.sub_off_minute),
    yellow: n(r.yellow_cards),
    red: n(r.red_cards),
    yellowMinute: n(r.yellow_card_minute),
    redMinute: n(r.red_card_minute),
    stats: numbers(r.fm_stats),
  };
}

export function exportGoal(r: any): Record<string, unknown> {
  const own = b(r.is_own_goal) ?? false;
  return {
    scorer: String((own ? r.og_player_name ?? r.scorer : r.scorer ?? r.og_player_name) ?? ''),
    assist: s(r.assist),
    minute: n(r.minute) ?? 0,
    ownGoal: own,
    penalty: b(r.is_penalty) ?? false,
  };
}

/** The match's own columns the plugin keeps (players / goals are added by the route). */
export function exportMatchExtras(m: any): Record<string, unknown> {
  const team = json(m.fm_team_stats);
  const us = numbers(team?.us);
  const them = numbers(team?.them);
  const theirPlayers = json(m.fm_opposition_players);
  return {
    stadium: s(m.stadium),
    opponentManager: s(m.opponent_manager),
    // Taken from the season's other meetings (src/managerFill.ts) — never a source for another match.
    managerInferred: Number(m.manager_inferred) === 1 || m.manager_inferred === true ? true : undefined,
    attendance: n(m.attendance),
    weather: s(m.weather),
    potm: s(m.fm_potm),
    potmRating: n(m.fm_potm_rating),
    // How it was settled beyond 90' (src/matchDecided.ts).
    extraTime: m.extra_time == null ? undefined : !!Number(m.extra_time),
    pensFor: m.pens_for != null && m.pens_against != null ? n(m.pens_for) : undefined,
    pensAgainst: m.pens_for != null && m.pens_against != null ? n(m.pens_against) : undefined,
    teamStats: us || them ? { us: us ?? {}, them: them ?? {} } : undefined,
    theirPlayers: Array.isArray(theirPlayers) && theirPlayers.length
      ? theirPlayers.map((p: any) => ({
        name: String(p?.name ?? ''), fullName: s(p?.full_name), shirt: n(p?.shirt), rating: n(p?.rating),
        goals: n(p?.goals) ?? 0, assists: n(p?.assists) ?? 0, red: !!p?.red, sub: !!p?.sub,
      }))
      : undefined,
  };
}

/** Our league's tables (competition NULL = the season's league), UEFA
 *  league phases and cup groups (label = the group), in the plugin's
 *  StoredTable shape. A snapshot with no competition to file it under is left out. */
export function exportTables(snapshots: any[], entries: any[], isCup: (name: string) => boolean): Record<string, unknown>[] {
  const rows = new Map<number, any[]>();
  for (const e of entries) {
    const k = Number(e.snapshot_id);
    if (!rows.has(k)) rows.set(k, []);
    rows.get(k)!.push(e);
  }
  const out: Record<string, unknown>[] = [];
  for (const snap of snapshots) {
    const competition = snap.competition ?? snap.league_name;
    const list = rows.get(Number(snap.id)) ?? [];
    if (!competition || list.length === 0) continue;
    out.push({
      saveKey: `app-${snap.save_id}`,
      season: snap.season_name ?? undefined,
      competition,
      group: isCup(competition) ? snap.label ?? null : null,
      played: n(snap.matches_played_at_upload) ?? 0,
      readAt: snap.uploaded_at == null ? undefined : snap.uploaded_at instanceof Date ? snap.uploaded_at.toISOString() : String(snap.uploaded_at),
      rows: list.sort((a, b) => Number(a.position) - Number(b.position)).map((e) => ({
        position: n(e.position) ?? 0, team: String(e.team_name ?? ''), played: n(e.matches_played) ?? 0,
        won: n(e.wins), drawn: n(e.draws), lost: n(e.losses), goalsFor: n(e.goals_for) ?? 0, goalsAgainst: n(e.goals_against) ?? 0,
        goalDifference: n(e.goal_difference) ?? 0, points: n(e.points) ?? 0,
      })),
    });
  }
  return out;
}

const ROUND_ORDER = ['r32', 'playoff', 'r16', 'qf', 'sf', 'final'];

/** Each season's knockout trees (the latest bracket per competition), in the plugin's StoredBracket shape. */
export function exportBrackets(brackets: any[], ties: any[]): Record<string, unknown>[] {
  const latest = new Map<string, any>();
  for (const b of brackets) {
    const k = `${b.season_id}|${b.competition}`;
    if (!latest.has(k) || Number(b.id) > Number(latest.get(k).id)) latest.set(k, b);
  }
  const out: Record<string, unknown>[] = [];
  for (const b of latest.values()) {
    const list = ties.filter((t) => Number(t.bracket_id) === Number(b.id))
      .sort((x, y) => ROUND_ORDER.indexOf(x.round_key) - ROUND_ORDER.indexOf(y.round_key) || Number(x.slot) - Number(y.slot));
    if (list.length === 0) continue;
    out.push({
      saveKey: `app-${b.save_id}`,
      season: b.season_name ?? undefined,
      competition: String(b.competition),
      ties: list.map((t) => ({
        round_key: t.round_key, slot: n(t.slot) ?? 0, home_team: String(t.home_team ?? ''), away_team: s(t.away_team) ?? null,
        leg1_home_score: n(t.leg1_home_score) ?? null, leg1_away_score: n(t.leg1_away_score) ?? null,
        leg2_home_score: n(t.leg2_home_score) ?? null, leg2_away_score: n(t.leg2_away_score) ?? null,
        agg_home: n(t.agg_home) ?? null, agg_away: n(t.agg_away) ?? null, pens_home: n(t.pens_home) ?? null, pens_away: n(t.pens_away) ?? null,
        winner_team: s(t.winner_team) ?? null,
      })),
    });
  }
  return out;
}

/** The clubs' Hall of Fame (hall_of_fame) in the plugin's HofEntry shape — its ids stay, so a re-import never doubles one. */
export function exportHallOfFame(rows: any[]): Record<string, unknown>[] {
  return rows
    .filter((r) => s(r.team_name) && s(r.category))
    .map((r) => ({
      id: `app-hof-${r.id}`,
      club: String(r.team_name),
      category: String(r.category),
      player: s(r.player_name),
      value: s(r.value) ?? (n(r.numeric_value) ? String(n(r.numeric_value)) : undefined),
      detail: s(r.detail),
      shirt: n(r.shirt_number),
      sort: n(r.sort_order) ?? 0,
    }));
}

/** The players' own details (players) in the plugin's PlayerProfile shape — only rows with
 *  something to carry (birth date, position, shirt, nation, full name), so the Tracker's
 *  player pages start with what the app already knows. */
export function exportPlayerProfiles(rows: any[]): Record<string, unknown>[] {
  return rows
    .filter((r) => s(r.name) && (s(r.birth_date) || s(r.position) || n(r.shirt_number) || s(r.nation) || s(r.full_name)))
    .map((r) => ({
      name: String(r.name),
      fullName: s(r.full_name),
      fmId: n(r.fm_id),
      birthDate: s(r.birth_date)?.slice(0, 10),
      position: s(r.position),
      secondaryPositions: s(r.secondary_positions),
      shirt: n(r.shirt_number),
      nation: s(r.nation),
      secondNation: s(r.second_nation),
    }));
}

/** Each save's squad as the plugin last listed it (app_config `plugin_squad:<saveId>` → player
 *  rows), for the in-game Tracker's saves that have none of their own (FM Match Data 0.32.0). */
export function exportSquads(stored: Array<{ saveId: number; at?: string | null; playerIds: number[] }>, players: any[]): Record<string, unknown>[] {
  const byId = new Map(players.map((p) => [Number(p.id), p]));
  return stored
    .map((sq) => ({
      saveKey: `app-${sq.saveId}`,
      readAt: sq.at ?? undefined,
      players: sq.playerIds.map((id) => byId.get(Number(id))).filter((p) => p && n(p.fm_id) && s(p.name)).map((p) => ({
        fmId: n(p.fm_id),
        name: String(p.name),
        fullName: s(p.full_name),
        shirt: n(p.shirt_number),
        positions: [s(p.position), ...String(p.secondary_positions ?? '').split(',').map((x) => x.trim())].filter((x): x is string => !!x),
      })),
    }))
    .filter((sq) => sq.players.length > 0);
}
