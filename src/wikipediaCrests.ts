/* ──────────────────────────────────────────────────────────────────────────
   wikipediaCrests — team_name → Wikipedia Special:FilePath URL mapping.

   Populated from an LLM-driven Wikipedia search pass run offline. The
   crestImporter downloads each URL with `?width=256` at server boot,
   base-64-encodes the result, and INSERTs it into team_logos so every
   client that already has these teams in its DB gets an official crest
   without any manual upload.

   Adding a team here is safe: the importer only fetches for teams that
   (a) live in the DB (matches/opponents, tenures, etc.) AND (b) don't
   already have a logo — subsequent boots are a no-op.
   ────────────────────────────────────────────────────────────────────── */

export const WIKIPEDIA_CRESTS: Record<string, string> = {
  // ── Israel ─────────────────────────────────────────────────────────
  'Beitar Jerusalem': 'https://en.wikipedia.org/wiki/Special:FilePath/Beitar_Jerusalem_FC_logo.png',
  'Bnei Reineh': 'https://en.wikipedia.org/wiki/Special:FilePath/Maccabi_Bnei_Reineh_logo.png',
  'Bnei Sakhnin': 'https://en.wikipedia.org/wiki/Special:FilePath/Bnei_Sakhnin_F.C._logo.png',
  'Bnei Yehuda': 'https://en.wikipedia.org/wiki/Special:FilePath/Bnei_Yehuda_Tel_Aviv_F.C._logo.svg',
  'Bnei Yehuda Tel Aviv': 'https://en.wikipedia.org/wiki/Special:FilePath/Bnei_Yehuda_Tel_Aviv_F.C._logo.svg',
  'Dimona': 'https://en.wikipedia.org/wiki/Special:FilePath/F.C._Dimona_logo.png',
  'Eilat': 'https://en.wikipedia.org/wiki/Special:FilePath/Hapoel_Eilat_F.C._logo.png',
  'FC Ashdod': 'https://en.wikipedia.org/wiki/Special:FilePath/FC_Ashdod_logo.png',
  'S.C. Ashdod': 'https://en.wikipedia.org/wiki/Special:FilePath/FC_Ashdod_logo.png',
  'Hakoah Amidar Ramat Gan': 'https://en.wikipedia.org/wiki/Special:FilePath/Hakoah_Amidar_Ramat_Gan_FC_logo.png',
  'Hapoel Beer Sheva': "https://en.wikipedia.org/wiki/Special:FilePath/Hapoel_Be'er_Sheva_FC_logo.svg",
  'Hapoel Haifa': 'https://en.wikipedia.org/wiki/Special:FilePath/Hapoel_Haifa_FC_logo.png',
  'Hapoel Jerusalem': 'https://en.wikipedia.org/wiki/Special:FilePath/Hapoel_Jerusalem_FC_logo.png',
  'Hapoel Kaukab': 'https://en.wikipedia.org/wiki/Special:FilePath/Hapoel_Kaukab_FC_logo.png',
  'Hapoel Nir Ramat HaSharon': 'https://en.wikipedia.org/wiki/Special:FilePath/Hapoel_Nir_Ramat_HaSharon_FC_logo.png',
  'Hapoel Nof HaGalil': 'https://en.wikipedia.org/wiki/Special:FilePath/Hapoel_Nof_HaGalil_F.C._logo.png',
  'Hapoel Petah Tikva': 'https://en.wikipedia.org/wiki/Special:FilePath/Hapoel_Petah_Tikva_FC_logo.svg',
  "Hapoel Ra'anana": "https://en.wikipedia.org/wiki/Special:FilePath/Hapoel_Ra'anana_F.C._logo.png",
  "Hapoel Ramat Gan Giv'atayim": 'https://en.wikipedia.org/wiki/Special:FilePath/Hapoel_Ramat_Gan_Givatayim_FC_logo.png',
  'Hapoel Tel Aviv': 'https://en.wikipedia.org/wiki/Special:FilePath/Hapoel_Tel_Aviv_FC_logo.svg',
  'Hapoel Tirat Carmel': 'https://en.wikipedia.org/wiki/Special:FilePath/Hapoel_Tirat_Carmel_FC_logo.png',
  'Hapoel Umm el-Fahm': 'https://en.wikipedia.org/wiki/Special:FilePath/Hapoel_Umm_al-Fahm_F.C._logo.png',
  'Ironi Kiryat Shmona': 'https://en.wikipedia.org/wiki/Special:FilePath/Hapoel_Ironi_Kiryat_Shmona_FC_logo.png',
  'Ironi Tiberias': 'https://en.wikipedia.org/wiki/Special:FilePath/Ironi_Tiberias_FC_logo.png',
  "Maccabi Be'er-Sheva": "https://en.wikipedia.org/wiki/Special:FilePath/Maccabi_Be'er_Sheva_FC_logo.png",
  'Maccabi Haifa': 'https://en.wikipedia.org/wiki/Special:FilePath/Maccabi_Haifa_FC_logo.svg',
  'Maccabi Jaffa': 'https://en.wikipedia.org/wiki/Special:FilePath/Maccabi_Kabilio_Jaffa_FC_logo.png',
  'Maccabi Kiryat Gat': 'https://en.wikipedia.org/wiki/Special:FilePath/Maccabi_Kiryat_Gat_FC_logo.png',
  'Maccabi Netanya': 'https://en.wikipedia.org/wiki/Special:FilePath/Maccabi_Netanya_FC_logo.svg',
  'Maccabi Petach-Tikva': 'https://en.wikipedia.org/wiki/Special:FilePath/Maccabi_Petah_Tikva_FC_logo.svg',
  'Maccabi Petah Tikva': 'https://en.wikipedia.org/wiki/Special:FilePath/Maccabi_Petah_Tikva_FC_logo.svg',
  'Maccabi Tel Aviv': 'https://en.wikipedia.org/wiki/Special:FilePath/Maccabi_Tel_Aviv_FC_logo.svg',
  'Shimshon': 'https://en.wikipedia.org/wiki/Special:FilePath/Shimshon_Tel_Aviv_FC_logo.png',

  // ── England ────────────────────────────────────────────────────────
  'Arsenal': 'https://en.wikipedia.org/wiki/Special:FilePath/Arsenal_FC.svg',
  'Aston Villa': 'https://en.wikipedia.org/wiki/Special:FilePath/Aston_Villa_FC_crest_(2016).svg',
  'Birmingham City': 'https://en.wikipedia.org/wiki/Special:FilePath/Birmingham_City_FC_logo.svg',
  'Blackburn Rovers': 'https://en.wikipedia.org/wiki/Special:FilePath/Blackburn_Rovers_logo.svg',
  'Bolton Wanderers': 'https://en.wikipedia.org/wiki/Special:FilePath/Bolton_Wanderers_FC_logo.svg',
  'Bournemouth': 'https://en.wikipedia.org/wiki/Special:FilePath/AFC_Bournemouth_(2013).svg',
  'Brentford': 'https://en.wikipedia.org/wiki/Special:FilePath/Brentford_FC_crest.svg',
  'Brighton': 'https://en.wikipedia.org/wiki/Special:FilePath/Brighton_and_Hove_Albion_FC_crest.svg',
  'Bristol City': 'https://en.wikipedia.org/wiki/Special:FilePath/Bristol_City_FC_logo.svg',
  'Charlton Athletic': 'https://en.wikipedia.org/wiki/Special:FilePath/Charlton_Athletic_FC_logo.svg',
  'Chelsea': 'https://en.wikipedia.org/wiki/Special:FilePath/Chelsea_FC.svg',
  'Coventry City': 'https://en.wikipedia.org/wiki/Special:FilePath/Coventry_City_FC_logo.svg',
  'Crystal Palace': 'https://en.wikipedia.org/wiki/Special:FilePath/Crystal_Palace_FC_logo.svg',
  'Dagenham & Redbridge': 'https://en.wikipedia.org/wiki/Special:FilePath/Dagenham_and_Redbridge_FC_logo.svg',
  'Derby County': 'https://en.wikipedia.org/wiki/Special:FilePath/Derby_County_crest.svg',
  'Everton': 'https://en.wikipedia.org/wiki/Special:FilePath/Everton_FC_logo.svg',
  'Fleetwood': 'https://en.wikipedia.org/wiki/Special:FilePath/Fleetwood_Town_F.C._logo.svg',
  'Fulham': 'https://en.wikipedia.org/wiki/Special:FilePath/Fulham_FC_(shield).svg',
  'Hull City': 'https://en.wikipedia.org/wiki/Special:FilePath/Hull_City_crest.svg',
  'Ipswich Town': 'https://en.wikipedia.org/wiki/Special:FilePath/Ipswich_Town_FC_crest.svg',
  'Leeds United': 'https://en.wikipedia.org/wiki/Special:FilePath/Leeds_United_F.C._logo.svg',
  'Leicester City': 'https://en.wikipedia.org/wiki/Special:FilePath/Leicester_City_crest.svg',
  'Liverpool': 'https://en.wikipedia.org/wiki/Special:FilePath/Liverpool_FC.svg',
  'Manchester City': 'https://en.wikipedia.org/wiki/Special:FilePath/Manchester_City_FC_badge.svg',
  'Manchester United': 'https://en.wikipedia.org/wiki/Special:FilePath/Manchester_United_FC_crest.svg',
  'Middlesbrough': 'https://en.wikipedia.org/wiki/Special:FilePath/Middlesbrough_FC_crest.svg',
  'Millwall': 'https://en.wikipedia.org/wiki/Special:FilePath/Millwall_FC_logo.svg',
  'MK Dons': 'https://en.wikipedia.org/wiki/Special:FilePath/Milton_Keynes_Dons_FC_logo.svg',
  'Newcastle United': 'https://en.wikipedia.org/wiki/Special:FilePath/Newcastle_United_Logo.svg',
  'Norwich City': 'https://en.wikipedia.org/wiki/Special:FilePath/Norwich_City_FC_logo.svg',
  'Nottingham Forest': 'https://en.wikipedia.org/wiki/Special:FilePath/Nottingham_Forest_logo.svg',
  'Oxford United': 'https://en.wikipedia.org/wiki/Special:FilePath/Oxford_United_FC_logo.svg',
  'Portsmouth': 'https://en.wikipedia.org/wiki/Special:FilePath/Portsmouth_FC_logo.svg',
  'Preston North End': 'https://en.wikipedia.org/wiki/Special:FilePath/Preston_North_End_FC_logo.svg',
  'Queens Park Rangers': 'https://en.wikipedia.org/wiki/Special:FilePath/Queens_Park_Rangers_crest.svg',
  'Sheffield United': 'https://en.wikipedia.org/wiki/Special:FilePath/Sheffield_United_FC_logo.svg',
  'Sheffield Wednesday': 'https://en.wikipedia.org/wiki/Special:FilePath/Sheffield_Wednesday_FC_crest.svg',
  'Southampton': 'https://en.wikipedia.org/wiki/Special:FilePath/Southampton_FC_crest.svg',
  'Stockport County': 'https://en.wikipedia.org/wiki/Special:FilePath/Stockport_County_FC_logo.svg',
  'Stoke City': 'https://en.wikipedia.org/wiki/Special:FilePath/Stoke_City_FC_logo.svg',
  'Sunderland': 'https://en.wikipedia.org/wiki/Special:FilePath/Sunderland_AFC_logo.svg',
  'Swansea City': 'https://en.wikipedia.org/wiki/Special:FilePath/Swansea_City_AFC_logo.svg',
  'Tottenham': 'https://en.wikipedia.org/wiki/Special:FilePath/Tottenham_Hotspur.svg',
  'Watford': 'https://en.wikipedia.org/wiki/Special:FilePath/Watford_FC_logo.svg',
  'West Bromwich Albion': 'https://en.wikipedia.org/wiki/Special:FilePath/West_Bromwich_Albion_FC_logo.svg',
  'West Ham': 'https://en.wikipedia.org/wiki/Special:FilePath/West_Ham_United_FC_logo.svg',
  'Wolverhampton': 'https://en.wikipedia.org/wiki/Special:FilePath/Wolverhampton_Wanderers_FC_crest.svg',
  'Wrexham': 'https://en.wikipedia.org/wiki/Special:FilePath/Wrexham_AFC_logo.svg',

  // ── Spain ──────────────────────────────────────────────────────────
  'Atlético de Madrid': 'https://en.wikipedia.org/wiki/Special:FilePath/Club_Atlético_de_Madrid_2017_logo.svg',
  'Barcelona': 'https://en.wikipedia.org/wiki/Special:FilePath/FC_Barcelona_(crest).svg',
  'Celta Vigo': 'https://en.wikipedia.org/wiki/Special:FilePath/RC_Celta_de_Vigo_logo.svg',
  'Rayo Vallecano': 'https://en.wikipedia.org/wiki/Special:FilePath/Rayo_Vallecano_logo.svg',
  'Real Madrid': 'https://en.wikipedia.org/wiki/Special:FilePath/Real_Madrid_CF.svg',

  // ── Italy ──────────────────────────────────────────────────────────
  'Atalanta': 'https://en.wikipedia.org/wiki/Special:FilePath/Atalanta_BC_logo.svg',
  'Bologna': 'https://en.wikipedia.org/wiki/Special:FilePath/Bologna_F.C._1909_logo.svg',
  'Cagliari': 'https://en.wikipedia.org/wiki/Special:FilePath/Cagliari_Calcio_logo.svg',
  'Como': 'https://en.wikipedia.org/wiki/Special:FilePath/Como_1907_logo.svg',
  'Fiorentina': 'https://en.wikipedia.org/wiki/Special:FilePath/ACF_Fiorentina_2022_logo.svg',
  'Frosinone': 'https://en.wikipedia.org/wiki/Special:FilePath/Frosinone_Calcio_logo.svg',
  'Genoa': 'https://en.wikipedia.org/wiki/Special:FilePath/Genoa_C.F.C._logo.svg',
  'Inter Milan': 'https://en.wikipedia.org/wiki/Special:FilePath/FC_Internazionale_Milano_2021.svg',
  'Juventus': 'https://en.wikipedia.org/wiki/Special:FilePath/Juventus_FC_2017_icon_(black).svg',
  'Lazio': 'https://en.wikipedia.org/wiki/Special:FilePath/SS_Lazio_logo.svg',
  'Lecce': 'https://en.wikipedia.org/wiki/Special:FilePath/US_Lecce_logo.svg',
  'Milan': 'https://en.wikipedia.org/wiki/Special:FilePath/AC_Milan.svg',
  'Monza': 'https://en.wikipedia.org/wiki/Special:FilePath/AC_Monza_logo.svg',
  'Napoli': 'https://en.wikipedia.org/wiki/Special:FilePath/SSC_Napoli_logo.svg',
  'Parma': 'https://en.wikipedia.org/wiki/Special:FilePath/Parma_Calcio_1913_logo.svg',
  'Roma': 'https://en.wikipedia.org/wiki/Special:FilePath/AS_Roma_logo_(2017).svg',
  'Udinese': 'https://en.wikipedia.org/wiki/Special:FilePath/Udinese_Calcio_logo.svg',
  'Venezia': 'https://en.wikipedia.org/wiki/Special:FilePath/Venezia_FC_logo.svg',

  // ── Germany ────────────────────────────────────────────────────────
  'Bayer Leverkusen': 'https://en.wikipedia.org/wiki/Special:FilePath/Bayer_04_Leverkusen_logo.svg',
  'Borussia Dortmund': 'https://en.wikipedia.org/wiki/Special:FilePath/Borussia_Dortmund_logo.svg',
  'Dortmund': 'https://en.wikipedia.org/wiki/Special:FilePath/Borussia_Dortmund_logo.svg',
  'Eintracht Frankfurt': 'https://en.wikipedia.org/wiki/Special:FilePath/Eintracht_Frankfurt_Logo.svg',

  // ── France ─────────────────────────────────────────────────────────
  'Lille': 'https://en.wikipedia.org/wiki/Special:FilePath/LOSC_Lille_logo.svg',
  'Marseille': 'https://en.wikipedia.org/wiki/Special:FilePath/Olympique_de_Marseille_logo.svg',
  'Paris Saint-Germain': 'https://en.wikipedia.org/wiki/Special:FilePath/Paris_Saint-Germain_F.C._logo.svg',

  // ── Netherlands ────────────────────────────────────────────────────
  'Ajax': 'https://en.wikipedia.org/wiki/Special:FilePath/AFC_Ajax_crest.svg',
  'AZ Alkmaar': 'https://en.wikipedia.org/wiki/Special:FilePath/AZ_Alkmaar.svg',
  'Feyenoord': 'https://en.wikipedia.org/wiki/Special:FilePath/Feyenoord_logo.svg',

  // ── Belgium ────────────────────────────────────────────────────────
  'Anderlecht': 'https://en.wikipedia.org/wiki/Special:FilePath/RSC_Anderlecht_logo.svg',
  'Union Saint-Gilloise': 'https://en.wikipedia.org/wiki/Special:FilePath/Royale_Union_Saint-Gilloise_logo.svg',

  // ── Portugal ───────────────────────────────────────────────────────
  'Benfica': 'https://en.wikipedia.org/wiki/Special:FilePath/SL_Benfica_logo.svg',
  'Porto': 'https://en.wikipedia.org/wiki/Special:FilePath/FC_Porto_logo.svg',
  'Sporting CP': 'https://en.wikipedia.org/wiki/Special:FilePath/Sporting_Clube_de_Portugal_logo.svg',

  // ── Scandinavia ────────────────────────────────────────────────────
  'AIK': 'https://en.wikipedia.org/wiki/Special:FilePath/AIK_logo.svg',
  'IK Sirius': 'https://en.wikipedia.org/wiki/Special:FilePath/IK_Sirius_logo.svg',
  'Malmo FF': 'https://en.wikipedia.org/wiki/Special:FilePath/Malmö_FF_logo.svg',
  'Bodø/Glimt': 'https://en.wikipedia.org/wiki/Special:FilePath/FK_Bodø-Glimt_logo.svg',
  'FC København': 'https://en.wikipedia.org/wiki/Special:FilePath/FC_København_logo.svg',
  'FC Nordsjælland': 'https://en.wikipedia.org/wiki/Special:FilePath/FC_Nordsjaelland_logo.svg',

  // ── Rest of Europe ─────────────────────────────────────────────────
  'Basel': 'https://en.wikipedia.org/wiki/Special:FilePath/FC_Basel_logo.svg',
  'Young Boys': 'https://en.wikipedia.org/wiki/Special:FilePath/BSC_Young_Boys_logo.svg',
  'Besiktas': 'https://en.wikipedia.org/wiki/Special:FilePath/Besiktas_JK_logo.svg',
  'Trabzonspor': 'https://en.wikipedia.org/wiki/Special:FilePath/Trabzonspor_logo.svg',
  'Olympiacos': 'https://en.wikipedia.org/wiki/Special:FilePath/Olympiacos_FC_logo.svg',
  'PAOK': 'https://en.wikipedia.org/wiki/Special:FilePath/PAOK_FC_logo.svg',
  'Jagiellonia Białystok': 'https://en.wikipedia.org/wiki/Special:FilePath/Jagiellonia_Białystok_logo.svg',
  'Legia Warsaw': 'https://en.wikipedia.org/wiki/Special:FilePath/Legia_Warszawa_logo.svg',
  'Rakow Czestochowa': 'https://en.wikipedia.org/wiki/Special:FilePath/Rakow_Czestochowa_logo.svg',
  'Slavia Prague': 'https://en.wikipedia.org/wiki/Special:FilePath/SK_Slavia_Praha_logo.svg',
  'Celje': 'https://en.wikipedia.org/wiki/Special:FilePath/NK_Celje_logo.png',
  'Crvena zvezda': 'https://en.wikipedia.org/wiki/Special:FilePath/FK_Crvena_zvezda_logo.svg',
  'Dinamo': 'https://en.wikipedia.org/wiki/Special:FilePath/GNK_Dinamo_Zagreb_logo.svg',
  'Ferencvaros': 'https://en.wikipedia.org/wiki/Special:FilePath/Ferencvarosi_TC_logo.svg',
  'Rapid București': 'https://en.wikipedia.org/wiki/Special:FilePath/FC_Rapid_Bucuresti_logo.svg',
  'Red Bull Salzburg': 'https://en.wikipedia.org/wiki/Special:FilePath/FC_Red_Bull_Salzburg_logo.svg',
  'Žalgiris Vilnius': 'https://en.wikipedia.org/wiki/Special:FilePath/FK_Zalgiris_logo.svg',

  // ── Elsewhere ──────────────────────────────────────────────────────
  'Astana': 'https://en.wikipedia.org/wiki/Special:FilePath/FC_Astana_logo.svg',
  'Dinamo Minsk': 'https://en.wikipedia.org/wiki/Special:FilePath/FC_Dinamo_Minsk_logo.svg',
  'KI': 'https://en.wikipedia.org/wiki/Special:FilePath/KÍ_Klaksvík_logo.svg',
  'KuPS': 'https://en.wikipedia.org/wiki/Special:FilePath/KuPS_logo.svg',
  'Floriana': 'https://en.wikipedia.org/wiki/Special:FilePath/Floriana_FC_logo.png',
};
