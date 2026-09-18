/* ──────────────────────────────────────────────────────────────────────────
   countryFlags — free-text country name → ISO 3166-1 alpha-2 code, and
   from there → the two-character regional-indicator emoji browsers render
   as a flag (🇮🇱, 🇦🇹, 🇧🇷, …).

   Kept intentionally small: only nations a Football Manager save can
   plausibly contain. If a name is unknown we return a placeholder globe
   emoji so the UI always has *something* recognisably flag-shaped to
   render — with the country's spelled-out name next to it.
   ────────────────────────────────────────────────────────────────────── */

import { COUNTRIES } from '@/src/leagues';

/** Case-insensitive ISO alpha-2 lookup. Includes common shortened /
 *  colloquial forms ("USA", "UK", "Ivory Coast") alongside canonical
 *  names. Add new rows as saves surface them. */
const COUNTRY_TO_ISO: Record<string, string> = {
  // Israel + neighbours
  'israel': 'IL',
  'palestine': 'PS',
  'jordan': 'JO',
  'lebanon': 'LB',
  'syria': 'SY',
  'egypt': 'EG',
  // Europe
  'austria': 'AT',
  'germany': 'DE',
  'england': 'GB-ENG',
  'scotland': 'GB-SCT',
  'wales': 'GB-WLS',
  'northern ireland': 'GB-NIR',
  'united kingdom': 'GB',
  'uk': 'GB',
  'republic of ireland': 'IE',
  'ireland': 'IE',
  'france': 'FR',
  'italy': 'IT',
  'spain': 'ES',
  'portugal': 'PT',
  'netherlands': 'NL',
  'holland': 'NL',
  'belgium': 'BE',
  'switzerland': 'CH',
  'sweden': 'SE',
  'norway': 'NO',
  'denmark': 'DK',
  'finland': 'FI',
  'iceland': 'IS',
  'poland': 'PL',
  'czech republic': 'CZ',
  'czechia': 'CZ',
  'slovakia': 'SK',
  'hungary': 'HU',
  'romania': 'RO',
  'bulgaria': 'BG',
  'greece': 'GR',
  'croatia': 'HR',
  'serbia': 'RS',
  'slovenia': 'SI',
  'bosnia and herzegovina': 'BA',
  'bosnia': 'BA',
  'montenegro': 'ME',
  'north macedonia': 'MK',
  'albania': 'AL',
  'kosovo': 'XK',
  'ukraine': 'UA',
  'russia': 'RU',
  'belarus': 'BY',
  'lithuania': 'LT',
  'latvia': 'LV',
  'estonia': 'EE',
  'turkey': 'TR',
  'cyprus': 'CY',
  'malta': 'MT',
  'luxembourg': 'LU',
  'moldova': 'MD',
  'georgia': 'GE',
  'armenia': 'AM',
  'azerbaijan': 'AZ',
  // South America
  'brazil': 'BR',
  'argentina': 'AR',
  'uruguay': 'UY',
  'paraguay': 'PY',
  'chile': 'CL',
  'peru': 'PE',
  'colombia': 'CO',
  'venezuela': 'VE',
  'ecuador': 'EC',
  'bolivia': 'BO',
  // North / Central America
  'united states': 'US',
  'usa': 'US',
  'u.s.a.': 'US',
  'us': 'US',
  'canada': 'CA',
  'mexico': 'MX',
  'costa rica': 'CR',
  'panama': 'PA',
  'honduras': 'HN',
  'guatemala': 'GT',
  'jamaica': 'JM',
  'haiti': 'HT',
  // Africa
  'algeria': 'DZ',
  'morocco': 'MA',
  'tunisia': 'TN',
  'nigeria': 'NG',
  'senegal': 'SN',
  'ghana': 'GH',
  'ivory coast': 'CI',
  "cote d'ivoire": 'CI',
  'cameroon': 'CM',
  'mali': 'ML',
  'south africa': 'ZA',
  'kenya': 'KE',
  'ethiopia': 'ET',
  'democratic republic of the congo': 'CD',
  'dr congo': 'CD',
  'congo': 'CG',
  'angola': 'AO',
  'zambia': 'ZM',
  'zimbabwe': 'ZW',
  'guinea': 'GN',
  'burkina faso': 'BF',
  'togo': 'TG',
  'benin': 'BJ',
  'gabon': 'GA',
  'equatorial guinea': 'GQ',
  'libya': 'LY',
  'sudan': 'SD',
  'south sudan': 'SS',
  'cape verde': 'CV',
  'cabo verde': 'CV',
  'guinea-bissau': 'GW',
  'guinea bissau': 'GW',
  'mauritania': 'MR',
  'niger': 'NE',
  'chad': 'TD',
  'uganda': 'UG',
  'tanzania': 'TZ',
  'rwanda': 'RW',
  'burundi': 'BI',
  'mozambique': 'MZ',
  'madagascar': 'MG',
  'malawi': 'MW',
  'namibia': 'NA',
  'botswana': 'BW',
  'comoros': 'KM',
  'djibouti': 'DJ',
  'eritrea': 'ER',
  'somalia': 'SO',
  'sierra leone': 'SL',
  'liberia': 'LR',
  'gambia': 'GM',
  'the gambia': 'GM',
  'central african republic': 'CF',
  'sao tome and principe': 'ST',
  'lesotho': 'LS',
  'eswatini': 'SZ',
  'swaziland': 'SZ',
  'mauritius': 'MU',
  'seychelles': 'SC',
  // Asia
  'japan': 'JP',
  'south korea': 'KR',
  'korea republic': 'KR',
  'north korea': 'KP',
  'china': 'CN',
  'iran': 'IR',
  'iraq': 'IQ',
  'saudi arabia': 'SA',
  'united arab emirates': 'AE',
  'uae': 'AE',
  'qatar': 'QA',
  'bahrain': 'BH',
  'kuwait': 'KW',
  'oman': 'OM',
  'yemen': 'YE',
  'afghanistan': 'AF',
  'pakistan': 'PK',
  'india': 'IN',
  'bangladesh': 'BD',
  'thailand': 'TH',
  'vietnam': 'VN',
  'malaysia': 'MY',
  'singapore': 'SG',
  'indonesia': 'ID',
  'philippines': 'PH',
  'uzbekistan': 'UZ',
  'kazakhstan': 'KZ',
  'kyrgyzstan': 'KG',
  'tajikistan': 'TJ',
  'turkmenistan': 'TM',
  // Oceania
  'australia': 'AU',
  'new zealand': 'NZ',
};

