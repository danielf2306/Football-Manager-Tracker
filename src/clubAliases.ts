/* ──────────────────────────────────────────────────────────────────────────
   clubAliases — the hand-maintained "short / OCR variant → canonical club name"
   table used by canonicalClubName() (see clubNames.ts).

   Rules:
   - The KEY is the abbreviation / nickname / alternate spelling the OCR may read.
     It is matched case-, accent- and punctuation-insensitively, so you do NOT
     need to add casing or dot/apostrophe variants (e.g. one "Man Utd" entry also
     covers "man utd", "MAN UTD", "Man. Utd").
   - The VALUE must be the exact canonical name as it appears in KNOWN_CLUBS_SEED
     (src/db.ts). If a value is not a known canonical club, the alias is ignored
     at runtime — so a typo here can never invent a new wrong club.
   - Plain case/punctuation/accent variants of a canonical name (e.g.
     "manchester city", "Atlético Madrid") are matched automatically and do NOT
     need an entry here. Only genuine abbreviations / nicknames belong here.

   This is purely additive on top of the existing curated maps in src/db.ts
   (CLUB_NAME_MERGES + ISRAELI_TEAM_MIGRATIONS, incl. Hebrew → English), which
   the canonicaliser also applies. Extend freely as new OCR forms show up.
   ────────────────────────────────────────────────────────────────────── */

export const CLUB_ALIASES: Record<string, string> = {
  // ── England ──
  'Man City': 'Manchester City',
  'Man Utd': 'Manchester United',
  'Man United': 'Manchester United',
  'Manchester Utd': 'Manchester United',
  'Spurs': 'Tottenham',
  'Tottenham Hotspur': 'Tottenham',
  'Wolves': 'Wolverhampton',
  'Wolverhampton Wanderers': 'Wolverhampton',
  'Newcastle': 'Newcastle United',
  'Forest': 'Nottingham Forest',
  'Nottm Forest': 'Nottingham Forest',
  'West Ham United': 'West Ham',
  'Brighton & Hove Albion': 'Brighton',
  'AFC Bournemouth': 'Bournemouth',
  'Leicester': 'Leicester City',
  'QPR': 'Queens Park Rangers',
  'West Brom': 'West Bromwich Albion',
  'WBA': 'West Bromwich Albion',
  'Sheff Utd': 'Sheffield United',
  'Sheff United': 'Sheffield United',
  'Sheff Wed': 'Sheffield Wednesday',
  'Sheffield Weds': 'Sheffield Wednesday',

  // ── Israel (Maccabi → "M.", Hapoel → "H.", Beitar → "B.") ──
  'M Haifa': 'Maccabi Haifa',
  'M Tel Aviv': 'Maccabi Tel Aviv',
  'M Netanya': 'Maccabi Netanya',
  'M Petah Tikva': 'Maccabi Petah Tikva',
  'M Petah Tikvah': 'Maccabi Petah Tikva',
  'H Beer Sheva': 'Hapoel Beer Sheva',
  'H Tel Aviv': 'Hapoel Tel Aviv',
  'H Haifa': 'Hapoel Haifa',
  'H Jerusalem': 'Hapoel Jerusalem',
  'H Hadera': 'Hapoel Hadera',
  'H Petah Tikva': 'Hapoel Petah Tikva',
  'B Jerusalem': 'Beitar Jerusalem',
  'Beitar Jlm': 'Beitar Jerusalem',
  'B Sakhnin': 'Bnei Sakhnin',
  'B Yehuda': 'Bnei Yehuda',
  'Bnei Yehuda Tel Aviv': 'Bnei Yehuda',
  'Kiryat Shmona': 'Ironi Kiryat Shmona',
  'Ironi K Shmona': 'Ironi Kiryat Shmona',
  'Ashdod': 'FC Ashdod',

  // ── Spain ──
  'Atletico': 'Atletico Madrid',
  'Atletico de Madrid': 'Atletico Madrid',
  'Atleti': 'Atletico Madrid',
  'Athletic': 'Athletic Bilbao',
  'Athletic Club': 'Athletic Bilbao',
  'Barca': 'Barcelona',
  'FC Barcelona': 'Barcelona',
  'Betis': 'Real Betis',
  'Sociedad': 'Real Sociedad',
  'Alaves': 'Deportivo Alaves',

  // ── Famous Europe (targets validated against the seed at runtime) ──
  'Bayern': 'Bayern Munich',
  'Bayern Munchen': 'Bayern Munich',
  'FC Bayern': 'Bayern Munich',
  'Dortmund': 'Borussia Dortmund',
  'BVB': 'Borussia Dortmund',
  'Leverkusen': 'Bayer Leverkusen',
  'Inter': 'Inter Milan',
  'Internazionale': 'Inter Milan',
  'Milan': 'AC Milan',
  'Juve': 'Juventus',
  'PSG': 'Paris Saint-Germain',
  'Paris SG': 'Paris Saint-Germain',
};
