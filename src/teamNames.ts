/* ──────────────────────────────────────────────────────────────────────────
   teamNames — team-name normalization + duplicate detection.

   Team names arrive from OCR (matches.opponent, league_table_entries),
   from tenures the user set, and from overrides. OCR spelling drifts:
   "Hapoel Be'er Sheva", "Hapoel Be'er-Sheva", "Kiryat-Shmona",
   "Ironi Kiryat Shmona", "Nott'm Forest", "Nottingham Forest" — each
   ends up as its own row, breaking the crest lookup and splitting stats.

   Same shape as stadiumNames.ts: a pure normalizer + a duplicate group
   finder. All merges go through server.ts's mergeTeamNames() and every
   retired name is remembered in `team_aliases` so the next OCR upload
   lands on the survivor instead of recreating the row.
   ────────────────────────────────────────────────────────────────────── */

/** Case-, diacritic- and punctuation-insensitive comparison key. Two
 *  names collapse into the same key when they represent the same team
 *  regardless of spelling drift. */
export function teamCompareKey(name: string): string {
  if (!name) return '';
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')            // drop combining marks
    .toLowerCase()
    // punctuation and separators — hyphens, apostrophes (straight and
    // typographic), periods, commas — none of these are meaningful for
    // team identity, only for spelling.
    .replace(/[‘’'`.,\-]/g, ' ')
    .replace(/\s+/g, ' ')                        // collapse whitespace
    .trim();
}

export type DuplicateGroup = {
  key: string;
  names: string[];
};

/** Cluster names by their comparison key. Only groups of 2+ are
 *  returned, sorted by size (largest first) then alphabetically. */
export function findDuplicateTeamGroups(names: Iterable<string>): DuplicateGroup[] {
  const buckets = new Map<string, Set<string>>();
  for (const raw of names) {
    const trimmed = (raw ?? '').trim();
    if (!trimmed) continue;
    const key = teamCompareKey(trimmed);
    if (!key) continue;
    const bucket = buckets.get(key) ?? new Set<string>();
    bucket.add(trimmed);
    buckets.set(key, bucket);
  }

  const groups: DuplicateGroup[] = [];
  for (const [key, set] of buckets) {
    if (set.size < 2) continue;
    groups.push({
      key,
      names: Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' })),
    });
  }
  groups.sort((a, b) => b.names.length - a.names.length || a.key.localeCompare(b.key));
  return groups;
}
