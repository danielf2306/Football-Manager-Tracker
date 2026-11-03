/* ──────────────────────────────────────────────────────────────────────────
   matchTimeline — the match sheet's "Key moments": our goals and theirs
   (match_opposition_goals) in one list by minute. Ours first on a tie;
   a goal with no minute goes last. Pure — tested in matchTimeline.test.ts.
   ────────────────────────────────────────────────────────────────────── */

export interface OppositionGoal {
  id: number;
  scorer_name: string;
  minute: number | null;
  is_penalty: boolean;
}

export type TimelineItem<G> =
  | { side: 'us'; key: string; minute: number | null; event: G }
  | { side: 'them'; key: string; minute: number | null; event: OppositionGoal };

export function matchTimeline<G extends { id: number; minute: number | null }>(
  ours: G[] | null | undefined,
  theirs: OppositionGoal[] | null | undefined,
): TimelineItem<G>[] {
  const items: TimelineItem<G>[] = [
    ...(ours ?? []).map((e) => ({ side: 'us' as const, key: `us-${e.id}`, minute: e.minute ?? null, event: e })),
    ...(theirs ?? []).map((e) => ({ side: 'them' as const, key: `them-${e.id}`, minute: e.minute ?? null, event: e })),
  ];
  const at = (m: number | null) => (m == null ? Number.POSITIVE_INFINITY : m);
  return items
    .map((x, i) => ({ x, i }))
    .sort((a, b) => at(a.x.minute) - at(b.x.minute)
      || (a.x.side === b.x.side ? 0 : a.x.side === 'us' ? -1 : 1)
      || a.i - b.i)
    .map(({ x }) => x);
}
