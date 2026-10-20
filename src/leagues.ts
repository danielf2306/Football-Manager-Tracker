/* ──────────────────────────────────────────────────────────────────────────
   Single source of truth for competition / league data.

   Both src/App.tsx (frontend) and server.ts (backend OCR) import from this
   module so the canonical, globally-unique competition names stay in sync
   with the club rosters seeded in src/db.ts (KNOWN_CLUBS_SEED).

   The `competition` string is effectively a primary key (used in
   matches.competition, seasons.league_name, LEAGUE_FORMATS keys, themes).
   It MUST be unique per league across the whole world.
   ────────────────────────────────────────────────────────────────────── */

// Country → teams mapping for season creation flow
export type CountryEntry = {
  flag: string;
  teams: string[];
  localCompetitions: string[];
  leagues: Record<string, string[]>;
  cups: string[];
  superCups: string[];
};

export function makeCountry(opts: { flag: string; leagues: Record<string, string[]>; cups: string[]; superCups?: string[] }): CountryEntry {
  const { flag, leagues, cups, superCups = [] } = opts;
  const teams = Array.from(new Set(Object.values(leagues).flat()));
  const localCompetitions = [...Object.keys(leagues), ...cups, ...superCups];
  return { flag, teams, localCompetitions, leagues, cups, superCups };
}

