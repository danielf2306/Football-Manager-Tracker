/* ──────────────────────────────────────────────────────────────────────────
   oppositionScorers — who scores against us, per opposing club, from
   match_opposition_goals. Feeds the "Next matches" card (their top scorers
   against you) and the repeat-scorer push. Pure; the server does the reads.

   Names are free text (OCR / FM), so one player is grouped by a loose key —
   case and accents ignored — and shown under the spelling seen most.
   ────────────────────────────────────────────────────────────────────── */

export interface OppositionGoalRow {
  /** Canonical opponent key (server's canonOpp). */
  opponentKey: string;
  scorer: string;
}

export interface ScorerTally { name: string; goals: number }

export function scorerKey(name: string): string {
  return name.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase().replace(/\s+/g, ' ');
}

/** Every scorer against us for one club, most goals first (ties by name). */
export function scorersAgainst(rows: OppositionGoalRow[], opponentKey: string): ScorerTally[] {
  const byKey = new Map<string, { goals: number; spellings: Map<string, number> }>();
  for (const r of rows) {
    if (r.opponentKey !== opponentKey) continue;
    const name = r.scorer.trim();
    if (!name) continue;
    const k = scorerKey(name);
    const e = byKey.get(k) ?? { goals: 0, spellings: new Map<string, number>() };
    e.goals++;
    e.spellings.set(name, (e.spellings.get(name) ?? 0) + 1);
    byKey.set(k, e);
  }
  return [...byKey.values()]
    .map((e) => ({ name: [...e.spellings].sort((a, b) => b[1] - a[1])[0][0], goals: e.goals }))
    .sort((a, b) => b.goals - a.goals || a.name.localeCompare(b.name));
}

/** The top `limit` scorers against us for one club. */
export function topScorersAgainst(rows: OppositionGoalRow[], opponentKey: string, limit = 3): ScorerTally[] {
  return scorersAgainst(rows, opponentKey).slice(0, limit);
}

/** A scorer's running total against us — the repeat-scorer push fires from 2. */
export function goalsAgainstUs(rows: OppositionGoalRow[], opponentKey: string, scorer: string): number {
  const k = scorerKey(scorer);
  return rows.filter((r) => r.opponentKey === opponentKey && scorerKey(r.scorer) === k).length;
}
