/* ──────────────────────────────────────────────────────────────────────────
   clubNames — canonicalise opponent club names so OCR variants of the same club
   ("Man City" / "Manchester City", "F.C. Ashdod" / "FC Ashdod") collapse to a
   single canonical name. This stops the same club from being split across rows
   in rivals / head-to-head / team profiles.

   Pure module (no DB import). The server seeds the canonical name set once at
   startup via setCanonicalClubs(KNOWN_CLUBS_SEED names); tests seed a fixture.

   Matching is deliberately conservative — it only rewrites a name when it maps
   to a KNOWN canonical club (exact normalised match) or an explicit alias whose
   target is canonical. Anything else is returned unchanged: we never guess and
   never risk merging two genuinely different clubs.
   ────────────────────────────────────────────────────────────────────── */

/** Lower-case, strip accents, fold punctuation/`&` to spaces, collapse runs. */
export function normalizeClubKey(s: string | null | undefined): string {
  return (s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '') // strip diacritics (Atlético → Atletico)
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[.'’`]/g, '') // drop dots/apostrophes: F.C.→FC, Nott'm→Nottm, Be'er→Beer
    .replace(/[\-/_]/g, ' ') // hyphens/slashes/underscores → space
    .replace(/\s+/g, ' ')
    .trim();
}

/* Explicit aliases for abbreviations / nicknames that normalisation alone can't
   bridge. Keys are matched after normalizeClubKey(); values are canonical names
   that must exist in the seed (targets that aren't canonical are ignored, so a
   stale alias can never invent a new split). Extend freely as new OCR forms
   show up — the user sees their own data. */
const RAW_ALIASES: Record<string, string> = {
  // ── England ──
  'man city': 'Manchester City',
  'man utd': 'Manchester United',
  'man united': 'Manchester United',
  'manchester utd': 'Manchester United',
  'spurs': 'Tottenham',
  'tottenham hotspur': 'Tottenham',
  'wolves': 'Wolverhampton',
  'wolverhampton wanderers': 'Wolverhampton',
  'newcastle': 'Newcastle United',
  'forest': 'Nottingham Forest',
  'nottm forest': 'Nottingham Forest',
  'west ham united': 'West Ham',
  'brighton and hove albion': 'Brighton',
  'afc bournemouth': 'Bournemouth',
  'leicester': 'Leicester City',
  'qpr': 'Queens Park Rangers',
  'west brom': 'West Bromwich Albion',
  'wba': 'West Bromwich Albion',
  'sheff utd': 'Sheffield United',
  'sheff united': 'Sheffield United',
  'sheff wed': 'Sheffield Wednesday',
  'sheffield weds': 'Sheffield Wednesday',
  // ── Israel (Maccabi → "M.", Hapoel → "H.", Beitar → "B.") ──
  'm haifa': 'Maccabi Haifa',
  'm tel aviv': 'Maccabi Tel Aviv',
  'm netanya': 'Maccabi Netanya',
  'm petah tikva': 'Maccabi Petah Tikva',
  'm petah tikvah': 'Maccabi Petah Tikva',
  'h beer sheva': 'Hapoel Beer Sheva',
  'h tel aviv': 'Hapoel Tel Aviv',
  'h haifa': 'Hapoel Haifa',
  'h jerusalem': 'Hapoel Jerusalem',
  'h hadera': 'Hapoel Hadera',
  'h petah tikva': 'Hapoel Petah Tikva',
  'b jerusalem': 'Beitar Jerusalem',
  'beitar jlm': 'Beitar Jerusalem',
  'b sakhnin': 'Bnei Sakhnin',
  'b yehuda': 'Bnei Yehuda',
  'bnei yehuda tel aviv': 'Bnei Yehuda',
  'kiryat shmona': 'Ironi Kiryat Shmona',
  'ironi k shmona': 'Ironi Kiryat Shmona',
  'ashdod': 'FC Ashdod',
  // ── Spain ──
  'atletico': 'Atletico Madrid',
  'atletico de madrid': 'Atletico Madrid',
  'atleti': 'Atletico Madrid',
  'athletic': 'Athletic Bilbao',
  'athletic club': 'Athletic Bilbao',
  'barca': 'Barcelona',
  'fc barcelona': 'Barcelona',
  'betis': 'Real Betis',
  'sociedad': 'Real Sociedad',
  'alaves': 'Deportivo Alaves',
  // ── Famous Europe (targets validated against the seed at runtime) ──
  'bayern': 'Bayern Munich',
  'bayern munchen': 'Bayern Munich',
  'fc bayern': 'Bayern Munich',
  'dortmund': 'Borussia Dortmund',
  'bvb': 'Borussia Dortmund',
  'leverkusen': 'Bayer Leverkusen',
  'inter': 'Inter Milan',
  'internazionale': 'Inter Milan',
  'milan': 'AC Milan',
  'juve': 'Juventus',
  'psg': 'Paris Saint-Germain',
  'paris sg': 'Paris Saint-Germain',
};

// Pre-normalise alias keys so callers don't have to.
const ALIASES = new Map<string, string>();
for (const [k, v] of Object.entries(RAW_ALIASES)) ALIASES.set(normalizeClubKey(k), v);

let CANON_BY_KEY = new Map<string, string>(); // normalised canonical key → canonical name
let CANON_SET = new Set<string>(); // the canonical names themselves

/** Seed the canonical club set (server: KNOWN_CLUBS_SEED names; tests: fixture). */
export function setCanonicalClubs(names: string[]): void {
  CANON_BY_KEY = new Map();
  CANON_SET = new Set();
  for (const n of names) {
    if (!n) continue;
    CANON_SET.add(n);
    const key = normalizeClubKey(n);
    if (!CANON_BY_KEY.has(key)) CANON_BY_KEY.set(key, n);
  }
}

/** Map a raw/OCR opponent name to its canonical form, or return it unchanged. */
export function canonicalClubName(raw: string | null | undefined): string {
  const original = (raw ?? '').trim();
  if (!original) return original;
  const key = normalizeClubKey(original);
  const loaded = CANON_SET.size > 0;
  const aliasTarget = ALIASES.get(key);
  // 1) explicit alias — only when its target is a real canonical club (or when
  //    no canonical set is loaded yet, e.g. a pure unit test).
  if (aliasTarget && (!loaded || CANON_SET.has(aliasTarget))) return aliasTarget;
  // 2) normalised exact match against a known canonical club.
  if (loaded) {
    const hit = CANON_BY_KEY.get(key);
    if (hit) return hit;
  }
  // 3) unknown — never guess.
  return original;
}