// NOTE: within a country, list leagues TOP TIER FIRST. The promotion /
// relegation neighbour lookups in App.tsx rely on this tier ordering.
export const COUNTRIES: Record<string, CountryEntry> = {
  'Israel': makeCountry({
    flag: '🇮🇱',
    leagues: {
      "Ligat Ha'Al": ['Maccabi Haifa', 'Maccabi Tel Aviv', 'Hapoel Tel Aviv', 'Hapoel Beer Sheva', 'Beitar Jerusalem', 'Maccabi Petah Tikva', 'Maccabi Netanya', 'Ironi Kiryat Shmona', 'Hapoel Petah Tikva', 'Hapoel Haifa', 'Bnei Sakhnin', 'Hapoel Ramat Gan', 'Hapoel Jerusalem', 'Ironi Tiberias'],
      'Liga Leumit': ['Bnei Yehuda', 'Hapoel Rishon LeZion', 'Hapoel Afula', "Hapoel Ra'anana", 'Hapoel Kfar Shalem', 'FC Ashdod', "Ironi Modi'in", 'Maccabi Kiryat Gat', 'MS Kiryat Yam', 'MS Kafr Qasim', 'Maccabi Herzliya', 'Maccabi Ahi Nazareth', 'Maccabi Bnei Reineh', 'Hapoel Kfar Saba', 'Maccabi Jaffa', 'Hapoel Acre'],
    },
    cups: ['State Cup', 'Toto Cup'],
    superCups: ['Super Cup'],
  }),
  'England': makeCountry({
    flag: '🏴󠁧󠁢󠁥󠁮󠁧󠁿',
    leagues: {
      'Premier League': ['Arsenal', 'Aston Villa', 'Bournemouth', 'Brentford', 'Brighton', 'Chelsea', 'Coventry City', 'Crystal Palace', 'Everton', 'Fulham', 'Hull City', 'Ipswich Town', 'Leeds United', 'Liverpool', 'Manchester City', 'Manchester United', 'Newcastle United', 'Nottingham Forest', 'Sunderland', 'Tottenham'],
      'EFL Championship': ['Birmingham City', 'Blackburn Rovers', 'Bolton Wanderers', 'Bristol City', 'Burnley', 'Cardiff City', 'Charlton Athletic', 'Derby County', 'Lincoln City', 'Middlesbrough', 'Millwall', 'Norwich City', 'Portsmouth', 'Preston North End', 'Queens Park Rangers', 'Sheffield United', 'Southampton', 'Stoke City', 'Swansea City', 'Watford', 'West Bromwich Albion', 'West Ham', 'Wolverhampton', 'Wrexham'],
      'League One': ['AFC Wimbledon', 'Barnsley', 'Blackpool', 'Bradford City', 'Burton Albion', 'Doncaster Rovers', 'Huddersfield Town', 'Leicester City', 'Leyton Orient', 'Luton Town', 'Mansfield Town', 'Oxford United', 'Peterborough United', 'Plymouth Argyle', 'Reading', 'Sheffield Wednesday', 'Stevenage', 'Stockport County', 'Wigan Athletic', 'Wycombe Wanderers'],
    },
    cups: ['FA Cup', 'EFL Cup'],
    superCups: ['Community Shield'],
  }),
  'Spain': makeCountry({
    flag: '🇪🇸',
    leagues: {
      'La Liga': ['Real Madrid', 'Barcelona', 'Atletico Madrid', 'Sevilla', 'Real Sociedad', 'Real Betis', 'Valencia', 'Athletic Bilbao', 'Villarreal', 'Celta Vigo', 'Espanyol', 'Getafe', 'Osasuna', 'Rayo Vallecano', 'Deportivo Alaves', 'Levante', 'Elche', 'Racing Santander', 'Deportivo La Coruna', 'Malaga'],
      'La Liga 2': ['Albacete', 'Almeria', 'Andorra', 'Burgos', 'Cadiz', 'Castellon', 'Ceuta', 'Cordoba', 'Eibar', 'Granada', 'Las Palmas', 'Leganes', 'Real Valladolid', 'Sporting Gijon', 'Real Oviedo', 'Girona', 'Mallorca', 'Tenerife', 'Eldense'],
    },
    cups: ['Copa del Rey'],
    superCups: ['Supercopa de España'],
  }),
  'Germany': makeCountry({
    flag: '🇩🇪',
    leagues: {
      'Bundesliga': ['Bayern Munich', 'Borussia Dortmund', 'RB Leipzig', 'Bayer Leverkusen', 'Eintracht Frankfurt', 'VfB Stuttgart', 'Borussia Monchengladbach', 'Werder Bremen', 'Hoffenheim', 'Mainz', 'Freiburg', 'Augsburg', 'Union Berlin', '1. FC Koln', 'Hamburger SV', 'Schalke 04', 'Elversberg', 'Paderborn 07'],
      '2. Bundesliga': ['1. FC Kaiserslautern', '1. FC Magdeburg', '1. FC Nurnberg', 'Arminia Bielefeld', 'Bochum', 'Darmstadt 98', 'Dynamo Dresden', 'Eintracht Braunschweig', 'Greuther Furth', 'Hannover 96', 'Hertha BSC', 'Holstein Kiel', 'Karlsruher SC', 'Wolfsburg', 'Heidenheim', 'St. Pauli', 'VfL Osnabruck', 'Energie Cottbus'],
      '3. Liga': ['Alemannia Aachen', 'FC Ingolstadt', 'FC Saarbrucken', 'Hansa Rostock', 'Jahn Regensburg', 'MSV Duisburg', 'Rot-Weiss Essen', 'SC Verl', 'SpVgg Unterhaching', 'TSV 1860 Munich', 'Viktoria Koln', 'VfB Stuttgart II', 'Waldhof Mannheim', 'Wehen Wiesbaden', 'Borussia Dortmund II', 'Fortuna Dusseldorf', 'Preussen Munster', 'Fortuna Koln', 'SV Meppen', 'Sonnenhof Grossaspach', 'Wurzburger Kickers'],
    },
    cups: ['DFB-Pokal'],
    superCups: ['DFL-Supercup'],
  }),
  'Italy': makeCountry({
    flag: '🇮🇹',
    leagues: {
      'Serie A': ['Juventus', 'AC Milan', 'Inter Milan', 'Napoli', 'Roma', 'Lazio', 'Atalanta', 'Fiorentina', 'Bologna', 'Cagliari', 'Como', 'Genoa', 'Lecce', 'Parma', 'Sassuolo', 'Torino', 'Udinese', 'Venezia', 'Frosinone', 'Monza'],
      'Serie B': ['Avellino', 'Carrarese', 'Catanzaro', 'Cesena', 'Empoli', 'Entella', 'Juve Stabia', 'Mantova', 'Modena', 'Padova', 'Palermo', 'Sampdoria', 'Sudtirol', 'Cremonese', 'Hellas Verona', 'Pisa', 'Vicenza', 'Arezzo', 'Benevento', 'Ascoli'],
    },
    cups: ['Coppa Italia'],
    superCups: ['Supercoppa Italiana'],
  }),
  'France': makeCountry({
    flag: '🇫🇷',
    leagues: {
      'Ligue 1': ['Paris Saint-Germain', 'Marseille', 'Lyon', 'Monaco', 'Lille', 'Lens', 'Nice', 'Strasbourg', 'Brest', 'Rennes', 'Toulouse', 'Auxerre', 'Angers', 'Le Havre', 'Lorient', 'Paris FC', 'Troyes', 'Le Mans'],
      'Ligue 2': ['Annecy', 'Boulogne', 'Clermont', 'Dunkerque', 'Grenoble', 'Guingamp', 'Laval', 'Montpellier', 'Nancy', 'Pau', 'Red Star', 'Reims', 'Rodez', 'Saint-Etienne', 'Metz', 'Nantes', 'Dijon', 'Sochaux'],
      'Championnat National': ['Aubagne', 'Avranches', 'Bourg-en-Bresse', 'Concarneau', 'Marignane Gignac', 'Martigues', 'Nimes', 'Orleans', 'Paris 13 Atletico', 'Quevilly-Rouen', 'Rouen', 'Valenciennes', 'Versailles', 'Villefranche', 'Bastia', 'Amiens'],
    },
    cups: ['Coupe de France'],
    superCups: ['Trophée des Champions'],
  }),
  'Portugal': makeCountry({
    flag: '🇵🇹',
    leagues: {
      'Liga Portugal': ['Benfica', 'Porto', 'Sporting CP', 'Braga', 'Vitoria Guimaraes', 'Gil Vicente', 'Boavista', 'Famalicao', 'Casa Pia', 'Moreirense', 'Arouca', 'Estoril', 'Rio Ave', 'Estrela Amadora', 'Nacional', 'Santa Clara', 'Maritimo', 'Academico de Viseu'],
      'Liga Portugal 2': ['Benfica B', 'Chaves', 'Farense', 'Feirense', 'Felgueiras', 'Leixoes', 'Lusitania Lourosa', 'Oliveirense', 'Pacos de Ferreira', 'Penafiel', 'Portimonense', 'Porto B', 'Sporting CP B', 'Torreense', 'Uniao de Leiria', 'Vizela', 'AVS', 'Tondela', 'Amarante', 'Academica'],
    },
    cups: ['Taça de Portugal'],
    superCups: ['Supertaça'],
  }),
  'Netherlands': makeCountry({
    flag: '🇳🇱',
    leagues: { 'Eredivisie': ['Ajax', 'AZ Alkmaar', 'Feyenoord', 'PSV', 'FC Twente', 'FC Utrecht', 'Sparta Rotterdam', 'Go Ahead Eagles', 'Heerenveen', 'NEC Nijmegen', 'PEC Zwolle', 'Fortuna Sittard', 'RKC Waalwijk', 'Willem II', 'Almere City', 'Groningen', 'ADO Den Haag', 'Cambuur'] },
    cups: ['KNVB Cup'],
    superCups: ['Johan Cruyff Shield'],
  }),
  'Scotland': makeCountry({
    flag: '🏴󠁧󠁢󠁳󠁣󠁴󠁿',
    leagues: { 'Scottish Premiership': ['Celtic', 'Rangers', 'Aberdeen', 'Hearts', 'Hibernian', 'Dundee United', 'Kilmarnock', 'Motherwell', 'St Mirren', 'Ross County', 'Dundee', 'St Johnstone'] }, // 26/27: ↓ Livingston, ↑ Dundee United (already present in seed)
    cups: ['Scottish Cup', 'Scottish League Cup'],
  }),
  'Turkey': makeCountry({
    flag: '🇹🇷',
    leagues: { 'Süper Lig': ['Galatasaray', 'Fenerbahce', 'Besiktas', 'Trabzonspor', 'Istanbul Basaksehir', 'Adana Demirspor', 'Konyaspor', 'Alanyaspor', 'Sivasspor', 'Kasimpasa', 'Hatayspor', 'Gaziantep', 'Rizespor', 'Samsunspor', 'Pendikspor', 'Erzurumspor', 'Amed SK', 'Corum FK'] },
    cups: ['Turkish Cup'],
    superCups: ['Turkish Super Cup'],
  }),
  'Argentina': makeCountry({
    flag: '🇦🇷',
    leagues: { 'Liga Profesional': ['Aldosivi', 'Argentinos Juniors', 'Atletico Tucuman', 'Banfield', 'Barracas Central', 'Belgrano', 'Boca Juniors', 'Central Cordoba (SdE)', 'Defensa y Justicia', 'Deportivo Riestra', 'Estudiantes (LP)', 'Estudiantes (RC)', 'Gimnasia y Esgrima (LP)', 'Gimnasia y Esgrima (M)', 'Huracan', 'Independiente', 'Independiente Rivadavia', 'Instituto', 'Lanus', "Newell's Old Boys", 'Platense', 'Racing (Argentina)', 'River Plate', 'Rosario Central', 'San Lorenzo', 'Sarmiento (J)', 'Talleres (C)', 'Tigre', 'Union', 'Velez Sarsfield'] },
    cups: ['Copa Argentina'],
    superCups: ['Trofeo de Campeones'],
  }),
  'Brazil': makeCountry({
    flag: '🇧🇷',
    leagues: { 'Brasileirão': ['Athletico Paranaense', 'Atletico Mineiro', 'Bahia', 'Botafogo', 'Chapecoense', 'Corinthians', 'Coritiba', 'Cruzeiro', 'Flamengo', 'Fluminense', 'Gremio', 'Internacional', 'Mirassol', 'Palmeiras', 'Red Bull Bragantino', 'Remo', 'Santos', 'Sao Paulo', 'Vasco da Gama', 'Vitoria'] },
    cups: ['Copa do Brasil'],
    superCups: ['Supercopa do Brasil'],
  }),

  /* ── Additional countries (full infrastructure derived from db.ts seeds) ── */
  'Belgium': makeCountry({
    flag: '🇧🇪',
    leagues: { 'Belgian Pro League': ['Club Brugge', 'Anderlecht', 'Genk', 'Royal Antwerp', 'Gent', 'Union Saint-Gilloise', 'Standard Liege', 'Cercle Brugge', 'Mechelen', 'Westerlo', 'Charleroi', 'OH Leuven', 'Sint-Truiden', 'Eupen', 'RWDM', 'SK Beveren', 'Kortrijk', 'Lommel SK'] },
    cups: ['Belgian Cup'],
    superCups: ['Belgian Super Cup'],
  }),
  'Austria': makeCountry({
    flag: '🇦🇹',
    leagues: { 'Austrian Bundesliga': ['Austria Wien', 'Rapid Wien', 'Red Bull Salzburg', 'Sturm Graz', 'Wolfsberger AC', 'Austria Lustenau'] },
    cups: ['Austrian Cup'],
  }),
  'Switzerland': makeCountry({
    flag: '🇨🇭',
    leagues: {
      'Swiss Super League': ['Basel', 'Lausanne-Sport', 'Lugano', 'Servette', 'Young Boys', 'Vaduz'],
      'Swiss Challenge League': ['Winterthur'],
    },
    cups: ['Swiss Cup'],
  }),
  'Czechia': makeCountry({
    flag: '🇨🇿',
    leagues: { 'Czech First League': ['Banik Ostrava', 'Sigma Olomouc', 'Slavia Prague', 'Sparta Prague', 'Viktoria Plzen', 'Zbrojovka Brno'] },
    cups: ['Czech Cup'],
  }),
  'Greece': makeCountry({
    flag: '🇬🇷',
    leagues: { 'Super League Greece': ['AEK Athens', 'Aris', 'Olympiacos', 'Panathinaikos', 'PAOK', 'Iraklis', 'Kalamata'] },
    cups: ['Greek Cup'],
  }),
  'Ukraine': makeCountry({
    flag: '🇺🇦',
    leagues: { 'Ukrainian Premier League': ['Dynamo Kyiv', 'Polissya Zhytomyr', 'Shakhtar Donetsk', 'Bukovyna Chernivtsi', 'Chornomorets Odesa'] },
    cups: ['Ukrainian Cup'],
  }),
  'Denmark': makeCountry({
    flag: '🇩🇰',
    leagues: { 'Danish Superliga': ['Brondby', 'Copenhagen', 'Midtjylland', 'Silkeborg', 'Lyngby'] },
    cups: ['Danish Cup'],
  }),
  'Norway': makeCountry({
    flag: '🇳🇴',
    leagues: { 'Eliteserien': ['Bodo/Glimt', 'Brann', 'Fredrikstad', 'Rosenborg', 'Viking', 'Lillestrøm', 'Start', 'Aalesund'] },
    cups: ['Norwegian Cup'],
  }),
  'Sweden': makeCountry({
    flag: '🇸🇪',
    leagues: { 'Allsvenskan': ['AIK', 'BK Hacken', 'Hammarby IF', 'Malmo FF', 'Västerås SK', 'Kalmar FF', 'Örgryte IS'] },
    cups: ['Svenska Cupen'],
  }),
  'Poland': makeCountry({
    flag: '🇵🇱',
    leagues: { 'Ekstraklasa': ['Jagiellonia Bialystok', 'Lech Poznan', 'Legia Warsaw', 'Rakow Czestochowa', 'Wisła Kraków', 'Śląsk Wrocław', 'Wieczysta Kraków'] },
    cups: ['Polish Cup'],
  }),
  'Croatia': makeCountry({
    flag: '🇭🇷',
    leagues: { 'HNL': ['Dinamo Zagreb', 'Hajduk Split', 'Rijeka', 'Varazdin', 'Rudeš'] },
    cups: ['Croatian Cup'],
  }),
  'Serbia': makeCountry({
    flag: '🇷🇸',
    leagues: { 'Serbian SuperLiga': ['Novi Pazar', 'Partizan', 'Radnicki 1923', 'Red Star Belgrade', 'Zemun', 'Mačva'] },
    cups: ['Serbian Cup'],
  }),
  'Romania': makeCountry({
    flag: '🇷🇴',
    leagues: { 'Liga I': ['CFR Cluj', 'FCSB', 'Universitatea Cluj', 'Universitatea Craiova', 'Corvinul Hunedoara', 'Sepsi OSK'] },
    cups: ['Romanian Cup'],
  }),
  'Hungary': makeCountry({
    flag: '🇭🇺',
    leagues: { 'Nemzeti Bajnoksag I': ['Ferencvaros', 'Gyori ETO', 'Paks', 'Puskas Akademia', 'Vasas', 'Kispest-Honvéd'] },
    cups: ['Magyar Kupa'],
  }),
  'Cyprus': makeCountry({
    flag: '🇨🇾',
    leagues: { 'Cypriot First Division': ['AEK Larnaca', 'Aris Limassol', 'Omonia', 'Pafos', 'Nea Salamina', 'Karmiotissa', 'Omonia 29M'] },
    cups: ['Cypriot Cup'],
  }),
  'Bulgaria': makeCountry({
    flag: '🇧🇬',
    leagues: { 'First Professional League': ['Arda', 'Cherno More', 'Levski Sofia', 'Ludogorets Razgrad', 'Dunav Ruse'] },
    cups: ['Bulgarian Cup'],
  }),
  'Slovakia': makeCountry({
    flag: '🇸🇰',
    leagues: { 'Slovak First League': ['Kosice', 'Slovan Bratislava', 'Spartak Trnava', 'Zilina', 'Dukla Banská Bystrica'] },
    cups: ['Slovak Cup'],
  }),
  'Slovenia': makeCountry({
    flag: '🇸🇮',
    leagues: { 'PrvaLiga': ['Celje', 'Koper', 'Maribor', 'Olimpija Ljubljana', 'Brinje Grosuplje'] },
    cups: ['Slovenian Cup'],
  }),
  'Azerbaijan': makeCountry({
    flag: '🇦🇿',
    leagues: { 'Azerbaijan Premier League': ['Araz-Naxcivan', 'Qarabag', 'Sabah', 'Zira'] },
    cups: ['Azerbaijan Cup'],
  }),
  'Kazakhstan': makeCountry({
    flag: '🇰🇿',
    leagues: { 'Kazakhstan Premier League': ['Aktobe', 'Astana', 'Kairat', 'Ordabasy'] },
    cups: ['Kazakhstan Cup'],
  }),
  'Moldova': makeCountry({
    flag: '🇲🇩',
    leagues: { 'Moldovan Super Liga': ['Milsami Orhei', 'Petrocub Hincesti', 'Sheriff Tiraspol', 'Zimbru Chisinau'] },
    cups: ['Moldovan Cup'],
  }),
  'Latvia': makeCountry({
    flag: '🇱🇻',
    leagues: { 'Latvian Higher League': ['Auda', 'Daugavpils', 'RFS', 'Riga', 'Ogre United'] },
    cups: ['Latvian Cup'],
  }),
  'Lithuania': makeCountry({
    flag: '🇱🇹',
    leagues: { 'A Lyga': ['Banga', 'Hegelmann', 'Kauno Zalgiris', 'Zalgiris', 'TransINVEST'] },
    cups: ['Lithuanian Cup'],
  }),
  'Estonia': makeCountry({
    flag: '🇪🇪',
    leagues: { 'Meistriliiga': ['FCI Levadia', 'Flora', 'Nomme Kalju', 'Paide Linnameeskond', 'Nõmme United'] },
    cups: ['Estonian Cup'],
  }),
  'Finland': makeCountry({
    flag: '🇫🇮',
    leagues: { 'Veikkausliiga': ['HJK', 'Ilves', 'KuPS', 'SJK', 'FC Lahti', 'TPS'] },
    cups: ['Finnish Cup'],
  }),
  'Armenia': makeCountry({
    flag: '🇦🇲',
    leagues: { 'Armenian Premier League': ['Ararat-Armenia', 'Noah', 'Pyunik', 'Urartu'] },
    cups: ['Armenian Cup'],
  }),
  'Georgia': makeCountry({
    flag: '🇬🇪',
    leagues: { 'Erovnuli Liga': ['Dila Gori', 'Iberia 1999', 'Spaeri', 'Torpedo Kutaisi', 'Rustavi', 'Meshakhte'] },
    cups: ['Georgian Cup'],
  }),
  'Belarus': makeCountry({
    flag: '🇧🇾',
    leagues: { 'Belarusian Premier League': ['Dinamo Minsk', 'Dynamo Brest', 'Neman Grodno', 'Torpedo-BelAZ Zhodino', 'Baranovichi', 'Dnepr Mogilev', 'Belshina Bobruisk'] },
    cups: ['Belarusian Cup'],
  }),
  'Kosovo': makeCountry({
    flag: '🇽🇰',
    leagues: { 'Football Superleague of Kosovo': ['Ballkani', 'Drita', 'Malisheva', 'Prishtina'] },
    cups: ['Kosovar Cup'],
  }),
  'Iceland': makeCountry({
    flag: '🇮🇸',
    leagues: { 'Besta deild karla': ['Breidablik', 'KA', 'Valur', 'Vikingur Reykjavik', 'Þór Akureyri', 'Keflavík'] },
    cups: ['Icelandic Cup'],
  }),
  'Northern Ireland': makeCountry({
    flag: '🇬🇧',
    leagues: { 'NIFL Premiership': ['Cliftonville', 'Dungannon Swifts', 'Larne', 'Linfield', 'Limavady United'] },
    cups: ['Irish Cup'],
  }),
  'Wales': makeCountry({
    flag: '🏴󠁧󠁢󠁷󠁬󠁳󠁿',
    leagues: { 'Cymru Premier': ['Haverfordwest County', 'Penybont', 'The New Saints', 'Airbus UK Broughton', 'Ammanford', 'Cambrian United', 'Holywell Town', 'Llandudno', 'Trefelin BGC'] },
    cups: ['Welsh Cup'],
  }),
  'Republic of Ireland': makeCountry({
    flag: '🇮🇪',
    leagues: { 'League of Ireland Premier Division': ['Shamrock Rovers', 'Shelbourne', "St Patrick's Athletic", 'Dundalk'] },
    cups: ['FAI Cup'],
  }),
  'Luxembourg': makeCountry({
    flag: '🇱🇺',
    leagues: { 'Luxembourg National Division': ['Differdange 03', 'F91 Dudelange', 'Racing Union', 'UNA Strassen'] },
    cups: ['Luxembourg Cup'],
  }),
  'Malta': makeCountry({
    flag: '🇲🇹',
    leagues: { 'Maltese Premier League': ['Birkirkara', 'Floriana', 'Hamrun Spartans', 'Hibernians', 'Balzan', "Birżebbuġa St. Peter's"] },
    cups: ['Maltese Cup'],
  }),
  'Albania': makeCountry({
    flag: '🇦🇱',
    leagues: { 'Kategoria Superiore': ['Dinamo City', 'Egnatia', 'Partizani', 'Vllaznia', 'Laçi', 'Skënderbeu'] },
    cups: ['Albanian Cup'],
  }),
  'North Macedonia': makeCountry({
    flag: '🇲🇰',
    leagues: { 'Macedonian First League': ['Shkendija', 'Sileks', 'Vardar', 'Bregalnica Štip', 'Skopje', 'Kumanovo', 'Bashkimi', 'Shkëndija Haraçinë'] },
    cups: ['Macedonian Cup'],
  }),
  'Montenegro': makeCountry({
    flag: '🇲🇪',
    leagues: { 'Montenegrin First League': ['Buducnost Podgorica', 'Decic', 'Sutjeska'] },
    cups: ['Montenegrin Cup'],
  }),
  'Bosnia and Herzegovina': makeCountry({
    flag: '🇧🇦',
    leagues: { 'Premier League of Bosnia and Herzegovina': ['Borac Banja Luka', 'Sarajevo', 'Zeljeznicar', 'Zrinjski Mostar', 'Čelik Zenica', 'BSK Banja Luka'] },
    cups: ['Bosnian Cup'],
  }),
  'Faroe Islands': makeCountry({
    flag: '🇫🇴',
    leagues: { 'Betri deildin': ['HB', 'KI', 'NSI', 'Vikingur Gota', 'Skála ÍF', 'AB Argir'] },
    cups: ['Faroese Cup'],
  }),
  'Andorra': makeCountry({
    flag: '🇦🇩',
    leagues: { 'Primera Divisio': ["Atletic Club d'Escaldes", 'FC Santa Coloma', "Inter Club d'Escaldes"] },
    cups: ['Andorran Cup'],
  }),
  'San Marino': makeCountry({
    flag: '🇸🇲',
    leagues: { 'Campionato Sammarinese': ['La Fiorita', 'Tre Fiori', 'Virtus'] },
    cups: ['San Marino Cup'],
  }),
  'Gibraltar': makeCountry({
    flag: '🇬🇮',
    leagues: { 'Gibraltar Football League': ['Lincoln Red Imps', 'Magpies', "St Joseph's"] },
    cups: ['Gibraltar Cup'],
  }),
  'Liechtenstein': makeCountry({
    flag: '🇱🇮',
    leagues: { 'Liechtenstein Cup League': ['Vaduz'] },
    cups: ['Liechtenstein Cup'],
  }),

  /* ── Rest of world ── */
  'Saudi Arabia': makeCountry({
    flag: '🇸🇦',
    leagues: { 'Saudi Pro League': ['Al-Ahli', 'Al-Ettifaq', 'Al-Fateh', 'Al-Fayha', 'Al-Hazem', 'Al-Hilal', 'Al-Ittihad', 'Al-Khaleej', 'Al-Kholood', 'Al-Nassr', 'Al-Qadsiah', 'Al-Riyadh', 'Al-Shabab', 'Al-Taawoun', 'Neom', 'Abha', 'Al-Faisaly', 'Al-Diriyah'] },
    cups: ["King's Cup"],
    superCups: ['Saudi Super Cup'],
  }),
  'Japan': makeCountry({
    flag: '🇯🇵',
    leagues: {
      'J1 League': ['Avispa Fukuoka', 'Cerezo Osaka', 'Fagiano Okayama', 'FC Tokyo', 'Gamba Osaka', 'JEF United Chiba', 'Kashima Antlers', 'Kashiwa Reysol', 'Kawasaki Frontale', 'Kyoto Sanga', 'Machida Zelvia', 'Mito HollyHock', 'Nagoya Grampus', 'Sanfrecce Hiroshima', 'Shimizu S-Pulse', 'Tokyo Verdy', 'Urawa Red Diamonds', 'V-Varen Nagasaki', 'Vissel Kobe', 'Yokohama F. Marinos'],
      'J2 League': ['Albirex Niigata', 'Blaublitz Akita', 'FC Imabari', 'Fujieda MYFC', 'Hokkaido Consadole Sapporo', 'Iwaki FC', 'Jubilo Iwata', 'Kataller Toyama', 'Montedio Yamagata', 'Oita Trinita', 'Omiya Ardija', 'Sagan Tosu', 'Shonan Bellmare', 'Tegevajaro Miyazaki', 'Tochigi City', 'Tokushima Vortis', 'Vanraure Hachinohe', 'Vegalta Sendai', 'Ventforet Kofu', 'Yokohama FC'],
    },
    cups: ["Emperor's Cup"],
    superCups: ['Japanese Super Cup'],
  }),
  'USA': makeCountry({
    flag: '🇺🇸',
    leagues: { 'Major League Soccer': ['Atlanta United FC', 'Austin FC', 'Charlotte FC', 'Chicago Fire FC', 'Colorado Rapids', 'Columbus Crew', 'D.C. United', 'FC Cincinnati', 'FC Dallas', 'Houston Dynamo FC', 'Inter Miami CF', 'LA Galaxy', 'Los Angeles FC', 'Minnesota United FC', 'Nashville SC', 'New England Revolution', 'New York City FC', 'New York Red Bulls', 'Orlando City SC', 'Philadelphia Union', 'Portland Timbers', 'Real Salt Lake', 'San Diego FC', 'San Jose Earthquakes', 'Seattle Sounders FC', 'Sporting Kansas City', 'St. Louis City SC', 'CF Montreal', 'Toronto FC', 'Vancouver Whitecaps'] },
    cups: ['US Open Cup'],
  }),
  'Colombia': makeCountry({
    flag: '🇨🇴',
    leagues: { 'Primera A': ['Aguilas Doradas', 'Alianza FC', 'America de Cali', 'Atletico Bucaramanga', 'Atletico Nacional', 'Boyaca Chico', 'Cucuta Deportivo', 'Deportes Tolima', 'Deportivo Cali', 'Deportivo Pasto', 'Deportivo Pereira', 'Fortaleza CEIF', 'Independiente Medellin', 'Independiente Santa Fe', 'Internacional de Bogota', 'Jaguares de Cordoba', 'Junior', 'Llaneros', 'Millonarios', 'Once Caldas'] },
    cups: ['Copa Colombia'],
  }),
  'Chile': makeCountry({
    flag: '🇨🇱',
    leagues: { 'Primera División (Chile)': ['Audax Italiano', 'Cobresal', 'Colo-Colo', 'Coquimbo Unido', 'Deportes Concepcion', 'Deportes La Serena', 'Deportes Limache', 'Everton de Viña del Mar', 'Huachipato', 'Nublense', "O'Higgins", 'Palestino', 'Union La Calera', 'Universidad Catolica (Chile)', 'Universidad de Chile', 'Universidad de Concepcion'] },
    cups: ['Copa Chile'],
  }),
  'Uruguay': makeCountry({
    flag: '🇺🇾',
    leagues: { 'Primera División (Uruguay)': ['Albion', 'Boston River', 'Central Espanol', 'Cerro', 'Cerro Largo', 'Danubio', 'Defensor Sporting', 'Deportivo Maldonado', 'Juventud', 'Liverpool (Uruguay)', 'Montevideo City Torque', 'Montevideo Wanderers', 'Nacional (Uruguay)', 'Penarol', 'Progreso', 'Racing (Uruguay)'] },
    cups: ['Copa Uruguay'],
  }),
  'Ecuador': makeCountry({
    flag: '🇪🇨',
    leagues: { 'LigaPro': ['Aucas', 'Barcelona SC', 'Delfin', 'Deportivo Cuenca', 'Emelec', 'Guayaquil City', 'Independiente del Valle', 'LDU Quito', 'Leones', 'Leones del Norte', 'Libertad (Ecuador)', 'Macara', 'Manta', 'Mushuc Runa', 'Orense', 'Tecnico Universitario', 'Universidad Catolica (Ecuador)'] },
    cups: ['Copa Ecuador'],
  }),
  'Paraguay': makeCountry({
    flag: '🇵🇾',
    leagues: { 'División Profesional (Paraguay)': ['2 de Mayo', 'Cerro Porteno', 'Guarani', 'Libertad (Paraguay)', 'Nacional (Paraguay)', 'Olimpia', 'Recoleta', 'Rubio Nu', 'Sportivo Ameliano', 'Sportivo Luqueno', 'Sportivo San Lorenzo', 'Sportivo Trinidense'] },
    cups: ['Copa Paraguay'],
  }),
  'Peru': makeCountry({
    flag: '🇵🇪',
    leagues: { 'Liga 1': ['ADT', 'Alianza Atletico', 'Alianza Lima', 'Atletico Grau', 'Cajamarca', 'Cienciano', 'Comerciantes Unidos', 'Cusco', 'Deportivo Garcilaso', 'Deportivo Moquegua', 'Juan Pablo II College', 'Los Chankas', 'Melgar', 'Sport Boys', 'Sport Huancayo', 'Sporting Cristal', 'Universitario', 'UTC'] },
    cups: ['Copa Peru'],
  }),
};

