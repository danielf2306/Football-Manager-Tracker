// European-competition regulars (UCL / UEL / UECL, league phase + qualifiers)
// from nations not covered by the domestic-league files. Key = normalized club
// name (see clubColor.ts normalize rules), value = primary brand hex.
export const EUROPE: Record<string, string> = {
  // Portugal
  'porto': '#00428C',
  'benfica': '#E00000',
  'sporting cp': '#008057',
  'sporting': '#008057',
  'braga': '#A50021',
  'vitoria guimaraes': '#FFFFFF',
  'guimaraes': '#FFFFFF',
  'famalicao': '#005DAA',
  'boavista': '#0A0A0A',
  'vitoria sc': '#FFFFFF',
  'maritimo': '#008550',
  'academico de viseu': '#F58220',
  'academico viseu': '#F58220',
  'tondela': '#FFD200',
  'avs': '#000000',

  // Netherlands
  'ajax': '#D2122E',
  'psv': '#ED1C24',
  'psv eindhoven': '#ED1C24',
  'feyenoord': '#E30613',
  'az alkmaar': '#E2001A',
  'az': '#E2001A',
  'twente': '#E2001A',
  'utrecht': '#E2001A',
  'vitesse': '#FFD200',
  'heerenveen': '#003DA5',
  'ado den haag': '#FFD800',
  'cambuur': '#FFD800',
  'nac breda': '#FFD800',

  // Belgium
  'club brugge': '#0050A0',
  'brugge': '#0050A0',
  'anderlecht': '#5C2D91',
  'genk': '#005CA9',
  'gent': '#0066B3',
  'antwerp': '#D4002A',
  'union sg': '#FCD500',
  'union saint gilloise': '#FCD500',
  'standard liege': '#E30613',
  'standard': '#E30613',
  'cercle brugge': '#007A3D',
  'sk beveren': '#FFD200',
  'beveren': '#FFD200',
  'kortrijk': '#E2001A',
  'lommel sk': '#009639',
  'lommel': '#009639',

  // Scotland
  'celtic': '#018749',
  'rangers': '#1B458F',
  'aberdeen': '#E03A3E',
  'hearts': '#7F1734',
  'hibernian': '#00853E',
  'hibs': '#00853E',

  // Austria
  'red bull salzburg': '#E2001A',
  'salzburg': '#E2001A',
  'sturm graz': '#000000',
  'rapid vienna': '#006F3C',
  'rapid wien': '#006F3C',
  'austria vienna': '#5A1F8C',
  'austria wien': '#5A1F8C',
  'lask': '#000000',
  'austria lustenau': '#008C46',
  'wolfsberger ac': '#000000',
  'wolfsberger': '#000000',

  // Switzerland
  'young boys': '#FFE000',
  'basel': '#E2001A',
  'servette': '#7C0019',
  'lugano': '#000000',
  'zurich': '#0E4C92',
  'fc zurich': '#0E4C92',
  'st gallen': '#009639',
  'vaduz': '#003DA5',
  'winterthur': '#E2001A',
  'lausanne sport': '#00306B',
  'lausanne': '#00306B',

  // Greece
  'olympiacos': '#E30613',
  'panathinaikos': '#0B6E3B',
  'paok': '#000000',
  'aek athens': '#FFD200',
  'aris': '#FFD200',

  // Turkey
  'galatasaray': '#A90432',
  'fenerbahce': '#1A2C5B',
  'besiktas': '#000000',
  'trabzonspor': '#7B1B2B',
  'istanbul basaksehir': '#0F2B5B',
  'basaksehir': '#0F2B5B',
  'samsunspor': '#E2001A',
  'erzurumspor': '#005BAC',
  'amed sk': '#008751',
  'corum fk': '#E2001A',
  'konyaspor': '#009639',
  'alanyaspor': '#F58220',
  'antalyaspor': '#E2001A',
  'kayserispor': '#FFD200',

  // Czechia
  'slavia prague': '#E2001A',
  'slavia praha': '#E2001A',
  'sparta prague': '#9E1B32',
  'sparta praha': '#9E1B32',
  'viktoria plzen': '#005AA7',
  'plzen': '#005AA7',

  // Ukraine
  'shakhtar donetsk': '#F47920',
  'shakhtar': '#F47920',
  'dynamo kyiv': '#005BAC',
  'dynamo kiev': '#005BAC',

  // Croatia
  'dinamo zagreb': '#0067B1',
  'hajduk split': '#0072CE',
  'hajduk': '#0072CE',
  'rijeka': '#FFFFFF',

  // Serbia
  'red star belgrade': '#E2001A',
  'crvena zvezda': '#E2001A',
  'partizan': '#000000',

  // Albania
  'laci': '#FFFFFF',
  'skenderbeu': '#E2001A',
  'partizani': '#E2001A',
  'egnatia': '#003DA5',
  'vllaznia': '#005BAC',

  // Denmark
  'copenhagen': '#000000',
  'fc copenhagen': '#000000',
  'kobenhavn': '#000000',
  'midtjylland': '#000000',
  'brondby': '#FFD200',
  'lyngby': '#009BD8',
  'silkeborg': '#E2001A',

  // Norway
  'bodo glimt': '#FFD200',
  'molde': '#0067B1',
  'rosenborg': '#000000',

  // Sweden
  'malmo': '#005AA7',
  'malmo ff': '#005AA7',
  'aik': '#0B0B0B',
  'djurgarden': '#005BAC',
  'hammarby': '#009639',

  // Poland
  'legia warsaw': '#0B6E3B',
  'legia': '#0B6E3B',
  'lech poznan': '#005BAC',
  'lech': '#005BAC',
  'rakow': '#A50021',

  // Cyprus
  'apoel': '#F8A800',
  'omonia': '#009639',
  'pafos': '#0E4C92',
  'aek larnaca': '#FFD200',

  // Romania
  'fcsb': '#E2001A',
  'cfr cluj': '#7B0019',

  // Hungary
  'ferencvaros': '#009639',

  // Bulgaria
  'ludogorets': '#005AA7',

  // Slovakia
  'slovan bratislava': '#005BAC',

  // Slovenia
  'olimpija ljubljana': '#009639',
  'maribor': '#5A1F8C',

  // Azerbaijan
  'qarabag': '#000000',

  // Kazakhstan
  'astana': '#FFD200',

  // Saudi Arabia (SPL) — Middle East regulars a save may face
  'al hilal': '#00297C',
  'al nassr': '#FFD200',
  'al ittihad': '#FFD200',
  'al ahli': '#009639',
  'al ettifaq': '#E2001A',
  'al shabab': '#FFFFFF',
  'al fateh': '#F58220',
  'al fayha': '#E2001A',
  'al taawoun': '#FFD200',
  'al qadsiah': '#FFD200',
  'al riyadh': '#005BAC',
  'al khaleej': '#E2001A',
  'al kholood': '#003DA5',
  'al hazem': '#009639',
  'neom': '#0FB2B2',
  'abha': '#F58220',
  'al faisaly': '#FFD200',
  'al diriyah': '#003DA5',
};
