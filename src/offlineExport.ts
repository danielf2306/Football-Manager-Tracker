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
    attendance: n(m.attendance),
    weather: s(m.weather),
    potm: s(m.fm_potm),
    potmRating: n(m.fm_potm_rating),
    teamStats: us || them ? { us: us ?? {}, them: them ?? {} } : undefined,
    theirPlayers: Array.isArray(theirPlayers) && theirPlayers.length
      ? theirPlayers.map((p: any) => ({
        name: String(p?.name ?? ''), fullName: s(p?.full_name), shirt: n(p?.shirt), rating: n(p?.rating),
        goals: n(p?.goals) ?? 0, assists: n(p?.assists) ?? 0, red: !!p?.red, sub: !!p?.sub,
      }))
      : undefined,
  };
}