export function detectTeamLeague(country: string | undefined, team: string): string | null {
  if (!country) return null;
  const c = COUNTRIES[country];
  if (!c?.leagues) return null;
  for (const [league, teams] of Object.entries(c.leagues)) {
    if (teams.includes(team)) return league;
  }
  return null;
}

export const EUROPEAN_COMPETITIONS = ['Champions League', 'CL Qualifiers', 'Europa League', 'EL Qualifiers', 'Conference League', 'ECL Qualifiers', 'UEFA Super Cup'];

/* ──────────────────────────────────────────────────────────────────────────
   League formats — drives the League Table section. Defines total team
   count, playoff-split behaviour (e.g. Ligat Ha'Al), and per-position
   default qualification labels. User-defined rules override defaults.
   ────────────────────────────────────────────────────────────────────── */
export type LeagueFormat = {
  league: string;       // matches COUNTRIES[country].leagues key (and matches[i].competition)
  country: string;
  tier: 1 | 2 | 3;
  totalTeams: number;
  totalMatches: number; // matches each team plays in a full league season
  playoffSplit?: {
    triggerAfterMatches: number;  // when any team has played >= this, split
    topSize: number;
    bottomSize: number;
    topLabel: string;
    bottomLabel: string;
    topAccent: 'emerald' | 'amber';
    bottomAccent: 'rose' | 'orange';
    /** Matches the bottom group plays in total, when it differs from totalMatches. */
    bottomTotalMatches?: number;
  };
  milestones?: number[]; // override automatic milestones (e.g. Ligat Ha'Al uses phase boundaries)
  defaultRules: Record<number, string>;  // position → label
};

