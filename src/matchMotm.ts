/* ──────────────────────────────────────────────────────────────────────────
   matchMotm — the match card's ★ (MatchesList): FM's own Player of the Match
   (matches.fm_potm, from the report) when he is one of ours, else our best
   rating — when the match carries the XI's ratings. Matches the plugin
   recorded at the whistle carry no ratings then (has_advanced_stats = 0)
   and get them from the report later, so a full rated squad counts too.
   ────────────────────────────────────────────────────────────────────── */

export interface MotmPlayer { name: string; rating: number }

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').trim();
const surname = (s: string) => fold(s).split(/\s+/).pop() ?? '';

export function matchMotm(
  match: { has_advanced_stats?: number | boolean | null; fm_potm?: string | null; fm_potm_rating?: number | null },
  players: MotmPlayer[],
): MotmPlayer | null {
  const rated = players.filter((p) => p.rating > 0);
  if (match.fm_potm) {
    const key = fold(match.fm_potm);
    const same = rated.filter((p) => fold(p.name) === key);
    const bySurname = same.length ? same : rated.filter((p) => surname(p.name) === surname(match.fm_potm!));
    if (bySurname.length === 1) {
      const r = Number(match.fm_potm_rating);
      return { name: bySurname[0].name, rating: r > 0 ? r : bySurname[0].rating };
    }
  }
  const full = !!match.has_advanced_stats || (rated.length >= 11 && new Set(rated.map((p) => p.rating)).size > 1);
  if (!full) return null;
  let best: MotmPlayer | null = null;
  for (const p of rated) if (!best || p.rating > best.rating) best = { name: p.name, rating: p.rating };
  return best;
}
