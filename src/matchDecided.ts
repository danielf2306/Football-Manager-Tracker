/* ──────────────────────────────────────────────────────────────────────────
   matchDecided — how a match was settled beyond 90 minutes: after extra time
   (matches.extra_time) and / or on penalties (matches.pens_for /
   pens_against, ours first). The score columns stay the score after play;
   the shootout is never goals.

   Where it comes from:
   - extra time: the whistle recorder counts FM's periods and plays a match
     with more than two as 120 minutes (MatchParser.cs), so a player row with
     more than 90 minutes means extra time was played — the plugin sends no
     separate flag, and the same rule fills matches saved before this column.
   - penalties: the report's Match Events tile lists each shootout kick
     (codes 4 scored / 5 missed) — reportShootout() in pluginScreens.ts.
   The in-game plugin keeps the same rule (plugin/FMMatchData/Core/Decided.cs).
   ────────────────────────────────────────────────────────────────────── */

export interface MatchDecided {
  extra_time?: number | boolean | null;
  pens_for?: number | null;
  pens_against?: number | null;
}

const validPens = (n: unknown): number | null => {
  const v = typeof n === 'string' && n.trim() !== '' ? Number(n) : n;
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 30 ? v : null;
};

/** The shootout, ours first — only when both sides' kicks are known. */
export function shootoutOf(m: MatchDecided): { for: number; against: number } | null {
  const f = validPens(m.pens_for);
  const a = validPens(m.pens_against);
  return f != null && a != null ? { for: f, against: a } : null;
}

/** "AET", "pens 4–3", "AET · pens 4–3" — or null for a match settled in 90'. */
export function decidedLabel(m: MatchDecided | null | undefined): string | null {
  if (!m) return null;
  const parts: string[] = [];
  if (m.extra_time === true || m.extra_time === 1) parts.push('AET');
  const pens = shootoutOf(m);
  if (pens) parts.push(`pens ${pens.for}–${pens.against}`);
  return parts.length ? parts.join(' · ') : null;
}

/** Who went through on penalties: 'W' / 'L', null without a shootout. */
export function shootoutResult(m: MatchDecided): 'W' | 'L' | null {
  const p = shootoutOf(m);
  if (!p || p.for === p.against) return null;
  return p.for > p.against ? 'W' : 'L';
}

/** A plugin match payload → what it says about extra time / penalties.
 *  Extra time: an explicit `extra_time`, else a player who played more than
 *  90 minutes. Penalties: `pens_for` / `pens_against` when both are valid. */
export function decidedFromPayload(r: Record<string, unknown>): { extraTime: boolean | null; pensFor: number | null; pensAgainst: number | null } {
  let extraTime: boolean | null = r.extra_time === true || r.extra_time === 1 ? true : null;
  if (extraTime == null && Array.isArray(r.players)) {
    for (const p of r.players) {
      const mins = p && typeof p === 'object' ? Number((p as Record<string, unknown>).minutes_played) : NaN;
      if (Number.isFinite(mins) && mins > 90 && mins <= 130) { extraTime = true; break; }
    }
  }
  const f = validPens(r.pens_for);
  const a = validPens(r.pens_against);
  return { extraTime, pensFor: f != null && a != null ? f : null, pensAgainst: f != null && a != null ? a : null };
}

/** The match card's result line: "FULL TIME · WIN", "AFTER EXTRA TIME · WIN",
 *  "WON 4–3 ON PENALTIES" (a draw settled by a shootout takes its winner's
 *  colour; the record still counts it as a draw). */
export function resultLine(m: MatchDecided & { goals_for: number; goals_against: number }): { text: string; tone: 'W' | 'D' | 'L' } {
  const base: 'W' | 'D' | 'L' = m.goals_for > m.goals_against ? 'W' : m.goals_for < m.goals_against ? 'L' : 'D';
  const aet = m.extra_time === true || m.extra_time === 1;
  const pens = base === 'D' ? shootoutOf(m) : null;
  if (pens && pens.for !== pens.against) {
    const won = pens.for > pens.against;
    return { text: `${aet ? 'AFTER EXTRA TIME · ' : ''}${won ? 'WON' : 'LOST'} ${pens.for}–${pens.against} ON PENALTIES`, tone: won ? 'W' : 'L' };
  }
  const word = base === 'W' ? 'WIN' : base === 'L' ? 'LOSS' : 'DRAW';
  return { text: `${aet ? 'AFTER EXTRA TIME' : 'FULL TIME'} · ${word}`, tone: base };
}