/** How many league matches a team plays this season. Known formats win
 *  (Ligat Ha'Al is 36, not the 26 a plain double round-robin of 14 gives);
 *  once a split league has split, a team below the top group plays the
 *  bottom group's total. Unknown leagues fall back to a double
 *  round-robin of the teams in the uploaded table. */
export function leagueSeasonLength(
  leagueName: string | null | undefined,
  teamsInTable: number,
  standing?: { position: number | null; played: number | null },
): number | null {
  const fmt = leagueName ? LEAGUE_FORMATS[leagueName] : undefined;
  if (fmt) {
    const split = fmt.playoffSplit;
    if (split?.bottomTotalMatches && standing?.position != null && standing.played != null
        && standing.played >= split.triggerAfterMatches && standing.position > split.topSize) {
      return split.bottomTotalMatches;
    }
    return fmt.totalMatches;
  }
  return teamsInTable > 1 ? (teamsInTable - 1) * 2 : null;
}

// Compute four upload checkpoints per league season:
// roughly the quarter / half / three-quarter / full marks of a season,
// unless the format declares an explicit milestones array (Ligat Ha'Al
// uses phase boundaries: 10 / 20 / 26 (end of regular) / 36 (end of
// playoff)).
export function milestonesForFormat(fmt: LeagueFormat): number[] {
  if (fmt.milestones && fmt.milestones.length > 0) return fmt.milestones;
  const t = fmt.totalMatches;
  return [Math.round(t / 4), Math.round(t / 2), Math.round((t * 3) / 4), t];
}