/** Normalise a free-text country name into the lookup key: NFD-strip
 *  diacritics, lower-case, collapse whitespace, drop everything except
 *  letters + spaces + apostrophes so "Côte d'Ivoire" and "cote d ivoire"
 *  both hit the same row. */
function normalize(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z' ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** ISO code (or null) for a free-text country name. */
export function countryToIso(name: string | null | undefined): string | null {
  if (!name) return null;
  const key = normalize(name);
  return COUNTRY_TO_ISO[key] ?? null;
}

/** Two regional-indicator characters (or a home-nations sub-flag) for an
 *  ISO code. Falls through to the globe glyph on unknown input so the UI
 *  can still render a shape. */
export function isoToFlagEmoji(iso: string | null | undefined): string {
  if (!iso) return '🌐';
  const up = iso.toUpperCase();
  // GB sub-nations use a tag-sequence flag. Support in older Android is
  // patchy; falls back to the plain 🏴 or 🇬🇧 there, but modern browsers
  // and iOS render the intended sub-nation flag.
  if (up === 'GB-ENG') return '🏴\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}';
  if (up === 'GB-SCT') return '🏴\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F}';
  if (up === 'GB-WLS') return '🏴\u{E0067}\u{E0062}\u{E0077}\u{E006C}\u{E0073}\u{E007F}';
  if (up === 'GB-NIR') return '🇬🇧';
  if (up === 'XK') return '🇽🇰'; // Kosovo — Unicode 11+; fine everywhere modern.
  if (up.length !== 2) return '🌐';
  const a = up.charCodeAt(0);
  const b = up.charCodeAt(1);
  if (a < 65 || a > 90 || b < 65 || b > 90) return '🌐';
  const OFFSET = 0x1f1e6 - 65;
  return String.fromCodePoint(a + OFFSET) + String.fromCodePoint(b + OFFSET);
}

/** Convenience: free-text country name → flag emoji. */
export function countryToFlag(name: string | null | undefined): string {
  return isoToFlagEmoji(countryToIso(name));
}

/** Reverse index built once at module load: normalised team name →
 *  country name (as keyed in `COUNTRIES` in `src/leagues.ts`). Lets the
 *  UI surface an opponent's country flag next to a team name from a
 *  match row, without every caller having to walk the whole registry. */
const TEAM_TO_COUNTRY: Map<string, string> = (() => {
  const m = new Map<string, string>();
  const norm = (s: string) => normalize(s);
  for (const [country, entry] of Object.entries(COUNTRIES)) {
    for (const team of entry.teams) {
      const key = norm(team);
      if (!m.has(key)) m.set(key, country);
    }
  }
  return m;
})();

/** Free-text team name → country name (as keyed in `COUNTRIES`), or null
 *  if the team isn't in the registry. Combine with `countryToFlag` for a
 *  flag emoji. */
export function teamToCountry(name: string | null | undefined): string | null {
  if (!name) return null;
  return TEAM_TO_COUNTRY.get(normalize(name)) ?? null;
}

/** Convenience: free-text team name → flag emoji (or `null` when the
 *  team isn't in the registry, so callers can skip rendering entirely
 *  rather than showing a globe placeholder). */
export function teamToFlag(name: string | null | undefined): string | null {
  const c = teamToCountry(name);
  return c ? countryToFlag(c) : null;
}

/** Every canonical country name we recognise, alphabetically. Useful for
 *  a datalist / typeahead autocomplete in the edit form. */
export function knownCountries(): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  // Canonicalise a few common colloquial forms so the picker doesn't
  // list "usa" AND "united states".
  const skip = new Set([
    'uk', 'us', 'usa', 'u.s.a.', 'holland', 'ireland', 'uae', 'dr congo',
    'czechia', 'bosnia', 'korea republic', 'cote d\'ivoire',
    'cabo verde', 'guinea bissau', 'the gambia', 'swaziland',
  ]);
  for (const k of Object.keys(COUNTRY_TO_ISO)) {
    if (skip.has(k)) continue;
    if (seen.has(k)) continue;
    seen.add(k);
    // Title-case the display value ("united states" → "United States").
    out.push(k.replace(/\b\w/g, (c) => c.toUpperCase()));
  }
  return out.sort();
}
