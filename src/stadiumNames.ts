/* ──────────────────────────────────────────────────────────────────────────
   stadiumNames — find grounds that are probably the same place recorded
   under two names, so a human can decide which to merge.

   `matches.stadium` is free text written by the OCR, so the same ground
   drifts into several spellings over time. Two different failure modes need
   two different signals, and only one of them is about the string:

     1. The name drifted.  "Sammy Ofer" / "Sammy Ofer Stadium" / "Samy Ofer".
        Catchable by normalising and comparing.

     2. The name is genuinely different.  "Sammy Ofer Stadium" and "Haifa
        International Stadium" are the same ground and share NOT ONE token —
        no amount of string comparison will ever pair them. What gives them
        away is behaviour: one club played HOME matches at both. That is the
        co-location signal, and it is the only thing that catches this case.

   Everything here returns CANDIDATES, never decisions. A club really can
   have two home grounds (a relocation, or European nights at a bigger
   stadium), so the overlap of the two date ranges is reported as evidence:
   overlapping home spells suggest one ground recorded two ways, sequential
   ones suggest a real move.
   ────────────────────────────────────────────────────────────────────── */

/** Venue-type words that carry no identity — "Sammy Ofer" and "Sammy Ofer
 *  Stadium" are the same ground. Deliberately NOT including adjectives like
 *  "new", "old", "city" or "international": dropping those would merge
 *  genuinely different grounds (Manchester City Stadium / Manchester
 *  Stadium), and the co-location signal covers the cases they'd catch. */
const VENUE_WORDS = new Set([
  'stadium', 'stadiums', 'stadion', 'stadio', 'stade', 'estadio', 'estadi',
  'arena', 'park', 'ground', 'grounds', 'field', 'sportpark', 'stadium,',
]);