// Per-league defaults verified against the 2025/26 season structure.
// `totalTeams` is the league's current team count.
// `defaultRules` reflects the typical European allocation (UEFA coefficient
// ranking; bonus slots may shift year-to-year — the user can override per
// season). Top-5 leagues currently:
//   - England / Italy / Spain / Germany: 4 CL + 1 EL + 1 ECL
//   - France: 3 CL (2 direct + 1 Qualifier) + 1 EL + 1 ECL
// Promotion/relegation:
//   - Tier-1 top-5: 3 relegations (PL/La Liga/Serie A — 18-20), Bundesliga 17-18
//     direct + 16 playoff, Ligue 1 17-18 direct + 16 playoff.
//   - Tier-2 top-5: 2 direct promotions + 1-6 playoff teams; 3-4 relegations.
//   - Tier-3: 2 direct promotions + 1 playoff; 3-4 relegations.
export const LEAGUE_FORMATS: Record<string, LeagueFormat> = {
  // Israel gets 1 CL slot (champion enters CL Q1), 1 EL Qualifying slot (often
  // runner-up), and 1-2 ECL Qualifying slots (3rd / State Cup winner). Slots
  // shift season-to-season with the UEFA coefficient; the user can always
  // override per-season.
  "Ligat Ha'Al": {
    league: "Ligat Ha'Al", country: 'Israel', tier: 1, totalTeams: 14, totalMatches: 36,
    playoffSplit: { triggerAfterMatches: 26, topSize: 6, bottomSize: 8, topLabel: 'Championship Playoff (Top 6)', bottomLabel: 'Relegation Playoff (Bottom 8)', topAccent: 'emerald', bottomAccent: 'rose', bottomTotalMatches: 33 },
    milestones: [10, 20, 26, 36],
    defaultRules: { 1: 'Champion', 2: 'Europa League Qualifiers', 3: 'Conference League Qualifiers', 4: 'Conference League Qualifiers', 13: 'Relegation', 14: 'Relegation' },
  },
  'Liga Leumit': {
    league: 'Liga Leumit', country: 'Israel', tier: 2, totalTeams: 16, totalMatches: 30,
    defaultRules: { 1: 'Promotion', 2: 'Promotion', 3: 'Promotion Playoff', 15: 'Relegation', 16: 'Relegation' },
  },
  'Premier League': {
    league: 'Premier League', country: 'England', tier: 1, totalTeams: 20, totalMatches: 38,
    defaultRules: { 1: 'Champion', 2: 'Champions League Group Stage', 3: 'Champions League Group Stage', 4: 'Champions League Group Stage', 5: 'Europa League Group Stage', 6: 'Conference League Qualifiers', 18: 'Relegation', 19: 'Relegation', 20: 'Relegation' },
  },
  'EFL Championship': {
    league: 'EFL Championship', country: 'England', tier: 2, totalTeams: 24, totalMatches: 46,
    defaultRules: { 1: 'Promotion', 2: 'Promotion', 3: 'Promotion Playoff', 4: 'Promotion Playoff', 5: 'Promotion Playoff', 6: 'Promotion Playoff', 22: 'Relegation', 23: 'Relegation', 24: 'Relegation' },
  },
  'League One': {
    league: 'League One', country: 'England', tier: 3, totalTeams: 24, totalMatches: 46,
    defaultRules: { 1: 'Promotion', 2: 'Promotion', 3: 'Promotion Playoff', 4: 'Promotion Playoff', 5: 'Promotion Playoff', 6: 'Promotion Playoff', 21: 'Relegation', 22: 'Relegation', 23: 'Relegation', 24: 'Relegation' },
  },
  'La Liga': {
    league: 'La Liga', country: 'Spain', tier: 1, totalTeams: 20, totalMatches: 38,
    defaultRules: { 1: 'Champion', 2: 'Champions League Group Stage', 3: 'Champions League Group Stage', 4: 'Champions League Group Stage', 5: 'Europa League Group Stage', 6: 'Conference League Qualifiers', 18: 'Relegation', 19: 'Relegation', 20: 'Relegation' },
  },
  'La Liga 2': {
    league: 'La Liga 2', country: 'Spain', tier: 2, totalTeams: 22, totalMatches: 42,
    defaultRules: { 1: 'Promotion', 2: 'Promotion', 3: 'Promotion Playoff', 4: 'Promotion Playoff', 5: 'Promotion Playoff', 6: 'Promotion Playoff', 19: 'Relegation', 20: 'Relegation', 21: 'Relegation', 22: 'Relegation' },
  },
  'Bundesliga': {
    league: 'Bundesliga', country: 'Germany', tier: 1, totalTeams: 18, totalMatches: 34,
    defaultRules: { 1: 'Champion', 2: 'Champions League Group Stage', 3: 'Champions League Group Stage', 4: 'Champions League Group Stage', 5: 'Europa League Group Stage', 6: 'Conference League Qualifiers', 16: 'Relegation Playoff', 17: 'Relegation', 18: 'Relegation' },
  },
  '2. Bundesliga': {
    league: '2. Bundesliga', country: 'Germany', tier: 2, totalTeams: 18, totalMatches: 34,
    defaultRules: { 1: 'Promotion', 2: 'Promotion', 3: 'Promotion Playoff', 16: 'Relegation Playoff', 17: 'Relegation', 18: 'Relegation' },
  },
  '3. Liga': {
    league: '3. Liga', country: 'Germany', tier: 3, totalTeams: 20, totalMatches: 38,
    defaultRules: { 1: 'Promotion', 2: 'Promotion', 3: 'Promotion Playoff', 17: 'Relegation Playoff', 18: 'Relegation', 19: 'Relegation', 20: 'Relegation' },
  },
  'Serie A': {
    league: 'Serie A', country: 'Italy', tier: 1, totalTeams: 20, totalMatches: 38,
    defaultRules: { 1: 'Champion', 2: 'Champions League Group Stage', 3: 'Champions League Group Stage', 4: 'Champions League Group Stage', 5: 'Europa League Group Stage', 6: 'Conference League Qualifiers', 18: 'Relegation', 19: 'Relegation', 20: 'Relegation' },
  },
  'Serie B': {
    league: 'Serie B', country: 'Italy', tier: 2, totalTeams: 20, totalMatches: 38,
    defaultRules: { 1: 'Promotion', 2: 'Promotion', 3: 'Promotion Playoff', 4: 'Promotion Playoff', 5: 'Promotion Playoff', 6: 'Promotion Playoff', 7: 'Promotion Playoff', 8: 'Promotion Playoff', 18: 'Relegation Playoff', 19: 'Relegation', 20: 'Relegation' },
  },
  // 2025/26 France: 3 CL slots (1-2 direct + CL Qualifiers playoff), 1 EL,
  // 1 ECL (cup-winner cascade may shift the ECL slot). Top-tier coefficient
  // bonus seasons can shift this back to 4 CL slots; user can override.
  'Ligue 1': {
    league: 'Ligue 1', country: 'France', tier: 1, totalTeams: 18, totalMatches: 34,
    defaultRules: { 1: 'Champion', 2: 'Champions League Group Stage', 3: 'Champions League Qualifiers', 4: 'Europa League Group Stage', 5: 'Conference League Qualifiers', 16: 'Relegation Playoff', 17: 'Relegation', 18: 'Relegation' },
  },
  'Ligue 2': {
    league: 'Ligue 2', country: 'France', tier: 2, totalTeams: 18, totalMatches: 34,
    defaultRules: { 1: 'Promotion', 2: 'Promotion', 3: 'Promotion Playoff', 16: 'Relegation Playoff', 17: 'Relegation', 18: 'Relegation' },
  },
  'Championnat National': {
    league: 'Championnat National', country: 'France', tier: 3, totalTeams: 16, totalMatches: 30,
    defaultRules: { 1: 'Promotion', 2: 'Promotion', 3: 'Promotion Playoff', 14: 'Relegation', 15: 'Relegation', 16: 'Relegation' },
  },

  /* ──────────────────────────────────────────────────────────────────────
     Best-effort 2025/26 defaults for the additional leagues. Team counts are
     realistic; European allocations follow each nation's typical UEFA slots
     (small UEFA nations: champion → CL Qualifiers, 2nd/3rd → EL/ECL
     Qualifiers; bottom 2-3 relegated). Non-UEFA (Saudi/Japan/USA/South
     America) use champion + a couple of relegation rows (MLS has no
     relegation). All values are USER-OVERRIDABLE per season.
     ────────────────────────────────────────────────────────────────────── */
  'Liga Portugal': {
    league: 'Liga Portugal', country: 'Portugal', tier: 1, totalTeams: 18, totalMatches: 34,
    defaultRules: { 1: 'Champion', 2: 'Champions League Group Stage', 3: 'Champions League Qualifiers', 4: 'Europa League Group Stage', 5: 'Conference League Qualifiers', 16: 'Relegation', 17: 'Relegation', 18: 'Relegation' },
  },
  'Liga Portugal 2': {
    league: 'Liga Portugal 2', country: 'Portugal', tier: 2, totalTeams: 18, totalMatches: 34,
    defaultRules: { 1: 'Promotion', 2: 'Promotion', 3: 'Promotion Playoff', 17: 'Relegation', 18: 'Relegation' },
  },
  'Eredivisie': {
    league: 'Eredivisie', country: 'Netherlands', tier: 1, totalTeams: 18, totalMatches: 34,
    defaultRules: { 1: 'Champion', 2: 'Champions League Group Stage', 3: 'Champions League Qualifiers', 4: 'Europa League Qualifiers', 5: 'Conference League Qualifiers', 16: 'Relegation Playoff', 17: 'Relegation', 18: 'Relegation' },
  },
  'Scottish Premiership': {
    league: 'Scottish Premiership', country: 'Scotland', tier: 1, totalTeams: 12, totalMatches: 38,
    playoffSplit: { triggerAfterMatches: 33, topSize: 6, bottomSize: 6, topLabel: 'Championship Group (Top 6)', bottomLabel: 'Relegation Group (Bottom 6)', topAccent: 'emerald', bottomAccent: 'rose' },
    defaultRules: { 1: 'Champion', 2: 'Champions League Qualifiers', 3: 'Europa League Qualifiers', 4: 'Conference League Qualifiers', 11: 'Relegation Playoff', 12: 'Relegation' },
  },
  'Süper Lig': {
    league: 'Süper Lig', country: 'Turkey', tier: 1, totalTeams: 18, totalMatches: 34,
    defaultRules: { 1: 'Champion', 2: 'Champions League Qualifiers', 3: 'Europa League Qualifiers', 4: 'Conference League Qualifiers', 16: 'Relegation', 17: 'Relegation', 18: 'Relegation' },
  },
  'Belgian Pro League': {
    league: 'Belgian Pro League', country: 'Belgium', tier: 1, totalTeams: 16, totalMatches: 40,
    playoffSplit: { triggerAfterMatches: 30, topSize: 6, bottomSize: 10, topLabel: 'Champions Playoff (Top 6)', bottomLabel: 'Europe Playoff / Relegation', topAccent: 'emerald', bottomAccent: 'rose' },
    defaultRules: { 1: 'Champion', 2: 'Champions League Qualifiers', 3: 'Europa League Qualifiers', 4: 'Conference League Qualifiers', 15: 'Relegation Playoff', 16: 'Relegation' },
  },
  'Austrian Bundesliga': {
    league: 'Austrian Bundesliga', country: 'Austria', tier: 1, totalTeams: 12, totalMatches: 32,
    defaultRules: { 1: 'Champion', 2: 'Champions League Qualifiers', 3: 'Europa League Qualifiers', 4: 'Conference League Qualifiers', 11: 'Relegation Playoff', 12: 'Relegation' },
  },
  'Swiss Super League': {
    league: 'Swiss Super League', country: 'Switzerland', tier: 1, totalTeams: 12, totalMatches: 36,
    defaultRules: { 1: 'Champion', 2: 'Champions League Qualifiers', 3: 'Europa League Qualifiers', 4: 'Conference League Qualifiers', 11: 'Relegation Playoff', 12: 'Relegation' },
  },
  'Swiss Challenge League': {
    league: 'Swiss Challenge League', country: 'Switzerland', tier: 2, totalTeams: 10, totalMatches: 36,
    defaultRules: { 1: 'Promotion', 2: 'Promotion Playoff', 10: 'Relegation' },
  },
  'Czech First League': {
    league: 'Czech First League', country: 'Czechia', tier: 1, totalTeams: 16, totalMatches: 35,
    defaultRules: { 1: 'Champion', 2: 'Champions League Qualifiers', 3: 'Europa League Qualifiers', 4: 'Conference League Qualifiers', 15: 'Relegation', 16: 'Relegation' },
  },
  'Super League Greece': {
    league: 'Super League Greece', country: 'Greece', tier: 1, totalTeams: 14, totalMatches: 36,
    defaultRules: { 1: 'Champion', 2: 'Champions League Qualifiers', 3: 'Europa League Qualifiers', 4: 'Conference League Qualifiers', 13: 'Relegation', 14: 'Relegation' },
  },
  'Ukrainian Premier League': {
    league: 'Ukrainian Premier League', country: 'Ukraine', tier: 1, totalTeams: 16, totalMatches: 30,
    defaultRules: { 1: 'Champion', 2: 'Champions League Qualifiers', 3: 'Europa League Qualifiers', 4: 'Conference League Qualifiers', 15: 'Relegation', 16: 'Relegation' },
  },
  'Danish Superliga': {
    league: 'Danish Superliga', country: 'Denmark', tier: 1, totalTeams: 12, totalMatches: 32,
    defaultRules: { 1: 'Champion', 2: 'Champions League Qualifiers', 3: 'Europa League Qualifiers', 4: 'Conference League Qualifiers', 11: 'Relegation Playoff', 12: 'Relegation' },
  },
  'Eliteserien': {
    league: 'Eliteserien', country: 'Norway', tier: 1, totalTeams: 16, totalMatches: 30,
    defaultRules: { 1: 'Champion', 2: 'Champions League Qualifiers', 3: 'Europa League Qualifiers', 4: 'Conference League Qualifiers', 14: 'Relegation Playoff', 15: 'Relegation', 16: 'Relegation' },
  },
  'Allsvenskan': {
    league: 'Allsvenskan', country: 'Sweden', tier: 1, totalTeams: 16, totalMatches: 30,
    defaultRules: { 1: 'Champion', 2: 'Champions League Qualifiers', 3: 'Europa League Qualifiers', 4: 'Conference League Qualifiers', 14: 'Relegation Playoff', 15: 'Relegation', 16: 'Relegation' },
  },
  'Ekstraklasa': {
    league: 'Ekstraklasa', country: 'Poland', tier: 1, totalTeams: 18, totalMatches: 34,
    defaultRules: { 1: 'Champion', 2: 'Champions League Qualifiers', 3: 'Europa League Qualifiers', 4: 'Conference League Qualifiers', 17: 'Relegation', 18: 'Relegation' },
  },
  'HNL': {
    league: 'HNL', country: 'Croatia', tier: 1, totalTeams: 10, totalMatches: 36,
    defaultRules: { 1: 'Champion', 2: 'Champions League Qualifiers', 3: 'Europa League Qualifiers', 4: 'Conference League Qualifiers', 9: 'Relegation Playoff', 10: 'Relegation' },
  },
  'Serbian SuperLiga': {
    league: 'Serbian SuperLiga', country: 'Serbia', tier: 1, totalTeams: 16, totalMatches: 37,
    defaultRules: { 1: 'Champion', 2: 'Champions League Qualifiers', 3: 'Europa League Qualifiers', 4: 'Conference League Qualifiers', 15: 'Relegation', 16: 'Relegation' },
  },
  'Liga I': {
    league: 'Liga I', country: 'Romania', tier: 1, totalTeams: 16, totalMatches: 30,
    defaultRules: { 1: 'Champion', 2: 'Champions League Qualifiers', 3: 'Europa League Qualifiers', 4: 'Conference League Qualifiers', 15: 'Relegation', 16: 'Relegation' },
  },
  'Nemzeti Bajnoksag I': {
    league: 'Nemzeti Bajnoksag I', country: 'Hungary', tier: 1, totalTeams: 12, totalMatches: 33,
    defaultRules: { 1: 'Champion', 2: 'Champions League Qualifiers', 3: 'Europa League Qualifiers', 4: 'Conference League Qualifiers', 11: 'Relegation', 12: 'Relegation' },
  },
  'Cypriot First Division': {
    league: 'Cypriot First Division', country: 'Cyprus', tier: 1, totalTeams: 14, totalMatches: 36,
    defaultRules: { 1: 'Champion', 2: 'Champions League Qualifiers', 3: 'Europa League Qualifiers', 4: 'Conference League Qualifiers', 13: 'Relegation', 14: 'Relegation' },
  },
  'First Professional League': {
    league: 'First Professional League', country: 'Bulgaria', tier: 1, totalTeams: 16, totalMatches: 36,
    defaultRules: { 1: 'Champion', 2: 'Champions League Qualifiers', 3: 'Europa League Qualifiers', 4: 'Conference League Qualifiers', 15: 'Relegation', 16: 'Relegation' },
  },
  'Slovak First League': {
    league: 'Slovak First League', country: 'Slovakia', tier: 1, totalTeams: 12, totalMatches: 32,
    defaultRules: { 1: 'Champion', 2: 'Champions League Qualifiers', 3: 'Europa League Qualifiers', 4: 'Conference League Qualifiers', 11: 'Relegation Playoff', 12: 'Relegation' },
  },
  'PrvaLiga': {
    league: 'PrvaLiga', country: 'Slovenia', tier: 1, totalTeams: 10, totalMatches: 36,
    defaultRules: { 1: 'Champion', 2: 'Champions League Qualifiers', 3: 'Europa League Qualifiers', 4: 'Conference League Qualifiers', 9: 'Relegation Playoff', 10: 'Relegation' },
  },
  'Azerbaijan Premier League': {
    league: 'Azerbaijan Premier League', country: 'Azerbaijan', tier: 1, totalTeams: 10, totalMatches: 36,
    defaultRules: { 1: 'Champion', 2: 'Champions League Qualifiers', 3: 'Europa League Qualifiers', 4: 'Conference League Qualifiers', 10: 'Relegation' },
  },
  'Kazakhstan Premier League': {
    league: 'Kazakhstan Premier League', country: 'Kazakhstan', tier: 1, totalTeams: 14, totalMatches: 26,
    defaultRules: { 1: 'Champion', 2: 'Champions League Qualifiers', 3: 'Europa League Qualifiers', 4: 'Conference League Qualifiers', 13: 'Relegation', 14: 'Relegation' },
  },
  'Moldovan Super Liga': {
    league: 'Moldovan Super Liga', country: 'Moldova', tier: 1, totalTeams: 8, totalMatches: 28,
    defaultRules: { 1: 'Champion', 2: 'Champions League Qualifiers', 3: 'Europa League Qualifiers', 4: 'Conference League Qualifiers', 8: 'Relegation' },
  },
  'Latvian Higher League': {
    league: 'Latvian Higher League', country: 'Latvia', tier: 1, totalTeams: 10, totalMatches: 36,
    defaultRules: { 1: 'Champion', 2: 'Champions League Qualifiers', 3: 'Europa League Qualifiers', 4: 'Conference League Qualifiers', 10: 'Relegation' },
  },
  'A Lyga': {
    league: 'A Lyga', country: 'Lithuania', tier: 1, totalTeams: 10, totalMatches: 36,
    defaultRules: { 1: 'Champion', 2: 'Champions League Qualifiers', 3: 'Europa League Qualifiers', 4: 'Conference League Qualifiers', 10: 'Relegation' },
  },
  'Meistriliiga': {
    league: 'Meistriliiga', country: 'Estonia', tier: 1, totalTeams: 10, totalMatches: 36,
    defaultRules: { 1: 'Champion', 2: 'Champions League Qualifiers', 3: 'Europa League Qualifiers', 4: 'Conference League Qualifiers', 10: 'Relegation' },
  },
  'Veikkausliiga': {
    league: 'Veikkausliiga', country: 'Finland', tier: 1, totalTeams: 12, totalMatches: 33,
    defaultRules: { 1: 'Champion', 2: 'Champions League Qualifiers', 3: 'Europa League Qualifiers', 4: 'Conference League Qualifiers', 11: 'Relegation Playoff', 12: 'Relegation' },
  },
  'Armenian Premier League': {
    league: 'Armenian Premier League', country: 'Armenia', tier: 1, totalTeams: 10, totalMatches: 36,
    defaultRules: { 1: 'Champion', 2: 'Champions League Qualifiers', 3: 'Europa League Qualifiers', 4: 'Conference League Qualifiers', 10: 'Relegation' },
  },
  'Erovnuli Liga': {
    league: 'Erovnuli Liga', country: 'Georgia', tier: 1, totalTeams: 10, totalMatches: 36,
    defaultRules: { 1: 'Champion', 2: 'Champions League Qualifiers', 3: 'Europa League Qualifiers', 4: 'Conference League Qualifiers', 9: 'Relegation Playoff', 10: 'Relegation' },
  },
  'Belarusian Premier League': {
    league: 'Belarusian Premier League', country: 'Belarus', tier: 1, totalTeams: 16, totalMatches: 30,
    defaultRules: { 1: 'Champion', 2: 'Champions League Qualifiers', 3: 'Europa League Qualifiers', 4: 'Conference League Qualifiers', 15: 'Relegation', 16: 'Relegation' },
  },
  'Football Superleague of Kosovo': {
    league: 'Football Superleague of Kosovo', country: 'Kosovo', tier: 1, totalTeams: 10, totalMatches: 36,
    defaultRules: { 1: 'Champion', 2: 'Champions League Qualifiers', 3: 'Europa League Qualifiers', 4: 'Conference League Qualifiers', 10: 'Relegation' },
  },
  'Besta deild karla': {
    league: 'Besta deild karla', country: 'Iceland', tier: 1, totalTeams: 12, totalMatches: 22,
    defaultRules: { 1: 'Champion', 2: 'Champions League Qualifiers', 3: 'Europa League Qualifiers', 4: 'Conference League Qualifiers', 11: 'Relegation', 12: 'Relegation' },
  },
  'NIFL Premiership': {
    league: 'NIFL Premiership', country: 'Northern Ireland', tier: 1, totalTeams: 12, totalMatches: 38,
    defaultRules: { 1: 'Champion', 2: 'Champions League Qualifiers', 3: 'Europa League Qualifiers', 4: 'Conference League Qualifiers', 11: 'Relegation Playoff', 12: 'Relegation' },
  },
  'Cymru Premier': {
    league: 'Cymru Premier', country: 'Wales', tier: 1, totalTeams: 12, totalMatches: 32,
    defaultRules: { 1: 'Champion', 2: 'Champions League Qualifiers', 3: 'Europa League Qualifiers', 4: 'Conference League Qualifiers', 11: 'Relegation', 12: 'Relegation' },
  },
  'League of Ireland Premier Division': {
    league: 'League of Ireland Premier Division', country: 'Republic of Ireland', tier: 1, totalTeams: 10, totalMatches: 36,
    defaultRules: { 1: 'Champion', 2: 'Champions League Qualifiers', 3: 'Europa League Qualifiers', 4: 'Conference League Qualifiers', 9: 'Relegation Playoff', 10: 'Relegation' },
  },
  'Luxembourg National Division': {
    league: 'Luxembourg National Division', country: 'Luxembourg', tier: 1, totalTeams: 16, totalMatches: 30,
    defaultRules: { 1: 'Champion', 2: 'Champions League Qualifiers', 3: 'Europa League Qualifiers', 4: 'Conference League Qualifiers', 15: 'Relegation', 16: 'Relegation' },
  },
  'Maltese Premier League': {
    league: 'Maltese Premier League', country: 'Malta', tier: 1, totalTeams: 14, totalMatches: 33,
    defaultRules: { 1: 'Champion', 2: 'Champions League Qualifiers', 3: 'Europa League Qualifiers', 4: 'Conference League Qualifiers', 13: 'Relegation', 14: 'Relegation' },
  },
  'Kategoria Superiore': {
    league: 'Kategoria Superiore', country: 'Albania', tier: 1, totalTeams: 10, totalMatches: 36,
    defaultRules: { 1: 'Champion', 2: 'Champions League Qualifiers', 3: 'Europa League Qualifiers', 4: 'Conference League Qualifiers', 9: 'Relegation Playoff', 10: 'Relegation' },
  },
  'Macedonian First League': {
    league: 'Macedonian First League', country: 'North Macedonia', tier: 1, totalTeams: 12, totalMatches: 33,
    defaultRules: { 1: 'Champion', 2: 'Champions League Qualifiers', 3: 'Europa League Qualifiers', 4: 'Conference League Qualifiers', 11: 'Relegation', 12: 'Relegation' },
  },
  'Montenegrin First League': {
    league: 'Montenegrin First League', country: 'Montenegro', tier: 1, totalTeams: 10, totalMatches: 36,
    defaultRules: { 1: 'Champion', 2: 'Champions League Qualifiers', 3: 'Europa League Qualifiers', 4: 'Conference League Qualifiers', 9: 'Relegation Playoff', 10: 'Relegation' },
  },
  'Premier League of Bosnia and Herzegovina': {
    league: 'Premier League of Bosnia and Herzegovina', country: 'Bosnia and Herzegovina', tier: 1, totalTeams: 12, totalMatches: 33,
    defaultRules: { 1: 'Champion', 2: 'Champions League Qualifiers', 3: 'Europa League Qualifiers', 4: 'Conference League Qualifiers', 11: 'Relegation', 12: 'Relegation' },
  },
  'Betri deildin': {
    league: 'Betri deildin', country: 'Faroe Islands', tier: 1, totalTeams: 10, totalMatches: 27,
    defaultRules: { 1: 'Champion', 2: 'Champions League Qualifiers', 3: 'Europa League Qualifiers', 4: 'Conference League Qualifiers', 10: 'Relegation' },
  },
  'Primera Divisio': {
    league: 'Primera Divisio', country: 'Andorra', tier: 1, totalTeams: 8, totalMatches: 28,
    defaultRules: { 1: 'Champion', 2: 'Europa League Qualifiers', 3: 'Conference League Qualifiers', 8: 'Relegation' },
  },
  'Campionato Sammarinese': {
    league: 'Campionato Sammarinese', country: 'San Marino', tier: 1, totalTeams: 15, totalMatches: 24,
    defaultRules: { 1: 'Champion', 2: 'Conference League Qualifiers' },
  },
  'Gibraltar Football League': {
    league: 'Gibraltar Football League', country: 'Gibraltar', tier: 1, totalTeams: 10, totalMatches: 27,
    defaultRules: { 1: 'Champion', 2: 'Europa League Qualifiers', 3: 'Conference League Qualifiers', 10: 'Relegation' },
  },
  'Liechtenstein Cup League': {
    league: 'Liechtenstein Cup League', country: 'Liechtenstein', tier: 1, totalTeams: 1, totalMatches: 0,
    defaultRules: { 1: 'Champion' },
  },

  /* ── Non-UEFA / rest of world ── */
  'Saudi Pro League': {
    league: 'Saudi Pro League', country: 'Saudi Arabia', tier: 1, totalTeams: 18, totalMatches: 34,
    defaultRules: { 1: 'Champion', 16: 'Relegation', 17: 'Relegation', 18: 'Relegation' },
  },
  'J1 League': {
    league: 'J1 League', country: 'Japan', tier: 1, totalTeams: 20, totalMatches: 38,
    defaultRules: { 1: 'Champion', 18: 'Relegation', 19: 'Relegation', 20: 'Relegation' },
  },
  'J2 League': {
    league: 'J2 League', country: 'Japan', tier: 2, totalTeams: 20, totalMatches: 38,
    defaultRules: { 1: 'Promotion', 2: 'Promotion', 3: 'Promotion Playoff', 19: 'Relegation', 20: 'Relegation' },
  },
  'Major League Soccer': {
    league: 'Major League Soccer', country: 'USA', tier: 1, totalTeams: 30, totalMatches: 34,
    defaultRules: { 1: 'Champion' },
  },
  'Primera A': {
    league: 'Primera A', country: 'Colombia', tier: 1, totalTeams: 20, totalMatches: 38,
    defaultRules: { 1: 'Champion', 19: 'Relegation', 20: 'Relegation' },
  },
  'Primera División (Chile)': {
    league: 'Primera División (Chile)', country: 'Chile', tier: 1, totalTeams: 16, totalMatches: 30,
    defaultRules: { 1: 'Champion', 15: 'Relegation', 16: 'Relegation' },
  },
  'Primera División (Uruguay)': {
    league: 'Primera División (Uruguay)', country: 'Uruguay', tier: 1, totalTeams: 16, totalMatches: 30,
    defaultRules: { 1: 'Champion', 15: 'Relegation', 16: 'Relegation' },
  },
  'LigaPro': {
    league: 'LigaPro', country: 'Ecuador', tier: 1, totalTeams: 16, totalMatches: 30,
    defaultRules: { 1: 'Champion', 15: 'Relegation', 16: 'Relegation' },
  },
  'División Profesional (Paraguay)': {
    league: 'División Profesional (Paraguay)', country: 'Paraguay', tier: 1, totalTeams: 12, totalMatches: 33,
    defaultRules: { 1: 'Champion', 11: 'Relegation', 12: 'Relegation' },
  },
  'Liga 1': {
    league: 'Liga 1', country: 'Peru', tier: 1, totalTeams: 18, totalMatches: 34,
    defaultRules: { 1: 'Champion', 17: 'Relegation', 18: 'Relegation' },
  },
  'Liga Profesional': {
    league: 'Liga Profesional', country: 'Argentina', tier: 1, totalTeams: 30, totalMatches: 29,
    defaultRules: { 1: 'Champion', 29: 'Relegation', 30: 'Relegation' },
  },
  'Brasileirão': {
    league: 'Brasileirão', country: 'Brazil', tier: 1, totalTeams: 20, totalMatches: 38,
    defaultRules: { 1: 'Champion', 17: 'Relegation', 18: 'Relegation', 19: 'Relegation', 20: 'Relegation' },
  },
};

