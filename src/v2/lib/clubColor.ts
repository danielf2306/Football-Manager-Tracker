/* ──────────────────────────────────────────────────────────────────────────
   clubColor — per-opponent accent colour.

   Real clubs get their real brand colour (Charlton → red, Chelsea → blue …)
   from a curated registry. Anything not in the registry falls back to a stable
   hue hashed from the name, so every opponent still gets a consistent colour.

   Used by the matches list to paint a thin club-tinted rail on each row.
   ────────────────────────────────────────────────────────────────────── */

/* ── Curated club → primary brand colour ──────────────────────────────────
   Keys are normalised (see `normalize`) distinctive names. Full FM display
   names ("Charlton Athletic", "Brighton & Hove Albion") resolve to these via
   word-subsequence matching, so a short key covers the long official name. */
const CLUB_COLORS: Record<string, string> = {
  // England — Premier League / EFL (well-known)
  arsenal: '#EF0107',
  'aston villa': '#670E36',
  barnsley: '#D80000',
  'birmingham city': '#1F4FA0',
  blackburn: '#009BDD',
  blackpool: '#F58220',
  bolton: '#1A2A6C',
  bournemouth: '#DA291C',
  brentford: '#E30613',
  brighton: '#0057B8',
  'bristol city': '#C8102E',
  burnley: '#6C1D45',
  cardiff: '#0070B5',
  charlton: '#D4021D',
  chelsea: '#034694',
  coventry: '#1D7FC3',
  'crystal palace': '#1B458F',
  everton: '#003399',
  fulham: '#1D1D1B',
  'huddersfield': '#0E63AD',
  'hull city': '#F5A12D',
  'ipswich': '#3A64A3',
  'leeds': '#1D428A',
  'leicester': '#003090',
  liverpool: '#C8102E',
  'luton': '#FB5004',
  'manchester city': '#6CABDD',
  'manchester united': '#DA291C',
  middlesbrough: '#E21C38',
  millwall: '#002D62',
  'newcastle': '#454D55',
  'norwich': '#00A651',
  'nottingham forest': '#DD0000',
  'oxford united': '#002F6C',
  'plymouth': '#007B5F',
  portsmouth: '#001489',
  'preston': '#00214E',
  'queens park rangers': '#1D5BA4',
  qpr: '#1D5BA4',
  reading: '#004494',
  'rotherham': '#DD0000',
  'sheffield united': '#EE2737',
  'sheffield wednesday': '#0066B3',
  southampton: '#D71920',
  'stoke': '#E03A3E',
  sunderland: '#EB172B',
  swansea: '#5B6770',
  tottenham: '#132257',
  spurs: '#132257',
  watford: '#E6B800',
  'west bromwich': '#122F67',
  'west ham': '#7A263A',
  'wigan': '#1D59A8',
  wolves: '#FDB913',
  wolverhampton: '#FDB913',
  wrexham: '#D40000',

  // Spain
  'real madrid': '#C8A24B',
  barcelona: '#A50044',
  'atletico madrid': '#CB3524',
  sevilla: '#D81E05',
  valencia: '#FF6600',
  villarreal: '#F2C500',
  'real sociedad': '#0067B1',
  'athletic bilbao': '#EE2523',
  'real betis': '#00954C',

  // Italy
  juventus: '#1D1D1B',
  inter: '#0B1560',
  'ac milan': '#FB090B',
  milan: '#FB090B',
  napoli: '#12A0D7',
  roma: '#8E1F2F',
  lazio: '#6CB4E4',
  fiorentina: '#592C82',

  // Germany
  'bayern': '#DC052D',
  'borussia dortmund': '#F2C200',
  dortmund: '#F2C200',
  'rb leipzig': '#DD0741',
  'bayer leverkusen': '#E32219',
  leverkusen: '#E32219',
  schalke: '#004D9D',

  // France
  psg: '#004170',
  'paris saint germain': '#004170',
  marseille: '#2FAEE0',
  lyon: '#134CB5',
  monaco: '#E51B22',

  // Netherlands / Portugal / Scotland
  ajax: '#D2122E',
  psv: '#ED1C24',
  feyenoord: '#D81E05',
  porto: '#00428C',
  benfica: '#E00000',
  sporting: '#008057',
  celtic: '#018749',
  rangers: '#1B458F',
};

/* ── Aliases for abbreviations FM may show that don't word-match a key ───── */
const ALIASES: Record<string, string> = {
  'man utd': 'manchester united',
  'man united': 'manchester united',
  'man city': 'manchester city',
  'atletico': 'atletico madrid',
  'inter milan': 'inter',
  'bayern munich': 'bayern',
  'sporting cp': 'sporting',
  'sporting lisbon': 'sporting',
};

const KEYS = Object.keys(CLUB_COLORS);

/** Lowercase, strip accents/punctuation, drop generic club-type tokens. */
function normalize(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[._/'’\-]/g, ' ')
    .replace(/\b(fc|afc|cf|sc|ac|ssc|cd|rcd|ud|sd|de)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** True when every word of `needle` appears, in order, within `haystack`. */
function isWordSubsequence(needle: string, haystack: string): boolean {
  const n = needle.split(' ');
  const h = haystack.split(' ');
  let i = 0;
  for (const w of h) {
    if (w === n[i]) i++;
    if (i === n.length) return true;
  }
  return false;
}

/** Resolve a brand hex for a club name, or null if not in the registry. */
function lookupClubHex(name: string): string | null {
  const norm = normalize(name);
  if (!norm) return null;
  if (CLUB_COLORS[norm]) return CLUB_COLORS[norm];
  const aliased = ALIASES[norm];
  if (aliased && CLUB_COLORS[aliased]) return CLUB_COLORS[aliased];
  // Unique word-subsequence match: "charlton athletic" → key "charlton".
  // Only accept when exactly one key matches, so "real" never picks between
  // real madrid / sociedad / betis.
  let hit: string | null = null;
  for (const key of KEYS) {
    if (isWordSubsequence(key, norm)) {
      if (hit) return null; // ambiguous → fall through to hash
      hit = key;
    }
  }
  return hit ? CLUB_COLORS[hit] : null;
}

/* ── Hash fallback for clubs not in the registry ──────────────────────────
   FNV-1a → unsigned 32-bit → hue. Stable across renders. */
function hash32(input: string): number {
  let h = 0x811c9dc5;
  const s = input.trim().toLowerCase();
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export type ClubAccent = {
  /** Saturated solid — the left rail. */
  solid: string;
  /** Translucent wash for soft backgrounds. */
  wash: string;
};

/**
 * Resolve a stable accent for a club name. Known clubs get their real brand
 * colour; unknown clubs get a hashed hue. Either way the same name always maps
 * to the same colour.
 */
export function clubAccent(name: string | null | undefined): ClubAccent {
  const known = name ? lookupClubHex(name) : null;
  if (known) {
    return { solid: known, wash: `${known}24` /* ≈14% alpha */ };
  }
  const hue = hash32(name || 'Unknown') % 360;
  return {
    solid: `hsl(${hue} 56% 52%)`,
    wash: `hsl(${hue} 56% 52% / 0.14)`,
  };
}
