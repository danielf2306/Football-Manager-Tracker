/* ──────────────────────────────────────────────────────────────────────────
   countryFlags — free-text country name → ISO 3166-1 alpha-2 code, and
   from there → the two-character regional-indicator emoji browsers render
   as a flag (🇮🇱, 🇦🇹, 🇧🇷, …).

   Kept intentionally small: only nations a Football Manager save can
   plausibly contain. If a name is unknown we return a placeholder globe
   emoji so the UI always has *something* recognisably flag-shaped to
   render — with the country's spelled-out name next to it.
   ────────────────────────────────────────────────────────────────────── */

import { COUNTRIES } from '../../leagues';

/** Case-insensitive ISO alpha-2 lookup. Includes common shortened /
 *  colloquial forms ("USA", "UK", "Ivory Coast") alongside canonical
 *  names. Add new rows as saves surface them. */
const COUNTRY_TO_ISO: Record<string, string> = {
  // ── Middle East ──────────────────────────────────────────────────────
  'israel': 'IL',
  'israeli': 'IL',
  'palestine': 'PS',
  'jordan': 'JO',
  'lebanon': 'LB',
  'syria': 'SY',
  'syrian arab republic': 'SY',
  'iraq': 'IQ',
  'iran': 'IR',
  'ir iran': 'IR',
  'saudi arabia': 'SA',
  'united arab emirates': 'AE',
  'uae': 'AE',
  'qatar': 'QA',
  'bahrain': 'BH',
  'kuwait': 'KW',
  'oman': 'OM',
  'yemen': 'YE',

  // ── Europe ───────────────────────────────────────────────────────────
  'albania': 'AL',
  'andorra': 'AD',
  'armenia': 'AM',
  'austria': 'AT',
  'azerbaijan': 'AZ',
  'belarus': 'BY',
  'belgium': 'BE',
  'bosnia and herzegovina': 'BA',
  'bosnia': 'BA',
  'bosnia herzegovina': 'BA',
  'bulgaria': 'BG',
  'croatia': 'HR',
  'cyprus': 'CY',
  'czech republic': 'CZ',
  'czechia': 'CZ',
  'czech rep': 'CZ',
  'denmark': 'DK',
  'england': 'GB-ENG',
  'estonia': 'EE',
  'faroe islands': 'FO',
  'faroes': 'FO',
  'finland': 'FI',
  'france': 'FR',
  'georgia': 'GE',
  'germany': 'DE',
  'gibraltar': 'GI',
  'greece': 'GR',
  'holland': 'NL',
  'hungary': 'HU',
  'iceland': 'IS',
  'ireland': 'IE',
  'republic of ireland': 'IE',
  'italy': 'IT',
  'kosovo': 'XK',
  'latvia': 'LV',
  'liechtenstein': 'LI',
  'lithuania': 'LT',
  'luxembourg': 'LU',
  'malta': 'MT',
  'moldova': 'MD',
  'republic of moldova': 'MD',
  'monaco': 'MC',
  'montenegro': 'ME',
  'netherlands': 'NL',
  'north macedonia': 'MK',
  'macedonia': 'MK',
  'n macedonia': 'MK',
  'northern ireland': 'GB-NIR',
  'norway': 'NO',
  'poland': 'PL',
  'portugal': 'PT',
  'romania': 'RO',
  'russia': 'RU',
  'russian federation': 'RU',
  'san marino': 'SM',
  'scotland': 'GB-SCT',
  'serbia': 'RS',
  'slovakia': 'SK',
  'slovenia': 'SI',
  'spain': 'ES',
  'sweden': 'SE',
  'switzerland': 'CH',
  'turkey': 'TR',
  'turkiye': 'TR',
  'ukraine': 'UA',
  'united kingdom': 'GB',
  'uk': 'GB',
  'great britain': 'GB',
  'vatican city': 'VA',
  'wales': 'GB-WLS',

  // ── Africa ───────────────────────────────────────────────────────────
  'algeria': 'DZ',
  'angola': 'AO',
  'benin': 'BJ',
  'botswana': 'BW',
  'burkina faso': 'BF',
  'burundi': 'BI',
  'cabo verde': 'CV',
  'cape verde': 'CV',
  'cape verde islands': 'CV',
  'cameroon': 'CM',
  'central african republic': 'CF',
  'chad': 'TD',
  'comoros': 'KM',
  'congo': 'CG',
  'republic of congo': 'CG',
  'democratic republic of the congo': 'CD',
  'dr congo': 'CD',
  'congo dr': 'CD',
  'djibouti': 'DJ',
  'egypt': 'EG',
  'equatorial guinea': 'GQ',
  'eritrea': 'ER',
  'eswatini': 'SZ',
  'swaziland': 'SZ',
  'ethiopia': 'ET',
  'gabon': 'GA',
  'gambia': 'GM',
  'the gambia': 'GM',
  'ghana': 'GH',
  'guinea': 'GN',
  'guinea bissau': 'GW',
  'ivory coast': 'CI',
  "cote d'ivoire": 'CI',
  'cote d ivoire': 'CI',
  'kenya': 'KE',
  'lesotho': 'LS',
  'liberia': 'LR',
  'libya': 'LY',
  'madagascar': 'MG',
  'malawi': 'MW',
  'mali': 'ML',
  'mauritania': 'MR',
  'mauritius': 'MU',
  'morocco': 'MA',
  'mozambique': 'MZ',
  'namibia': 'NA',
  'niger': 'NE',
  'nigeria': 'NG',
  'reunion': 'RE',
  'rwanda': 'RW',
  'sao tome and principe': 'ST',
  'senegal': 'SN',
  'seychelles': 'SC',
  'sierra leone': 'SL',
  'somalia': 'SO',
  'south africa': 'ZA',
  'south sudan': 'SS',
  'sudan': 'SD',
  'tanzania': 'TZ',
  'togo': 'TG',
  'tunisia': 'TN',
  'uganda': 'UG',
  'western sahara': 'EH',
  'zambia': 'ZM',
  'zanzibar': 'TZ',
  'zimbabwe': 'ZW',

  // ── North / Central America & Caribbean ──────────────────────────────
  'anguilla': 'AI',
  'antigua and barbuda': 'AG',
  'aruba': 'AW',
  'bahamas': 'BS',
  'barbados': 'BB',
  'belize': 'BZ',
  'bermuda': 'BM',
  'british virgin islands': 'VG',
  'canada': 'CA',
  'cayman islands': 'KY',
  'costa rica': 'CR',
  'cuba': 'CU',
  'curacao': 'CW',
  'dominica': 'DM',
  'dominican republic': 'DO',
  'el salvador': 'SV',
  'grenada': 'GD',
  'guadeloupe': 'GP',
  'guatemala': 'GT',
  'haiti': 'HT',
  'honduras': 'HN',
  'jamaica': 'JM',
  'martinique': 'MQ',
  'mexico': 'MX',
  'montserrat': 'MS',
  'nicaragua': 'NI',
  'panama': 'PA',
  'puerto rico': 'PR',
  'saint kitts and nevis': 'KN',
  'saint lucia': 'LC',
  'saint martin': 'MF',
  'saint vincent and the grenadines': 'VC',
  'sint maarten': 'SX',
  'trinidad and tobago': 'TT',
  'turks and caicos islands': 'TC',
  'united states': 'US',
  'united states of america': 'US',
  'usa': 'US',
  'us': 'US',
  'us virgin islands': 'VI',

  // ── South America ────────────────────────────────────────────────────
  'argentina': 'AR',
  'bolivia': 'BO',
  'brazil': 'BR',
  'chile': 'CL',
  'colombia': 'CO',
  'ecuador': 'EC',
  'french guiana': 'GF',
  'guyana': 'GY',
  'paraguay': 'PY',
  'peru': 'PE',
  'suriname': 'SR',
  'uruguay': 'UY',
  'venezuela': 'VE',

  // ── Asia ─────────────────────────────────────────────────────────────
  'afghanistan': 'AF',
  'bangladesh': 'BD',
  'bhutan': 'BT',
  'brunei': 'BN',
  'cambodia': 'KH',
  'china': 'CN',
  'china pr': 'CN',
  'chinese taipei': 'TW',
  'hong kong': 'HK',
  'india': 'IN',
  'indonesia': 'ID',
  'japan': 'JP',
  'kazakhstan': 'KZ',
  'kyrgyzstan': 'KG',
  'kyrgyz republic': 'KG',
  'laos': 'LA',
  'macau': 'MO',
  'macao': 'MO',
  'malaysia': 'MY',
  'maldives': 'MV',
  'mongolia': 'MN',
  'myanmar': 'MM',
  'burma': 'MM',
  'nepal': 'NP',
  'north korea': 'KP',
  'korea dpr': 'KP',
  'pakistan': 'PK',
  'philippines': 'PH',
  'singapore': 'SG',
  'south korea': 'KR',
  'korea republic': 'KR',
  'sri lanka': 'LK',
  'taiwan': 'TW',
  'tajikistan': 'TJ',
  'thailand': 'TH',
  'timor leste': 'TL',
  'east timor': 'TL',
  'turkmenistan': 'TM',
  'uzbekistan': 'UZ',
  'vietnam': 'VN',
  'viet nam': 'VN',

  // ── Oceania ──────────────────────────────────────────────────────────
  'american samoa': 'AS',
  'australia': 'AU',
  'cook islands': 'CK',
  'fiji': 'FJ',
  'french polynesia': 'PF',
  'tahiti': 'PF',
  'guam': 'GU',
  'kiribati': 'KI',
  'marshall islands': 'MH',
  'micronesia': 'FM',
  'nauru': 'NR',
  'new caledonia': 'NC',
  'new zealand': 'NZ',
  'niue': 'NU',
  'palau': 'PW',
  'papua new guinea': 'PG',
  'samoa': 'WS',
  'solomon islands': 'SB',
  'tonga': 'TO',
  'tuvalu': 'TV',
  'vanuatu': 'VU',
  'wallis and futuna': 'WF',
};