/* ──────────────────────────────────────────────────────────────────────────
   Derived competition lists (single source of truth for App.tsx + server.ts).
   ────────────────────────────────────────────────────────────────────── */

// Core competitions always shown in competition selector (Israel + Europe).
export const CORE_COMPETITIONS = ["Ligat Ha'Al", 'State Cup', 'Toto Cup', 'Super Cup', 'Champions League', 'CL Qualifiers', 'Europa League', 'EL Qualifiers', 'Conference League', 'ECL Qualifiers'];

// Every known competition (leagues + domestic cups + European), de-duplicated.
export const ALL_KNOWN_COMPETITIONS: string[] = Array.from(new Set([
  ...CORE_COMPETITIONS,
  ...Object.values(COUNTRIES).flatMap(c => c.localCompetitions),
  ...EUROPEAN_COMPETITIONS,
]));

// Backward-compat alias.
export const KNOWN_COMPETITIONS = ALL_KNOWN_COMPETITIONS;

// League competitions (show league position, not knockout stage).
export const LEAGUE_COMPETITIONS = new Set(Object.values(COUNTRIES).flatMap(c => Object.keys(c.leagues)));

// Domestic cups — knockout tournaments with no league phase. The
// LeagueTableSection renders a BracketTree instead of a standings grid
// whenever one of these is the active competition.
export const CUP_COMPETITIONS = new Set(Object.values(COUNTRIES).flatMap(c => c.cups));

// Domestic super-cups (one-off matches at the start of the season — e.g.
// Community Shield, Supercopa de España). Not usually tracked as a
// bracket but kept here for completeness; the UI treats them as single
// matches, not tournaments.
export const SUPER_CUP_COMPETITIONS = new Set(Object.values(COUNTRIES).flatMap(c => c.superCups));

// UEFA competition league-phase lengths. The user plays this many matches
// in the Swiss "league phase" before the knockout brackets start, and the
// standings view flips to a BracketTree the moment they reach the end.
export const UEFA_LEAGUE_PHASE_MATCHES: Record<string, number> = {
  'Champions League': 8,
  'Europa League': 8,
  'Conference League': 6,
};

/** True when the competition is a knockout from the start — no group /
 *  league phase, every round is a bracket. Domestic cups only. */
export function isCupCompetition(name: string | null | undefined): boolean {
  if (!name) return false;
  return CUP_COMPETITIONS.has(name);
}