/** Lowercase, strip diacritics and punctuation, collapse whitespace. */
export function normalizeStadium(name: string): string {
  return (name ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Identity tokens: normalised, with venue-type words dropped. Falls back to
 *  the full token list when a name is nothing BUT venue words ("The Stadium"),
 *  so such a row still compares against itself rather than becoming empty. */
export function identityTokens(name: string): string[] {
  const all = normalizeStadium(name).split(' ').filter(Boolean);
  const core = all.filter((t) => !VENUE_WORDS.has(t));
  return core.length > 0 ? core : all;
}

/** Order-insensitive identity key. "Ofer Sammy" and "Sammy Ofer Stadium"
 *  both key to "ofer sammy". */
export function identityKey(name: string): string {
  return identityTokens(name).slice().sort().join(' ');
}

/** Levenshtein distance, iterative with a single row buffer. */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(
        prev[j] + 1,
        row[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    prev = row;
  }
  return prev[b.length];
}

/** 0…1 similarity of two strings by edit distance over the longer length. */
export function similarity(a: string, b: string): number {
  if (!a && !b) return 1;
  const longest = Math.max(a.length, b.length);
  if (longest === 0) return 1;
  return 1 - editDistance(a, b) / longest;
}

/* ── inputs ──────────────────────────────────────────────────────────── */

/** One club's spell of HOME matches at a ground. */
export type HomeSpell = {
  club: string;
  saveId: number | null;
  matches: number;
  first: string | null;
  last: string | null;
};

export type StadiumEntry = {
  name: string;
  matches: number;
  homeMatches: number;
  homeSpells: HomeSpell[];
  /** Every club that played here, home or away. */
  clubs: string[];
  saveIds: number[];
  firstVisit: string | null;
  lastVisit: string | null;
  /** From the `stadiums` table, when the ground has a row. */
  city: string | null;
  country: string | null;
  teamName: string | null;
  /** True when the `stadiums` table has a row under this exact name. The
   *  shipped seed holds real grounds, so this is the best available signal
   *  that a spelling is the real one rather than an OCR slip. */
  knownGround?: boolean;
};

export type DuplicateReason =
  | 'identical-name'
  | 'same-identity'
  | 'contained-name'
  | 'near-spelling'
  | 'same-home-club'
  | 'same-club-and-city';

export type Candidate = {
  a: StadiumEntry;
  b: StadiumEntry;
  reasons: DuplicateReason[];
  confidence: 'high' | 'medium' | 'low';
  /** Similarity of the two normalised names, 0…1. */
  nameSimilarity: number;
  /** Clubs that played home matches at BOTH grounds. */
  sharedHomeClubs: string[];
  /** True when a shared club's home spells at the two grounds overlap in
   *  time — a ground recorded twice, rather than a relocation. Null when
   *  there is no shared club or no usable dates. */
  homeSpellsOverlap: boolean | null;
};

/** A pair the user has already ruled on, keyed by ordered normalised names.
 *
 *  The separator must be a character normalizeStadium can never emit — it
 *  keeps only letters, digits and spaces — so "|" both avoids a collision
 *  between "a b" + "c" and "a" + "b c", and stays storable: this key lives
 *  in a TEXT column, and PostgreSQL rejects a NUL byte in text outright. */
export function pairKey(a: string, b: string): string {
  const [x, y] = [normalizeStadium(a), normalizeStadium(b)].sort();
  return `${x}|${y}`;
}

/* ── the scan ────────────────────────────────────────────────────────── */

const NEAR_SPELLING_MIN = 0.86;

/**
 * Pair up grounds that look like the same place.
 *
 * `dismissed` holds pair keys the user has already marked as genuinely
 * different, so a decision sticks and the scan stops re-asking.
 */
export function findStadiumDuplicates(
  entries: StadiumEntry[],
  dismissed: Set<string> = new Set(),
): Candidate[] {
  const out: Candidate[] = [];

  for (let i = 0; i < entries.length; i++) {
    for (let j = i + 1; j < entries.length; j++) {
      const a = entries[i];
      const b = entries[j];
      if (dismissed.has(pairKey(a.name, b.name))) continue;

      const reasons: DuplicateReason[] = [];
      const na = normalizeStadium(a.name);
      const nb = normalizeStadium(b.name);

      // ── name signals ──
      if (na === nb) {
        // Same after normalising — differs only by case, spacing or accent.
        reasons.push('identical-name');
      } else if (identityKey(a.name) === identityKey(b.name)) {
        reasons.push('same-identity');
      } else {
        const ta = identityTokens(a.name);
        const tb = identityTokens(b.name);
        const setA = new Set(ta);
        const setB = new Set(tb);
        const aInB = ta.length > 0 && ta.every((t) => setB.has(t));
        const bInA = tb.length > 0 && tb.every((t) => setA.has(t));
        if (aInB || bInA) reasons.push('contained-name');
        else if (similarity(identityTokens(a.name).join(' '), identityTokens(b.name).join(' ')) >= NEAR_SPELLING_MIN) {
          reasons.push('near-spelling');
        }
      }

      // ── behaviour signal: one club, two "home" grounds ──
      // This is the only signal that catches a ground whose two names share
      // no words at all (Sammy Ofer / Haifa International).
      const sharedHomeClubs = sharedClubs(a.homeSpells, b.homeSpells);
      if (sharedHomeClubs.length > 0) reasons.push('same-home-club');

      // ── metadata signal ──
      if (
        a.teamName && b.teamName && a.teamName === b.teamName &&
        a.city && b.city && a.city === b.city
      ) {
        reasons.push('same-club-and-city');
      }

      if (reasons.length === 0) continue;

      out.push({
        a,
        b,
        reasons,
        confidence: scoreConfidence(reasons),
        nameSimilarity: Number(similarity(na, nb).toFixed(3)),
        sharedHomeClubs,
        homeSpellsOverlap: overlapOfSharedClubs(a.homeSpells, b.homeSpells, sharedHomeClubs),
      });
    }
  }

  // Most-certain first, then the pair with the most evidence behind it.
  const rank = { high: 0, medium: 1, low: 2 };
  return out.sort(
    (x, y) =>
      rank[x.confidence] - rank[y.confidence] ||
      y.reasons.length - x.reasons.length ||
      y.nameSimilarity - x.nameSimilarity ||
      x.a.name.localeCompare(y.a.name),
  );
}

function scoreConfidence(reasons: DuplicateReason[]): 'high' | 'medium' | 'low' {
  // A name that only differs by case/spacing/accents is never ambiguous.
  if (reasons.includes('identical-name') || reasons.includes('same-identity')) return 'high';
  // A name signal corroborated by behaviour or metadata.
  const nameSignal = reasons.includes('contained-name') || reasons.includes('near-spelling');
  const otherSignal = reasons.includes('same-home-club') || reasons.includes('same-club-and-city');
  if (nameSignal && otherSignal) return 'high';
  if (nameSignal || otherSignal) return 'medium';
  return 'low';
}

function sharedClubs(a: HomeSpell[], b: HomeSpell[]): string[] {
  const inB = new Set(b.map((s) => s.club).filter(Boolean));
  const shared = new Set<string>();
  for (const s of a) if (s.club && inB.has(s.club)) shared.add(s.club);
  return Array.from(shared).sort();
}

/**
 * Did any shared club use both grounds as home in the same period?
 *
 * Overlapping spells point at one ground recorded under two names.
 * Sequential spells are what a real relocation looks like, so the answer is
 * evidence for the human, not a verdict.
 */
function overlapOfSharedClubs(
  a: HomeSpell[],
  b: HomeSpell[],
  shared: string[],
): boolean | null {
  if (shared.length === 0) return null;
  let sawComparable = false;
  for (const club of shared) {
    const ra = spanOf(a.filter((s) => s.club === club));
    const rb = spanOf(b.filter((s) => s.club === club));
    if (!ra || !rb) continue;
    sawComparable = true;
    if (ra.first <= rb.last && rb.first <= ra.last) return true;
  }
  return sawComparable ? false : null;
}

function spanOf(spells: HomeSpell[]): { first: string; last: string } | null {
  const firsts = spells.map((s) => s.first).filter((v): v is string => !!v);
  const lasts = spells.map((s) => s.last).filter((v): v is string => !!v);
  if (firsts.length === 0 || lasts.length === 0) return null;
  return {
    first: firsts.reduce((m, v) => (v < m ? v : m)),
    last: lasts.reduce((m, v) => (v > m ? v : m)),
  };
}

/** Human-readable justification, used in the review UI and the TSV export. */
export const REASON_LABELS: Record<DuplicateReason, string> = {
  'identical-name': 'Same name apart from case, spacing or accents',
  'same-identity': 'Same name once “Stadium”/“Arena” is ignored',
  'contained-name': 'One name contains the other',
  'near-spelling': 'Names differ by a few characters',
  'same-home-club': 'One club played home matches at both',
  'same-club-and-city': 'Both rows list the same club and city',
};

/* ── clustering ──────────────────────────────────────────────────────── */

/** Reasons that are about the STRING. These are safely transitive: if A and B
 *  are spellings of one name and B and C are too, so are A and C. */
const NAME_REASONS = new Set<DuplicateReason>([
  'identical-name', 'same-identity', 'contained-name', 'near-spelling',
]);

export type GroupMember = StadiumEntry & {
  /** True when this name reaches the suggested survivor through name
   *  similarity alone. False means the only thing tying it to the group is
   *  behaviour — one club played home at both — which is a hypothesis about
   *  two specific grounds, not a fact about a family of spellings. The UI
   *  ticks these members OFF by default so a careless merge can't swallow a
   *  genuinely different ground. */
  nameLinked: boolean;
};

export type DuplicateGroup = {
  /** Every name in the cluster, most-recorded first. */
  members: GroupMember[];
  /** The name we'd keep if the user just says yes. */
  suggested: string;
  /** The WEAKEST link in the cluster. A group is only as trustworthy as the
   *  flimsiest pair holding it together, so this deliberately reports the
   *  low one rather than the flattering high one. */
  confidence: 'high' | 'medium' | 'low';
  /** The pairs that pulled these names together, as the evidence trail. */
  pairs: Candidate[];
};

/**
 * Group candidate pairs into clusters of names that all look like one ground.
 *
 * Four spellings of the same stadium produce six pairwise rows, which is a
 * worse thing to hand a human than one group of four. Clustering is
 * transitive (A~B and B~C puts all three together), which CAN over-reach —
 * so the group carries its weakest pair's confidence and the full pair list,
 * and the UI lets the user drop individual members before merging.
 */
export function clusterDuplicates(candidates: Candidate[]): DuplicateGroup[] {
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    let root = x;
    while (parent.get(root) !== root) root = parent.get(root) ?? root;
    // Path compression, so repeated lookups stay flat.
    let cur = x;
    while (parent.get(cur) !== root) {
      const next = parent.get(cur) ?? root;
      parent.set(cur, root);
      cur = next;
    }
    return root;
  };
  const add = (x: string) => { if (!parent.has(x)) parent.set(x, x); };
  const union = (x: string, y: string) => {
    add(x); add(y);
    const rx = find(x);
    const ry = find(y);
    if (rx !== ry) parent.set(rx, ry);
  };

  for (const c of candidates) union(c.a.name, c.b.name);

  const byRoot = new Map<string, { entries: Map<string, StadiumEntry>; pairs: Candidate[] }>();
  for (const c of candidates) {
    const root = find(c.a.name);
    const g = byRoot.get(root) ?? { entries: new Map(), pairs: [] };
    g.entries.set(c.a.name, c.a);
    g.entries.set(c.b.name, c.b);
    g.pairs.push(c);
    byRoot.set(root, g);
  }

  // A second pass over NAME edges only. Behaviour ("one club played home at
  // both") is deliberately excluded: a club with home matches at four
  // differently-named grounds would otherwise chain all four into one family
  // and invite a merge that destroys real, distinct grounds.
  const nameParent = new Map<string, string>();
  const nameFind = (x: string): string => {
    let root = x;
    while (nameParent.get(root) !== root) root = nameParent.get(root) ?? root;
    return root;
  };
  for (const c of candidates) {
    for (const n of [c.a.name, c.b.name]) if (!nameParent.has(n)) nameParent.set(n, n);
    if (!c.reasons.some((r) => NAME_REASONS.has(r))) continue;
    const ra = nameFind(c.a.name);
    const rb = nameFind(c.b.name);
    if (ra !== rb) nameParent.set(ra, rb);
  }
  const nameComponent = new Map<string, string>();
  for (const n of nameParent.keys()) nameComponent.set(n, nameFind(n));

  const rank = { high: 0, medium: 1, low: 2 } as const;
  const groups: DuplicateGroup[] = [];
  for (const g of byRoot.values()) {
    // Suggestion order matters: a typo recorded twice must not out-rank the
    // real spelling recorded once, so a name the `stadiums` table knows wins
    // before match count is even considered. Rows moved is not a cost worth
    // optimising — the name the user is left with is.
    const ranked = Array.from(g.entries.values()).sort(
      (a, b) =>
        Number(b.knownGround ?? false) - Number(a.knownGround ?? false) ||
        b.matches - a.matches ||
        a.name.localeCompare(b.name),
    );
    const weakest = g.pairs.reduce<'high' | 'medium' | 'low'>(
      (worst, p) => (rank[p.confidence] > rank[worst] ? p.confidence : worst),
      'high',
    );
    const suggested = ranked[0]?.name ?? '';
    const nameRoot = nameComponent.get(suggested);
    const members: GroupMember[] = ranked.map((m) => ({
      ...m,
      nameLinked: m.name === suggested || (nameRoot !== undefined && nameComponent.get(m.name) === nameRoot),
    }));
    groups.push({
      members,
      suggested,
      confidence: weakest,
      pairs: g.pairs,
    });
  }

  return groups.sort(
    (a, b) =>
      rank[a.confidence] - rank[b.confidence] ||
      b.members.length - a.members.length ||
      a.suggested.localeCompare(b.suggested),
  );
}
