/* ──────────────────────────────────────────────────────────────────────────
   competitionNames — how a competition name FM (or the OCR) gives becomes
   the one the app stores. Used by server.ts (normalizeCompetition) and
   handed to the in-game plugin as plugin/FMMatchData/Data/competitions.json
   (src/competitionNames.test.ts keeps that file in sync), so the plugin
   files FM's "Gvia HaMedina" under the same "State Cup" the app does.
   ────────────────────────────────────────────────────────────────────── */

// Competition name aliases — Hebrew → English (Israeli FM screenshots),
// English sponsor names → canonical (e.g. "Carabao Cup" → "EFL Cup"),
// and a few stylistic variants. Acts as the post-OCR safety net so the
// DB always stores a canonical competition name regardless of how the
// model phrased it. We DO NOT include `'Premier League': "Ligat Ha'Al"`
// here — that was a legacy alias from when the app was Israel-only.
export const COMPETITION_NAME_MAP: Record<string, string> = {
  // Hebrew (Israeli FM)
  'ליגת העל': "Ligat Ha'Al",
  'גביע המדינה': 'State Cup',
  'גביע הטוטו': 'Toto Cup',
  'ליגת האלופות': 'Champions League',
  'מוקדמות ליגת האלופות': 'CL Qualifiers',
  'אלוף האלופים': 'Super Cup',
  // FM26's English-UI transliterations (what the in-game plugin sends) —
  // the same targets the OCR prompt maps them to.
  'Gvia HaMedina': 'State Cup',
  'Gvia Ha-Medina': 'State Cup',
  'Gvia Ha Medina': 'State Cup',
  // FM27's (sponsored) name for the State Cup, like "Ligat TOTO Winner".
  'Gvia HaMedina Winner': 'State Cup',
  'Israel Cup': 'State Cup',
  'Israeli State Cup': 'State Cup',
  'Ligat HaAl': "Ligat Ha'Al",
  'Ligat Ha-Al': "Ligat Ha'Al",
  // FM27's (sponsored) name for the league.
  'Ligat TOTO Winner': "Ligat Ha'Al",
  'Gvia HaToto': 'Toto Cup',
  // FM's name for the Ligat Ha'Al clubs' Toto Cup (knockout screens) and
  // its groups screen's title.
  'Gvia HaToto Al': 'Toto Cup',
  'Toto Cup Al': 'Toto Cup',
  'Aluf HaAlufim': 'Super Cup',
  'Aluf Ha-Alufim': 'Super Cup',
  // FM's UEFA names (plugin reports) → the app's; a summer match then
  // becomes the qualifier variant (applySummerQualifierRule).
  'UEFA Champions League': 'Champions League',
  'UEFA Europa League': 'Europa League',
  'UEFA Conference League': 'Conference League',
  'UEFA Europa Conference League': 'Conference League',
  // English cup sponsor aliases — every label below has historically been
  // the EFL League Cup (the second-tier English knockout). The cup
  // changes sponsor every few seasons and FM saves carry the era's name.
  'League Cup': 'EFL Cup',
  'Carabao Cup': 'EFL Cup',
  'Carling Cup': 'EFL Cup',
  'Capital One Cup': 'EFL Cup',
  'Worthington Cup': 'EFL Cup',
  // FA Cup naming variants
  'The FA Cup': 'FA Cup',
  'Emirates FA Cup': 'FA Cup',
  // Community Shield naming variants
  'FA Community Shield': 'Community Shield',
  'Charity Shield': 'Community Shield',
  // Other minor variants
  'DFB Pokal': 'DFB-Pokal',
  'German Super Cup': 'DFL-Supercup',
  // UEFA Super Cup — the one-match final between CL and EL winners,
  // played mid-August. Distinct from the Israeli 'Super Cup' / 'אלוף
  // האלופים' (also played in August), so the client and the OCR need
  // the UEFA-prefixed spelling. These aliases catch every spelling of
  // the European trophy FM has ever shipped.
  'European Super Cup': 'UEFA Super Cup',
  'Super Cup Europe': 'UEFA Super Cup',
  'UEFA SuperCup': 'UEFA Super Cup',
  'Supercoppa UEFA': 'UEFA Super Cup',
  'Supercopa de Europa': 'UEFA Super Cup',
  'Supercoupe UEFA': 'UEFA Super Cup',
  'UEFA-Superpokal': 'UEFA Super Cup',
  'סופר קאפ אירופי': 'UEFA Super Cup',
  'סופרקאפ אירופי': 'UEFA Super Cup',
};

/** A competition name with case, accents and punctuation set aside —
 *  "Ligat ha'Al", "LIGAT HA'AL" and "Ligat Ha Al" share one key. */
export function competitionKey(name: string): string {
  return name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

/** The app's name for a competition: an exact alias first, else the one
 *  known name (an alias's target, or one of `known`) whose key is the
 *  same — so a name spelt with another case ("Ligat ha'Al") is filed
 *  under the app's ("Ligat Ha'Al") instead of becoming a second
 *  competition. Anything else is returned as given. */
export function canonicalCompetition(name: string, known: Iterable<string> = []): string {
  const t = name.trim();
  if (COMPETITION_NAME_MAP[t]) return COMPETITION_NAME_MAP[t];
  const key = competitionKey(t);
  if (!key) return t;
  const hits = new Set<string>();
  for (const [alias, target] of Object.entries(COMPETITION_NAME_MAP)) {
    if (competitionKey(alias) === key || competitionKey(target) === key) hits.add(target);
  }
  for (const k of known) if (competitionKey(k) === key) hits.add(k);
  return hits.size === 1 ? [...hits][0] : t;
}

/** A friendly ("Friendly", "Club Friendly", FM's competition type "Friendly")
 *  — the app keeps only competitive matches. */
export function isFriendlyCompetition(name: unknown): boolean {
  return typeof name === 'string' && /friendl/i.test(name);
}
