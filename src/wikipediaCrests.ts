/* ──────────────────────────────────────────────────────────────────────────
   wikipediaCrests — team_name → Wikipedia article-title mapping.

   Earlier revisions of this file cached exact Wikimedia file URLs, but
   those URLs were guessed by an LLM without verifying the filenames
   existed. The correct approach is to hand the Wikipedia API the
   *article* title and let it hand us back the article's lead image —
   the API resolves redirects, capitalisation, and filename drift for
   us. That's what the crestImporter now does.

   Each entry names the Wikipedia article that describes the club and,
   optionally, which wiki (`he` for Hebrew) to search first — small
   Israeli clubs live on the Hebrew Wikipedia only. The importer falls
   back to the other wiki automatically if the preferred one misses.
   ────────────────────────────────────────────────────────────────────── */

export type CrestArticle = { article: string; wiki?: 'en' | 'he' };

export const WIKIPEDIA_ARTICLES: Record<string, CrestArticle> = {
  // ── Israel ─────────────────────────────────────────────────────────
  'Beitar Jerusalem': { article: 'Beitar Jerusalem F.C.' },
  'Bnei Reineh': { article: 'Maccabi Bnei Reineh F.C.' },
  'Bnei Sakhnin': { article: 'Bnei Sakhnin F.C.' },
  'Bnei Yehuda': { article: 'Bnei Yehuda Tel Aviv F.C.' },
  'Bnei Yehuda Tel Aviv': { article: 'Bnei Yehuda Tel Aviv F.C.' },
  'Dimona': { article: 'F.C. Dimona', wiki: 'he' },
  'Eilat': { article: 'Hapoel Eilat F.C.' },
  'Ashdod': { article: 'F.C. Ashdod' },
  'FC Ashdod': { article: 'F.C. Ashdod' },
  'S.C. Ashdod': { article: 'F.C. Ashdod' },
  'Hakoah Amidar Ramat Gan': { article: 'Hakoah Amidar Ramat Gan F.C.' },
  'Hapoel Beer Sheva': { article: "Hapoel Be'er Sheva F.C." },
  "Hapoel Be'er Sheva": { article: "Hapoel Be'er Sheva F.C." },
  "Hapoel Be'er-Sheva": { article: "Hapoel Be'er Sheva F.C." },
  'Hapoel Haifa': { article: 'Hapoel Haifa F.C.' },
  'Hapoel Hurfeish': { article: 'Hapoel Hurfeish F.C.', wiki: 'he' },
  'Hapoel Jerusalem': { article: 'Hapoel Jerusalem F.C.' },
  'Hapoel Kaukab': { article: 'Hapoel Bnei Kaukab F.C.', wiki: 'he' },
  'Hapoel Nir Ramat HaSharon': { article: 'Hapoel Nir Ramat HaSharon F.C.' },
  'Hapoel Nof HaGalil': { article: 'Hapoel Nof HaGalil F.C.' },
  'Hapoel Ironi Kiryat Shmona': { article: 'Hapoel Ironi Kiryat Shmona F.C.' },
  'Hapoel Petah Tikva': { article: 'Hapoel Petah Tikva F.C.' },
  'Hapoel Petach-Tikva': { article: 'Hapoel Petah Tikva F.C.' },
  'Hapoel Petach Tikva': { article: 'Hapoel Petah Tikva F.C.' },
  "Hapoel Ra'anana": { article: "Hapoel Ra'anana A.F.C." },
  "Hapoel Ramat Gan Giv'atayim": { article: "Hapoel Ramat Gan Giv'atayim F.C." },
  'Hapoel Tel Aviv': { article: 'Hapoel Tel Aviv F.C.' },
  'Hapoel Tel-Aviv': { article: 'Hapoel Tel Aviv F.C.' },
  'Hapoel Tirat Carmel': { article: 'Hapoel Tirat HaCarmel F.C.', wiki: 'he' },
  'Hapoel Umm el-Fahm': { article: 'Hapoel Umm al-Fahm F.C.', wiki: 'he' },
  'Ironi Kiryat Shmona': { article: 'Hapoel Ironi Kiryat Shmona F.C.' },
  'Kiryat Shmona': { article: 'Hapoel Ironi Kiryat Shmona F.C.' },
  'Kiryat-Shmona': { article: 'Hapoel Ironi Kiryat Shmona F.C.' },
  'Ironi Tiberias': { article: 'Hapoel Ironi Tiberias F.C.' },
  "Maccabi Be'er-Sheva": { article: "Maccabi Be'er Sheva F.C." },
  'Maccabi Haifa': { article: 'Maccabi Haifa F.C.' },
  'Maccabi Jaffa': { article: 'Maccabi Ironi Yafo F.C.', wiki: 'he' },
  'Maccabi Kiryat Gat': { article: 'Maccabi Kiryat Gat F.C.', wiki: 'he' },
  'Maccabi Netanya': { article: 'Maccabi Netanya F.C.' },
  'Maccabi Petach-Tikva': { article: 'Maccabi Petah Tikva F.C.' },
  'Maccabi Petah Tikva': { article: 'Maccabi Petah Tikva F.C.' },
  'Maccabi Tel Aviv': { article: 'Maccabi Tel Aviv F.C.' },
  'Maccabi Tel-Aviv': { article: 'Maccabi Tel Aviv F.C.' },
  'Shimshon': { article: 'Shimshon Tel Aviv F.C.' },

  // ── England ────────────────────────────────────────────────────────
  'Arsenal': { article: 'Arsenal F.C.' },
  'Aston Villa': { article: 'Aston Villa F.C.' },
  'Birmingham City': { article: 'Birmingham City F.C.' },
  'Blackburn Rovers': { article: 'Blackburn Rovers F.C.' },
  'Bolton Wanderers': { article: 'Bolton Wanderers F.C.' },
  'Bournemouth': { article: 'AFC Bournemouth' },
  'Brentford': { article: 'Brentford F.C.' },
  'Brighton': { article: 'Brighton & Hove Albion F.C.' },
  'Bristol City': { article: 'Bristol City F.C.' },
  'Charlton Athletic': { article: 'Charlton Athletic F.C.' },
  'Chelsea': { article: 'Chelsea F.C.' },
  'Coventry City': { article: 'Coventry City F.C.' },
  'Crystal Palace': { article: 'Crystal Palace F.C.' },
  'Dagenham & Redbridge': { article: 'Dagenham & Redbridge F.C.' },
  'Derby County': { article: 'Derby County F.C.' },
  'Everton': { article: 'Everton F.C.' },
  'Fleetwood': { article: 'Fleetwood Town F.C.' },
  'Fulham': { article: 'Fulham F.C.' },
  'Hull City': { article: 'Hull City A.F.C.' },
  'Ipswich Town': { article: 'Ipswich Town F.C.' },
  'Leeds United': { article: 'Leeds United F.C.' },
  'Leicester City': { article: 'Leicester City F.C.' },
  'Liverpool': { article: 'Liverpool F.C.' },
  'Manchester City': { article: 'Manchester City F.C.' },
  'Manchester United': { article: 'Manchester United F.C.' },
  'Middlesbrough': { article: 'Middlesbrough F.C.' },
  'Millwall': { article: 'Millwall F.C.' },
  'MK Dons': { article: 'Milton Keynes Dons F.C.' },
  'Newcastle United': { article: 'Newcastle United F.C.' },
  'Norwich City': { article: 'Norwich City F.C.' },
  'Nottingham Forest': { article: 'Nottingham Forest F.C.' },
  "Nott'm Forest": { article: 'Nottingham Forest F.C.' },
  "Nott'ham Forest": { article: 'Nottingham Forest F.C.' },
  'Oxford United': { article: 'Oxford United F.C.' },
  'Portsmouth': { article: 'Portsmouth F.C.' },
  'Preston North End': { article: 'Preston North End F.C.' },
  'Queens Park Rangers': { article: 'Queens Park Rangers F.C.' },
  'Sheffield United': { article: 'Sheffield United F.C.' },
  'Sheffield Wednesday': { article: 'Sheffield Wednesday F.C.' },
  'Southampton': { article: 'Southampton F.C.' },
  'Stockport County': { article: 'Stockport County F.C.' },
  'Stoke City': { article: 'Stoke City F.C.' },
  'Sunderland': { article: 'Sunderland A.F.C.' },
  'Swansea City': { article: 'Swansea City A.F.C.' },
  'Tottenham': { article: 'Tottenham Hotspur F.C.' },
  'Watford': { article: 'Watford F.C.' },
  'West Bromwich Albion': { article: 'West Bromwich Albion F.C.' },
  'West Ham': { article: 'West Ham United F.C.' },
  'Wolverhampton': { article: 'Wolverhampton Wanderers F.C.' },
  'Wrexham': { article: 'Wrexham A.F.C.' },

  // ── Spain ──────────────────────────────────────────────────────────
  'Atlético de Madrid': { article: 'Atlético Madrid' },
  'Barcelona': { article: 'FC Barcelona' },
  'Celta Vigo': { article: 'RC Celta de Vigo' },
  'Rayo Vallecano': { article: 'Rayo Vallecano' },
  'Real Madrid': { article: 'Real Madrid CF' },

  // ── Italy ──────────────────────────────────────────────────────────
  'Atalanta': { article: 'Atalanta B.C.' },
  'Bologna': { article: 'Bologna F.C. 1909' },
  'Cagliari': { article: 'Cagliari Calcio' },
  'Como': { article: 'Como 1907' },
  'Fiorentina': { article: 'ACF Fiorentina' },
  'Frosinone': { article: 'Frosinone Calcio' },
  'Genoa': { article: 'Genoa C.F.C.' },
  'Inter Milan': { article: 'Inter Milan' },
  'Juventus': { article: 'Juventus FC' },
  'Lazio': { article: 'S.S. Lazio' },
  'Lecce': { article: 'U.S. Lecce' },
  'Milan': { article: 'AC Milan' },
  'Monza': { article: 'A.C. Monza' },
  'Napoli': { article: 'S.S.C. Napoli' },
  'Parma': { article: 'Parma Calcio 1913' },
  'Roma': { article: 'A.S. Roma' },
  'Sassuolo': { article: 'U.S. Sassuolo Calcio' },
  'Torino': { article: 'Torino F.C.' },
  'Udinese': { article: 'Udinese Calcio' },
  'Venezia': { article: 'Venezia F.C.' },

  // ── Germany ────────────────────────────────────────────────────────
  'Bayer Leverkusen': { article: 'Bayer 04 Leverkusen' },
  'Borussia Dortmund': { article: 'Borussia Dortmund' },
  'Dortmund': { article: 'Borussia Dortmund' },
  'Eintracht Frankfurt': { article: 'Eintracht Frankfurt' },

  // ── France ─────────────────────────────────────────────────────────
  'Lille': { article: 'Lille OSC' },
  'Marseille': { article: 'Olympique de Marseille' },
  'Paris Saint-Germain': { article: 'Paris Saint-Germain F.C.' },

  // ── Netherlands ────────────────────────────────────────────────────
  'Ajax': { article: 'AFC Ajax' },
  'AZ Alkmaar': { article: 'AZ Alkmaar' },
  'Feyenoord': { article: 'Feyenoord' },

  // ── Belgium ────────────────────────────────────────────────────────
  'Anderlecht': { article: 'R.S.C. Anderlecht' },
  'Union Saint-Gilloise': { article: 'Royale Union Saint-Gilloise' },

  // ── Portugal ───────────────────────────────────────────────────────
  'Benfica': { article: 'S.L. Benfica' },
  'Porto': { article: 'FC Porto' },
  'Sporting CP': { article: 'Sporting CP' },

  // ── Scandinavia ────────────────────────────────────────────────────
  'AIK': { article: 'AIK Fotboll' },
  'IK Sirius': { article: 'IK Sirius Fotboll' },
  'Malmo FF': { article: 'Malmö FF' },
  'Bodø/Glimt': { article: 'FK Bodø/Glimt' },
  'FC København': { article: 'F.C. Copenhagen' },
  'FC Nordsjælland': { article: 'FC Nordsjælland' },

  // ── Rest of Europe ─────────────────────────────────────────────────
  'Basel': { article: 'FC Basel' },
  'Young Boys': { article: 'BSC Young Boys' },
  'Besiktas': { article: 'Beşiktaş J.K.' },
  'Trabzonspor': { article: 'Trabzonspor' },
  'Olympiacos': { article: 'Olympiacos F.C.' },
  'PAOK': { article: 'PAOK FC' },
  'Jagiellonia Białystok': { article: 'Jagiellonia Białystok' },
  'Legia Warsaw': { article: 'Legia Warsaw' },
  'Rakow Czestochowa': { article: 'Raków Częstochowa' },
  'Slavia Prague': { article: 'SK Slavia Prague' },
  'Celje': { article: 'NK Celje' },
  'Crvena zvezda': { article: 'Red Star Belgrade' },
  'Dinamo': { article: 'GNK Dinamo Zagreb' },
  'Ferencvaros': { article: 'Ferencvárosi TC' },
  'Rapid București': { article: 'FC Rapid București' },
  'Red Bull Salzburg': { article: 'FC Red Bull Salzburg' },
  'Žalgiris Vilnius': { article: 'FK Žalgiris' },

  // ── Elsewhere ──────────────────────────────────────────────────────
  'Astana': { article: 'FC Astana' },
  'Dinamo Minsk': { article: 'FC Dinamo Minsk' },
  'KI': { article: 'KÍ Klaksvík' },
  'KuPS': { article: 'Kuopion Palloseura' },
  'Floriana': { article: 'Floriana F.C.' },
};