/** Normalise a free-text country name into the lookup key: NFD-strip
 *  diacritics, lower-case, collapse whitespace, drop everything except
 *  letters + spaces + apostrophes so "Côte d'Ivoire" and "cote d ivoire"
 *  both hit the same row. Dots vanish and "&" reads as "and", the way FM
 *  writes "Bosnia & Herzegovina" and "U.S.A.". */
function normalize(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    // "U.S.A." → "usa", "Trinidad & Tobago" → "trinidad and tobago".
    .replace(/\./g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z' ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Non-Latin spellings a hand-typed nation can arrive in. `normalize`
 *  strips everything outside a–z, so these have to be matched before it
 *  runs — otherwise "ישראל" normalises to "" and never reaches Israel. */
const NON_LATIN_ALIASES: Record<string, string> = {
  'ישראל': 'israel',
  'ישראלי': 'israel',
  'ישראלית': 'israel',
};

/** Every spelling the registry knows (normalised) → ISO. For the in-game
 *  plugin's world map data (src/worldMapPluginData.test.ts). */
export function countryIsoTable(): Record<string, string> {
  return { ...COUNTRY_TO_ISO };
}

/** ISO code (or null) for a free-text country name. */
export function countryToIso(name: string | null | undefined): string | null {
  if (!name) return null;
  const alias = NON_LATIN_ALIASES[name.trim()];
  const key = normalize(alias ?? name);
  // "St Lucia" / "St. Kitts & Nevis" — the registry spells out "saint".
  return COUNTRY_TO_ISO[key] ?? COUNTRY_TO_ISO[key.replace(/^st /, 'saint ')] ?? null;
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
    // Colloquial / short forms — we keep the canonical spelling below.
    'uk', 'us', 'usa', 'holland', 'ireland', 'uae', 'dr congo', 'israeli',
    'czechia', 'bosnia', 'korea republic', 'korea dpr', "cote d'ivoire",
    'cote d ivoire', 'cape verde', 'the gambia', 'swaziland', 'macedonia',
    'macao', 'burma', 'east timor', 'zanzibar', 'faroes', 'great britain',
    'united states of america', 'tahiti', 'taiwan',
    // FM / FIFA-style aliases of names already listed.
    'syrian arab republic', 'ir iran', 'bosnia herzegovina', 'czech rep',
    'republic of moldova', 'n macedonia', 'russian federation', 'turkiye',
    'cape verde islands', 'republic of congo', 'congo dr', 'china pr',
    'kyrgyz republic', 'viet nam',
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
