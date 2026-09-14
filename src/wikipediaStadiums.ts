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
  // The two grounds you asked for by name. The rest of the Israeli lower
  // divisions are deliberately left unmapped — you'll add those by hand.
  'Lod Municipal Stadium': { article: 'האצטדיון העירוני לוד', wiki: 'he' },
  'Afula Illit Stadium': { article: 'האצטדיון העירוני עפולה', wiki: 'he' },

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
  'Lyngby Stadion': { article: 'Lyngby Stadium' },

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

  // ── Grounds over 10,000, verified via search ────────────────────────
  // Several of these resolve to an article under a different name than the
  // ground is known by, which is exactly what a guess would have missed.
  'Baku Olympic Stadium': { article: 'Baku Olympic Stadium' },
  'Tofiq Bahramov Republican Stadium': { article: 'Tofiq Bahramov Republican Stadium' },
  'Boris Paichadze Dinamo Arena': { article: 'Boris Paichadze Dinamo Arena' },
  'Mikheil Meskhi Stadium': { article: 'Mikheil Meskhi Stadium' },
  'Batumi Arena': { article: 'Batumi Arena' },
  'Aviva Stadium': { article: 'Aviva Stadium' },
  'Cardiff City Stadium': { article: 'Cardiff City Stadium' },
  'Windsor Park': { article: 'Windsor Park' },
  'Vasil Levski National Stadium': { article: 'Vasil Levski National Stadium' },
  'Bulgarian Army Stadium': { article: 'Stadion Balgarska Armia' },
  'Vivacom Arena - Georgi Asparuhov': { article: 'Stadion Georgi Asparuhov' },
  'Hristo Botev Stadium': { article: 'Hristo Botev Stadium (Plovdiv)' },
  'Lokomotiv Stadium Plovdiv': { article: 'Stadion Lokomotiv (Plovdiv)' },
  'Huvepharma Arena': { article: 'Huvepharma Arena' },
  // The ground is Koševo; Asim Ferhatović Hase is the honorific name.
  'Asim Ferhatovic Hase Stadium': { article: 'Koševo City Stadium' },
  'Stadion Grbavica': { article: 'Grbavica Stadium' },
  'Borac Stadium': { article: 'Banja Luka City Stadium' },
  'Tose Proeski Arena': { article: 'Toše Proeski Arena' },
  'Astana Arena': { article: 'Astana Arena' },
  'Almaty Central Stadium': { article: 'Almaty Central Stadium' },
  'GSP Stadium': { article: 'GSP Stadium' },
  'Alphamega Stadium': { article: 'Alphamega Stadium' },
  'Tehelne pole': { article: 'Tehelné pole' },
  'Air Albania Stadium': { article: 'Air Albania Stadium' },
  'Loro Borici Stadium': { article: 'Loro Boriçi Stadium' },
  // ŁKS play at the Władysław Król ground — the club name is not the article.
  'Stadion LKS': { article: 'Władysław Król Municipal Stadium' },
  'Stadion Widzewa': { article: 'Widzew Łódź Stadium' },
  'Stadion Cracovii': { article: 'Stadion Cracovii' },
  'Stadion Kazimierza Gorskiego': { article: 'Stadion im. Kazimierza Górskiego' },
  'National Stadium Ta Qali': { article: "National Stadium, Ta' Qali" },
  'Stozice Stadium': { article: 'Stožice Stadium' },
  'Stadion Zdezele': { article: "Stadion Z'dežele" },
  'Ljudski vrt': { article: 'Ljudski vrt' },
  'Olympia Stadium': { article: 'Olympia (Helsingborg)' },
  'Guldfagelarena': { article: 'Guldfågeln Arena' },
  'Stayen': { article: 'Stayen' },
  'Regenboogstadion': { article: 'Regenboogstadion' },
  'Den Dreef Stadion': { article: 'Den Dreef' },
  'Vazgen Sargsyan Republican Stadium': { article: 'Vazgen Sargsyan Republican Stadium' },
  'A. Le Coq Arena': { article: 'A. Le Coq Arena' },
  'Lahden Stadion': { article: 'Lahti Stadium' },
  'Bolt Arena': { article: 'Bolt Arena' },
  'Fadil Vokrri Stadium': { article: 'Fadil Vokrri Stadium' },
  'Erve Asito': { article: 'Erve Asito' },
  'MAC3PARK Stadion': { article: 'MAC³PARK Stadion' },
  'Sheriff Stadium': { article: 'Sheriff Stadium' },
  'Zimbru Stadium': { article: 'Zimbru Stadium' },
  'Stadion pod Goricom': { article: 'Podgorica City Stadium' },
  'Stadion Niksic': { article: 'Gradski stadion (Nikšić)' },
  'Stadion Andelko Herjavec': { article: 'Stadion Varteks' },
  'Vejle Stadion': { article: 'Vejle Stadion' },
  'Right to Dream Park': { article: 'Right to Dream Park' },
  'Cepheus Park Randers': { article: 'Randers Stadium' },
  'Daugava Stadium': { article: 'Daugava Stadium (Riga)' },
  'Cherkasy Central Stadium': { article: 'Cherkasy Central Stadium' },
  'Stockhorn Arena': { article: 'Stockhorn Arena' },

  // ── The rest of Europe ─────────────────────────────────────────────
  // Switzerland
  'Schutzenwiese': { article: 'Schützenwiese' },
  'Brugglifeld': { article: 'Brügglifeld' },
  'Stade Municipal Yverdon': { article: 'Stade Municipal (Yverdon)' },
  'Stadio di Cornaredo': { article: 'Stadio Cornaredo' },
  'Stadio Comunale Bellinzona': { article: 'Stadio Comunale (Bellinzona)' },
  'Tissot Arena': { article: 'Tissot Arena' },

  // Finland
  'Veritas Stadion': { article: 'Veritas Stadion' },
  'Tammelan Stadion': { article: 'Tammelan Stadion' },
  // KuPS's ground has cycled through sponsor names; the article is the city's.
  'Savon Sanomat Areena': { article: 'Kuopio Football Stadium' },
  'Hietalahti Stadium': { article: 'Hietalahti Stadium' },
  'Tehtaan kentta': { article: 'Tehtaan kenttä' },

  // Iceland
  'Kopavogsvollur': { article: 'Kópavogsvöllur' },
  'Hlidarendi': { article: 'Hlíðarendi (stadium)' },
  // Fram moved to Úlfarsárdalur in 2022; the ground there is Lambhagavöllur.
  'Ulfarsardalsvollur': { article: 'Lambhagavöllur' },
  'Vikingsvollur': { article: 'Víkingsvöllur' },
  'Samsung-vollurinn': { article: 'Stjörnuvöllur' },

  // Belgium
  'Joseph Marien Stadium': { article: 'Joseph Marien Stadium' },
  'Het Kuipje': { article: 'Het Kuipje' },
  'Stade du Tivoli': { article: 'Stade du Tivoli' },
  'Florent Beeckmanstadion': { article: 'Florent Beeckmanstadion' },

  // Hungary
  'Bozsik Arena': { article: 'Bozsik Aréna' },
  'Hidegkuti Nandor Stadion': { article: 'Hidegkuti Nándor Stadion' },
  'Illovszky Rudolf Stadion': { article: 'Illovszky Rudolf Stadion' },
  'Pancho Arena': { article: 'Pancho Aréna' },

  // Portugal
  'Estadio do Alverca': { article: 'Estádio do Alverca' },
  'Parque de Jogos Comendador Joaquim de Almeida Freitas': { article: 'Parque de Jogos Comendador Joaquim de Almeida Freitas' },
  'Estadio do CD das Aves': { article: 'Estádio do Clube Desportivo das Aves' },
  'Estadio Joao Cardoso': { article: 'Estádio João Cardoso' },

  // Sweden
  // The catalogue calls this ground "Tipshallen", but Växjö Tipshall is a
  // different building — an indoor training hall from 1989 with a tartan
  // track under the stands. The 12,000 capacity and Växjö DFF both point at
  // Visma Arena (Myresjöhus Arena until 2020), which is the ground meant.
  'Tipshallen': { article: 'Visma Arena' },
  'Jamtkraft Arena': { article: 'Jämtkraft Arena' },
  'Strandvallen': { article: 'Strandvallen' },
  'Bravida Arena': { article: 'Bravida Arena' },

  // Faroe Islands
  'Torsvollur': { article: 'Tórsvøllur' },
  'Vid Djupumyrar': { article: 'Við Djúpumýrar' },
  'Sarpugotu Stadium': { article: 'Sarpugerði' },

  // Luxembourg
  'Stade de Luxembourg': { article: 'Stade de Luxembourg' },
  'Stade Emile Mayrisch': { article: 'Stade Émile Mayrisch' },
  'Stade Jos Nosbaum': { article: 'Stade Jos Nosbaum' },

  // Netherlands
  'Kras Stadion': { article: 'Kras Stadion' },
  'Van Donge & De Roo Stadion': { article: 'Van Donge & De Roo Stadion' },
  // Telstar's ground is the sportpark; the sponsor name is not the article.
  'Rabobank IJmond Stadion': { article: 'Sportpark Schoonenberg' },

  // Northern Ireland
  'The Oval': { article: 'The Oval (Belfast)' },
  'Solitude': { article: 'Solitude (stadium)' },
  'Inver Park': { article: 'Inver Park' },

  // Albania
  'Selman Stermasi Stadium': { article: 'Selman Stërmasi Stadium' },
  'Egnatia Stadium': { article: 'Egnatia Arena' },

  // Armenia
  'Mika Stadium': { article: 'Mika Stadium' },
  'Urartu Stadium': { article: 'Urartu Stadium' },

  // Cyprus
  'Stelios Kyriakides Stadium': { article: 'Stelios Kyriakides Stadium' },
  'AEK Arena': { article: 'AEK Arena – Georgios Karapatakis' },

  // Denmark — Silkeborg left the old ground for JYSK Park in 2017.
  'Silkeborg Stadium': { article: 'JYSK Park' },
  'Sydbank Park': { article: 'Sydbank Park' },

  // Lithuania
  'Darius and Girenas Stadium': { article: 'Darius and Girėnas Stadium' },
  'LFF Stadium': { article: 'LFF Stadium' },

  // Malta
  'Victor Tedesco Stadium': { article: 'Victor Tedesco Stadium' },
  'Centenary Stadium': { article: 'Centenary Stadium' },

  // Republic of Ireland
  'Tallaght Stadium': { article: 'Tallaght Stadium' },
  'Tolka Park': { article: 'Tolka Park' },

  // One-ground countries
  'Estadi Nacional': { article: 'Estadi Nacional (Andorra)' },
  'Stadion pod Bijelim Brijegom': { article: 'Stadion pod Bijelim Brijegom' },
  'Stadion Gradski Koprivnica': { article: 'Gradski Stadion (Koprivnica)' },
  'Victoria Stadium': { article: 'Victoria Stadium (Gibraltar)' },
  'Skonto Stadium': { article: 'Skonto Stadium' },
  // Raków play at the municipal ground on Limanowskiego street.
  'Limanowskiego Stadium': { article: 'Miejski Stadion Piłkarski Raków' },
  'San Marino Stadium': { article: 'San Marino Stadium' },
  'Polissya Stadium': { article: 'Polissya Stadium' },
  'Park Hall Stadium': { article: 'Park Hall (stadium)' },
};
