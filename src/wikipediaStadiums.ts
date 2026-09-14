/* ──────────────────────────────────────────────────────────────────────────
   wikipediaStadiums — stadium name → Wikipedia article-title mapping.

   Same shape and same reasoning as wikipediaCrests: we name the *article*,
   not a file URL. Guessed file URLs rot and 404; the Wikipedia API resolves
   redirects, capitalisation and filename drift for us, and a stadium
   article's lead image is almost always exactly what we want — a photo of
   the ground.

   Only grounds whose article is unambiguous are listed. A ground that isn't
   here is reported as unmapped and left without a photo, which is the right
   outcome: a photo of the wrong stadium is worse than none, and the user can
   always add one by hand from the stadium sheet.

   `wiki: 'he'` sends a ground to the Hebrew Wikipedia first; the importer
   falls back to the other wiki automatically.
   ────────────────────────────────────────────────────────────────────── */

export type StadiumArticle = { article: string; wiki?: 'en' | 'he' };

export const WIKIPEDIA_STADIUMS: Record<string, StadiumArticle> = {
  // ── Israel ─────────────────────────────────────────────────────────
  'Teddy Stadium': { article: 'Teddy Stadium' },
  'Sammy Ofer Stadium': { article: 'Sammy Ofer Stadium' },
  'Bloomfield Stadium': { article: 'Bloomfield Stadium' },
  'Turner Stadium': { article: 'Turner Stadium' },
  'Netanya Stadium (Miriam)': { article: 'אצטדיון מרים', wiki: 'he' },
  'HaMoshava Stadium': { article: 'אצטדיון המושבה', wiki: 'he' },
  'Doha Stadium': { article: 'אצטדיון דוחה', wiki: 'he' },
  'Ramat Gan Stadium': { article: 'Ramat Gan Stadium' },
  'Winter Stadium': { article: 'אצטדיון וינטר', wiki: 'he' },
  'Acre Municipal Stadium': { article: 'Acre Municipal Stadium' },
  'Hebrew University Stadium': { article: 'Hebrew University Stadium' },

  // ── England ────────────────────────────────────────────────────────
  'Old Trafford': { article: 'Old Trafford' },
  'Anfield': { article: 'Anfield' },
  'Emirates Stadium': { article: 'Emirates Stadium' },
  'Stamford Bridge': { article: 'Stamford Bridge' },
  'Etihad Stadium': { article: 'City of Manchester Stadium' },
  'Tottenham Hotspur Stadium': { article: 'Tottenham Hotspur Stadium' },
  'Villa Park': { article: 'Villa Park' },
  'Vitality Stadium': { article: 'Dean Court' },
  'Gtech Community Stadium': { article: 'Gtech Community Stadium' },
  'Amex Stadium': { article: 'Falmer Stadium' },
  'Turf Moor': { article: 'Turf Moor' },
  'Selhurst Park': { article: 'Selhurst Park' },
  'Hill Dickinson Stadium': { article: 'Hill Dickinson Stadium' },
  'Craven Cottage': { article: 'Craven Cottage' },
  'Elland Road': { article: 'Elland Road' },
  "St James' Park": { article: "St James' Park" },
  'City Ground': { article: 'City Ground' },
  'Stadium of Light': { article: 'Stadium of Light' },
  'London Stadium': { article: 'London Stadium' },
  'Molineux Stadium': { article: 'Molineux Stadium' },
  'Ewood Park': { article: 'Ewood Park' },
  'Ashton Gate': { article: 'Ashton Gate Stadium' },
  'Coventry Building Society Arena': { article: 'Coventry Building Society Arena' },
  'Pride Park Stadium': { article: 'Pride Park Stadium' },
  'MKM Stadium': { article: 'MKM Stadium' },
  'Riverside Stadium': { article: 'Riverside Stadium' },
  'The Den': { article: 'The Den' },
  'Carrow Road': { article: 'Carrow Road' },
  'Kassam Stadium': { article: 'Kassam Stadium' },
  'Fratton Park': { article: 'Fratton Park' },
  'Deepdale': { article: 'Deepdale' },
  'Loftus Road': { article: 'Loftus Road' },
  'Bramall Lane': { article: 'Bramall Lane' },
  'Hillsborough Stadium': { article: 'Hillsborough Stadium' },
  'bet365 Stadium': { article: 'Bet365 Stadium' },
  'Swansea.com Stadium': { article: 'Swansea.com Stadium' },
  'Vicarage Road': { article: 'Vicarage Road' },
  'The Hawthorns': { article: 'The Hawthorns' },
  'Portman Road': { article: 'Portman Road' },
  'King Power Stadium': { article: 'King Power Stadium' },
  "St Mary's Stadium": { article: "St Mary's Stadium" },
  "St Andrew's": { article: "St Andrew's (stadium)" },
  'Racecourse Ground': { article: 'Racecourse Ground' },
  'The Valley': { article: 'The Valley (London)' },
  'Wembley Stadium': { article: 'Wembley Stadium' },

  // ── Scotland ───────────────────────────────────────────────────────
  'Celtic Park': { article: 'Celtic Park' },
  'Ibrox Stadium': { article: 'Ibrox Stadium' },
  'Tynecastle Park': { article: 'Tynecastle Park' },
  'Easter Road': { article: 'Easter Road' },
  'Pittodrie Stadium': { article: 'Pittodrie Stadium' },
  'Hampden Park': { article: 'Hampden Park' },
  'Tannadice Park': { article: 'Tannadice Park' },

  // ── Spain ──────────────────────────────────────────────────────────
  'Santiago Bernabeu': { article: 'Santiago Bernabéu Stadium' },
  'Camp Nou': { article: 'Camp Nou' },
  'Wanda Metropolitano': { article: 'Metropolitano Stadium' },
  'San Mames Stadium': { article: 'San Mamés Stadium' },
  'Reale Arena': { article: 'Anoeta Stadium' },
  'Estadio de la Ceramica': { article: 'Estadio de la Cerámica' },
  'Benito Villamarin Stadium': { article: 'Estadio Benito Villamarín' },
  'Mestalla Stadium': { article: 'Mestalla Stadium' },
  'Ramon Sanchez Pizjuan Stadium': { article: 'Ramón Sánchez Pizjuán Stadium' },
  'Balaidos': { article: 'Balaídos' },
  'El Sadar Stadium': { article: 'El Sadar Stadium' },
  'Mallorca Son Moix Stadium': { article: 'Son Moix Stadium' },
  'Coliseum Alfonso Perez': { article: 'Coliseum Alfonso Pérez' },
  'Vallecas Stadium': { article: 'Campo de Fútbol de Vallecas' },
  'RCDE Stadium': { article: 'RCDE Stadium' },
  'Mendizorrotza Stadium': { article: 'Mendizorrotza Stadium' },
  'Estadi Montilivi': { article: 'Estadi Montilivi' },
  'Estadi Ciutat de Valencia': { article: 'Estadi Ciutat de València' },
  'Martinez Valero Stadium': { article: 'Estadio Manuel Martínez Valero' },
  'Carlos Tartiere Stadium': { article: 'Estadio Carlos Tartiere' },
  'Estadio de la Cartuja': { article: 'Estadio de La Cartuja' },

  // ── Germany ────────────────────────────────────────────────────────
  'Allianz Arena': { article: 'Allianz Arena' },
  'Signal Iduna Park': { article: 'Westfalenstadion' },
  'Red Bull Arena': { article: 'Red Bull Arena (Leipzig)' },
  'BayArena': { article: 'BayArena' },
  'Deutsche Bank Park': { article: 'Deutsche Bank Park' },
  'MHPArena': { article: 'MHPArena' },
  'Volkswagen Arena': { article: 'Volkswagen Arena' },
  'Mewa Arena': { article: 'Mewa Arena' },
  'Europa-Park Stadion': { article: 'Europa-Park Stadion' },
  'PreZero Arena': { article: 'PreZero Arena' },
  'Borussia-Park': { article: 'Borussia-Park' },
  'Stadion An der Alten Foersterei': { article: 'Stadion An der Alten Försterei' },
  'WWK Arena': { article: 'WWK Arena' },
  'Weserstadion': { article: 'Weserstadion' },
  'Millerntor-Stadion': { article: 'Millerntor-Stadion' },
  'Voith-Arena': { article: 'Voith-Arena' },
  'Volksparkstadion': { article: 'Volksparkstadion' },
  'RheinEnergieStadion': { article: 'RheinEnergieStadion' },

  // ── Italy ──────────────────────────────────────────────────────────
  'San Siro': { article: 'San Siro' },
  'Allianz Stadium': { article: 'Juventus Stadium' },
  'Stadio Diego Armando Maradona': { article: 'Stadio Diego Armando Maradona' },
  'Gewiss Stadium': { article: 'Gewiss Stadium' },
  "Stadio Renato Dall'Ara": { article: "Stadio Renato Dall'Ara" },
  'Unipol Domus': { article: 'Unipol Domus' },
  'Stadio Giuseppe Sinigaglia': { article: 'Stadio Giuseppe Sinigaglia' },
  'Stadio Giovanni Zini': { article: 'Stadio Giovanni Zini' },
  'Stadio Artemio Franchi': { article: 'Stadio Artemio Franchi' },
  'Stadio Luigi Ferraris': { article: 'Stadio Luigi Ferraris' },
  'Stadio Olimpico': { article: 'Stadio Olimpico' },
  'Stadio Via del Mare': { article: 'Stadio Via del Mare' },
  'Stadio Ennio Tardini': { article: 'Stadio Ennio Tardini' },
  'Arena Garibaldi': { article: 'Arena Garibaldi – Stadio Romeo Anconetani' },
  'Mapei Stadium': { article: 'Mapei Stadium – Città del Tricolore' },
  'Stadio Olimpico Grande Torino': { article: 'Stadio Olimpico Grande Torino' },
  'Bluenergy Stadium': { article: 'Bluenergy Stadium' },
  'Stadio Marcantonio Bentegodi': { article: 'Stadio Marcantonio Bentegodi' },

  // ── France ─────────────────────────────────────────────────────────
  'Parc des Princes': { article: 'Parc des Princes' },
  'Stade Velodrome': { article: 'Stade Vélodrome' },
  'Groupama Stadium': { article: 'Parc Olympique Lyonnais' },
  'Stade Louis II': { article: 'Stade Louis II' },
  'Allianz Riviera': { article: 'Allianz Riviera' },
  'Stade Pierre-Mauroy': { article: 'Stade Pierre-Mauroy' },
  'Roazhon Park': { article: 'Roazhon Park' },
  'Stade de la Meinau': { article: 'Stade de la Meinau' },
  'Stade Bollaert-Delelis': { article: 'Stade Bollaert-Delelis' },
  'Stade de la Beaujoire': { article: 'Stade de la Beaujoire' },
  'Stade Francis-Le Ble': { article: 'Stade Francis-Le Blé' },
  'Stadium de Toulouse': { article: 'Stadium de Toulouse' },
  'Stade Abbe-Deschamps': { article: 'Stade Abbé-Deschamps' },
  'Stade Oceane': { article: 'Stade Océane' },
  'Stade Raymond Kopa': { article: 'Stade Raymond Kopa' },
  'Stade du Moustoir': { article: 'Stade du Moustoir' },
  'Stade Jean-Bouin': { article: 'Stade Jean-Bouin (Paris)' },
  'Stade Saint-Symphorien': { article: 'Stade Saint-Symphorien' },
  'Stade de France': { article: 'Stade de France' },

  // ── Portugal ───────────────────────────────────────────────────────
  'Estadio da Luz': { article: 'Estádio da Luz' },
  'Estadio do Dragao': { article: 'Estádio do Dragão' },
  'Estadio Jose Alvalade': { article: 'Estádio José Alvalade' },
  'Estadio Municipal de Braga': { article: 'Estádio Municipal de Braga' },
  'Estadio D. Afonso Henriques': { article: 'Estádio D. Afonso Henriques' },
  'Estadio dos Arcos': { article: 'Estádio dos Arcos' },
  'Estadio Cidade de Barcelos': { article: 'Estádio Cidade de Barcelos' },
  'Estadio Jose Gomes': { article: 'Estádio José Gomes' },
  'Estadio da Madeira': { article: 'Estádio da Madeira' },

  // ── Netherlands ────────────────────────────────────────────────────
  'Johan Cruyff Arena': { article: 'Johan Cruyff Arena' },
  'De Kuip': { article: 'De Kuip' },
  'Philips Stadion': { article: 'Philips Stadion' },
  'AFAS Stadion': { article: 'AFAS Stadion' },
  'De Grolsch Veste': { article: 'De Grolsch Veste' },
  'Stadion Galgenwaard': { article: 'Stadion Galgenwaard' },
  'Abe Lenstra Stadion': { article: 'Abe Lenstra Stadion' },
  'Euroborg': { article: 'Euroborg' },
  'Goffertstadion': { article: 'Goffertstadion' },
  'Sparta Stadion Het Kasteel': { article: 'Sparta Stadion Het Kasteel' },
  'De Adelaarshorst': { article: 'De Adelaarshorst' },
  'Rat Verlegh Stadion': { article: 'Rat Verlegh Stadion' },
  'Fortuna Sittard Stadion': { article: 'Fortuna Sittard Stadion' },

  // ── Israel, verified against he.wikipedia ──────────────────────────
  'Herzliya Stadium': { article: 'האצטדיון העירוני הרצליה', wiki: 'he' },
  'Yud-Alef Stadium': { article: 'אצטדיון הי"א באשדוד', wiki: 'he' },
  'Haberfeld Stadium': { article: 'אצטדיון הברפלד', wiki: 'he' },
  'Levita Stadium': { article: 'אצטדיון לויטה', wiki: 'he' },
  'Sala Stadium': { article: 'אצטדיון סלה', wiki: 'he' },
  // Renamed from אצטדיון גרין in December 2025.
  'Green Stadium': { article: 'אצטדיון בראל', wiki: 'he' },
  'HaShalom Stadium': { article: 'אצטדיון השלום', wiki: 'he' },
  'Ilut Stadium': { article: 'אצטדיון עילוט', wiki: 'he' },
  'Grundman Stadium': { article: 'אצטדיון גרונדמן', wiki: 'he' },
  'Tiberias Municipal Stadium': { article: 'אצטדיון עירוני טבריה', wiki: 'he' },
  'Ness Ziona Stadium': { article: 'האצטדיון העירוני נס ציונה', wiki: 'he' },
  'Hatikva Neighborhood Stadium': { article: 'אצטדיון שכונת התקווה', wiki: 'he' },
  'Kiryat Shmona Stadium': { article: 'אצטדיון עירוני קריית שמונה', wiki: 'he' },
  'Maccabi Field Stadium': { article: 'האצטדיון העירוני כפר קאסם', wiki: 'he' },

  // ── Belgium ────────────────────────────────────────────────────────
  'Jan Breydel Stadium': { article: 'Jan Breydel Stadium' },
  'Stade Maurice Dufrasne': { article: 'Stade Maurice Dufrasne' },
  'Cegeka Arena': { article: 'Cegeka Arena' },
  'Lotto Park': { article: 'Lotto Park' },
  'Planet Group Arena': { article: 'Planet Group Arena' },
  'Bosuilstadion': { article: 'Bosuilstadion' },
  'Stade du Pays de Charleroi': { article: 'Stade du Pays de Charleroi' },
  'AFAS-stadion Achter de Kazerne': { article: 'Achter de Kazerne' },

  // ── Switzerland ────────────────────────────────────────────────────
  'St. Jakob-Park': { article: 'St. Jakob-Park' },
  'Wankdorf Stadium': { article: 'Stadion Wankdorf' },
  'Stade de Geneve': { article: 'Stade de Genève' },
  'Letzigrund': { article: 'Letzigrund' },
  'Kybunpark': { article: 'Kybunpark' },
  'Swissporarena': { article: 'Swissporarena' },
  'Stade de Tourbillon': { article: 'Stade Tourbillon' },
  'Stade de la Tuiliere': { article: 'Stade de la Tuilière' },

  // ── Poland ─────────────────────────────────────────────────────────
  'Stadion Slaski': { article: 'Silesian Stadium' },
  'Enea Stadion': { article: 'Stadion Poznań' },
  'Tarczynski Arena': { article: 'Stadion Wrocław' },
  'Stadion Miejski Krakow': { article: 'Stadion Miejski im. Henryka Reymana' },
  'Stadion Wojska Polskiego': { article: 'Polish Army Stadium' },
  'Arena Zabrze': { article: 'Arena Zabrze' },
  'Stadion Miejski Bialystok': { article: 'Stadion Miejski (Białystok)' },
  'Stadion Pogoni': { article: 'Stadion Floriana Krygiera' },

  // ── Denmark ────────────────────────────────────────────────────────
  'Parken Stadium': { article: 'Parken Stadium' },
  'Brondby Stadion': { article: 'Brøndby Stadion' },
  'Ceres Park': { article: 'Ceres Park' },
  'Blue Water Arena': { article: 'Blue Water Arena' },
  'Nature Energy Park': { article: 'Odense Stadion' },
  'Aalborg Portland Park': { article: 'Aalborg Stadion' },
  'MCH Arena': { article: 'MCH Arena' },
  'Lyngby Stadion': { article: 'Lyngby Stadion' },

  // ── Sweden ─────────────────────────────────────────────────────────
  'Strawberry Arena': { article: 'Strawberry Arena' },
  '3Arena': { article: 'Tele2 Arena' },
  'Eleda Stadion': { article: 'Eleda Stadion' },
  'Gamla Ullevi': { article: 'Gamla Ullevi' },
  'PlatinumCars Arena': { article: 'Östgötaporten' },
  'Boras Arena': { article: 'Borås Arena' },
  'Behrn Arena': { article: 'Behrn Arena' },

  // ── Hungary ────────────────────────────────────────────────────────
  'Puskas Arena': { article: 'Puskás Aréna' },
  'Groupama Arena': { article: 'Groupama Aréna' },
  'Nagyerdei Stadion': { article: 'Nagyerdei Stadion' },
  'ETO Park': { article: 'ETO Park' },
  'DVTK Stadion': { article: 'DVTK Stadion' },
  'MOL Arena Sostoi': { article: 'MOL Aréna Sóstó' },
  'Szusza Ferenc Stadion': { article: 'Szusza Ferenc Stadion' },
  'ZTE Arena': { article: 'ZTE Aréna' },

  // ── Turkey ─────────────────────────────────────────────────────────
  'Ataturk Olympic Stadium': { article: 'Atatürk Olympic Stadium' },
  'Turk Telekom Stadium': { article: 'Rams Park' },
  'Sukru Saracoglu Stadium': { article: 'Şükrü Saracoğlu Stadium' },
  'Tupras Stadyumu': { article: 'Tüpraş Stadyumu' },
  'Senol Gunes Stadium': { article: 'Şenol Güneş Stadium' },
  'Samsun 19 Mayis Stadium': { article: 'Samsun New 19 Mayıs Stadium' },
  'Gursel Aksel Stadium': { article: 'Gürsel Aksel Stadium' },
  'Basaksehir Fatih Terim Stadium': { article: 'Başakşehir Fatih Terim Stadium' },

  // ── Greece ─────────────────────────────────────────────────────────
  'Athens Olympic Stadium': { article: 'Olympic Stadium (Athens)' },
  'Karaiskakis Stadium': { article: 'Karaiskakis Stadium' },
  'OPAP Arena': { article: 'Agia Sophia Stadium' },
  'Toumba Stadium': { article: 'Toumba Stadium' },
  'Kleanthis Vikelidis Stadium': { article: 'Kleanthis Vikelidis Stadium' },
  'Apostolos Nikolaidis Stadium': { article: 'Apostolos Nikolaidis Stadium' },

  // ── Austria ────────────────────────────────────────────────────────
  'Ernst Happel Stadion': { article: 'Ernst-Happel-Stadion' },
  'Red Bull Arena Salzburg': { article: 'Red Bull Arena (Wals-Siezenheim)' },
  'Allianz Stadion': { article: 'Allianz Stadion' },
  'Generali Arena': { article: 'Generali Arena (Vienna)' },
  'Merkur Arena': { article: 'Merkur Arena' },

  // ── Norway ─────────────────────────────────────────────────────────
  'Lerkendal Stadion': { article: 'Lerkendal Stadion' },
  'Brann Stadion': { article: 'Brann Stadion' },
  'SR-Bank Arena': { article: 'Viking Stadion' },
  'Aker Stadion': { article: 'Aker Stadion' },
  'Aspmyra Stadion': { article: 'Aspmyra Stadion' },

  // ── Croatia ────────────────────────────────────────────────────────
  'Poljud Stadium': { article: 'Stadion Poljud' },
  'Maksimir Stadium': { article: 'Stadion Maksimir' },
  'Stadion Rujevica': { article: 'Stadion Rujevica' },

  // ── Serbia ─────────────────────────────────────────────────────────
  'Rajko Mitic Stadium': { article: 'Rajko Mitić Stadium' },
  'Partizan Stadium': { article: 'Partizan Stadium' },
  'Karadjordje Stadium': { article: 'Karađorđe Stadium' },
  'TSC Arena': { article: 'TSC Arena' },
  'Cukaricki Stadium': { article: 'Čukarički Stadium' },

  // ── Ukraine ────────────────────────────────────────────────────────
  'Olimpiyskiy National Sports Complex': { article: 'Olimpiyskiy National Sports Complex' },
  'Arena Lviv': { article: 'Arena Lviv' },
  'OSC Metalist': { article: 'Metalist Oblast Sports Complex' },

  // ── Czechia ────────────────────────────────────────────────────────
  'Eden Arena': { article: 'Eden Arena' },
  'Letna Stadium': { article: 'Letná Stadium' },
  'Doosan Arena': { article: 'Doosan Arena' },
  'Andruv Stadion': { article: 'Andrův stadion' },
  'Mestsky Stadion Vitkovice': { article: 'Městský stadion (Ostrava)' },

  // ── Romania ────────────────────────────────────────────────────────
  'Arena Nationala': { article: 'Arena Națională' },
  'Steaua Stadium': { article: 'Stadionul Steaua' },
  'Ion Oblemenco Stadium': { article: 'Stadionul Ion Oblemenco' },
  'Stadionul Dr. Constantin Radulescu': { article: 'Stadionul Dr. Constantin Rădulescu' },
  'Stadionul Rapid': { article: 'Stadionul Rapid-Giulești' },

  // ── Portugal, remaining ────────────────────────────────────────────
  'Estadio Municipal de Famalicao': { article: 'Estádio Municipal de Famalicão' },
  'Estadio Antonio Coimbra da Mota': { article: 'Estádio António Coimbra da Mota' },
  'Estadio Municipal de Arouca': { article: 'Estádio Municipal de Arouca' },
  'Estadio de Sao Miguel': { article: 'Estádio de São Miguel' },
  'Estadio Municipal de Rio Maior': { article: 'Estádio Municipal de Rio Maior' },
};
