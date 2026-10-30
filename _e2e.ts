import { readFileSync } from 'fs'; import { gunzipSync } from 'zlib';
const B = 'http://localhost:3124';
const j = async (path: string, body?: any, method = body ? 'POST' : 'GET') => {
  const r = await fetch(B + path, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); try { return JSON.parse(t); } catch { return t; }
};
const fx = JSON.parse(gunzipSync(readFileSync('src/__fixtures__/match-events/tiberias-2-2.json.gz')).toString());
const save = await j('/api/saves', { name: 'E2E27', gameVersion: 'FM27', teamName: 'Maccabi Haifa' });
console.log('save', JSON.stringify(save).slice(0, 200));
const saves = await j('/api/saves');
console.log(JSON.stringify(saves).slice(0, 300));
const ten = await j('/api/saves/1/switch-club', { teamName: 'Maccabi Haifa' });
const season = await j('/api/seasons', { name: '2026/27', team_name: 'Maccabi Haifa', tenureId: ten.tenureId, league_name: "Ligat Ha'Al" });
console.log('season', season.id);
const ours = Object.entries(fx.players as Record<string, any>).filter(([, p]) => p.team === 0);
const appName = (n: string) => n.replace(/^\p{Lu}\.\s+/u, '');
const played = new Set<number>(fx.match_events.rows.flatMap((r: number[]) => r.slice(4)));
const players = ours.filter(([id]) => played.has(Number(id))).map(([id, p]) => ({
  name: appName(p.name), fm_id: Number(id), rating: 7, goals: ['E. Dasa', 'I. Toklomati'].includes(p.name) ? 1 : 0,
  assists: ['A. Mohamed', 'Bruninho'].includes(p.name) ? 1 : 0, minutes_played: 90, started: true,
}));
const match = {
  fm_match_id: '3831376432640', opponent: 'Ironi Tiberias', competition: 'Gvia HaToto Al', match_date: '2026-07-25',
  goals_for: 2, goals_against: 2, venue: 'home', players,
  goal_events: [
    { player_name: 'Dasa', assist_player_name: 'Mohamed', minute: 17 },
    { player_name: 'Toklomati', assist_player_name: 'Bruninho', minute: 24 },
  ],
  opposition_goal_events: [{ scorer_name: 'Miranyan', minute: 28 }, { scorer_name: 'Farhud', minute: 97 }],
  attendance: 17595,
  fm_info: { weather: 'Breezy', potm: 'Samir Farhud', potm_rating: 7.94 },
  fm_opposition_players: [{ name: 'Ghanem', shirt: 10, rating: 7.92 }, { name: 'Miranyan', shirt: 9, rating: 7.01, goals: 1 }],
  match_events: fx.match_events,
};
const r = await j('/api/plugin/matches', { eventId: 'e2e-1', save: 'E2E27', matches: [match] });
console.log('upload', JSON.stringify(r).slice(0, 300));
const stats = await j(`/api/seasons/${season.id}/stats`);
const m = (stats.matches ?? [])[0];
console.log('match id', m?.id, 'goals', JSON.stringify(m?.goal_events));
const x = await j(`/api/matches/${m.id}/fm-player-stats`);
console.log(JSON.stringify(x.info));
console.log(JSON.stringify(x.goals));
console.log(Object.keys(x.events).length, 'players with event stats', JSON.stringify(Object.values(x.events)[0]));
// Re-send (enrichment path): nothing breaks, nothing duplicated.
const r2 = await j('/api/plugin/matches', { eventId: 'e2e-2', save: 'E2E27', matches: [match] });
console.log('resend', JSON.stringify(r2).slice(0, 300));
