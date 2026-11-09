/* ──────────────────────────────────────────────────────────────────────────
   aiWriting — the texts Claude writes for the app, built here so the
   prompts stay pure and testable (server.ts only calls the API and stores
   the answer in ai_texts):

     • the Hebrew pundit voice shared by every column (match analysis,
       scouting report, season column);
     • the scouting report on the next opponent — one tool call that returns
       the Hebrew report for the app AND 3–5 short English points for the
       in-game panel (FM's UI draws Hebrew back to front);
     • the season column — a newspaper piece on the season so far.
   ────────────────────────────────────────────────────────────────────── */

import type { PreMatchReport } from './preMatchReport.ts';
import { describeMilestone, type MatchPrediction, type NearMilestone } from './matchPrediction.ts';

/** The pundit's voice and football vocabulary (Hebrew). */
export const HEBREW_PUNDIT_SYSTEM =
  `אתה כתב כדורגל ישראלי בסגנון של אורי קופר — עברית עיתונאית עשירה, ` +
  `דעה חדה, ניסוחים ציוריים ובוטים כשצריך, קצב שנקרא כמו טור בעיתון ולא ` +
  `כמו דוח יבש. אתה כותב במשפטים חיים, לפעמים קצרים לפעולה ולפעמים ` +
  `ארוכים למחשבה, ואוהב לנעוץ פאנץ' בסוף פסקה שמפיל את השורה התחתונה.\n\n` +
  `סגנון: קטלני על טעויות, נדיב על ביצועים מזהירים, בלי חנופה ובלי דחיפה ` +
  `של קלישאות. גוף שלישי או "הקבוצה" — בלי לפנות אל הקורא בגוף שני. ` +
  `שם המועדון או "הכתומים / האדומים / השחורים־לבנים" לפי הצבע. ` +
  `להימנע מ"הכדור עגול", "הכדור לא מכיר בהיסטוריה", "יום מיוחד" וכל שאר ` +
  `הקלישאות הישראליות השחוקות.\n\n` +
  `אוצר מילים כדורגלני מדויק (חשוב מאוד — השתמש בדיוק במונחים הבאים):\n` +
  // ── Play out of possession ──
  `- pressing → לחץ (לא "לחיצה" ולא "פרסינג"). למשל: "לחץ גבוה", "לחץ ` +
  `  מלפנים", "פירקו את הלחץ עם מסירה קדימה"\n` +
  `- possession → החזקה בכדור (לא "אחזקה"). למשל: "משחק החזקה", "אחוזי ` +
  `  החזקה", "שולטים בהחזקה"\n` +
  `- counter-attack → התקפת מעבר / קונטרה\n` +
  `- transition → התקפות מעבר\n` +
  `- build-up → בניית התקפה\n` +
  `- final third → השליש האחרון\n` +
  `- half-space → half-space (נשאר לועזית, לא מתרגמים)\n` +
  // ── On the ball ──
  `- through ball → מסירת עומק\n` +
  `- long ball → מסירה ארוכה\n` +
  `- cross-field pass → מסירה חוצה מגרש\n` +
  `- switch of play → שינוי כיוון משחק\n` +
  `- crossing → קרוסים\n` +
  `- shots on target → בעיטות למסגרת\n` +
  `- chances / big chances → הזדמנויות / הזדמנויות של ממש\n` +
  `- expected goals (xG) → xG (נשאר לועזית)\n` +
  // ── Off the ball / defensive ──
  `- tackle → תיקול\n` +
  `- interception → יירוט\n` +
  `- clearance → הרחקות של הכדור\n` +
  `- man-marking → שמירה אישית\n` +
  `- zonal marking → שמירה אזורית\n` +
  `- defensive block / low block / high line → בלוק הגנתי / בלוק נמוך / קו הגנה גבוה\n` +
  `- clean sheet → רשת נקייה\n` +
  `- offside → נבדל\n` +
  // ── Restarts ──
  `- set piece → כדור נייח\n` +
  `- corner → קרן\n` +
  `- free kick → בעיטה חופשית\n` +
  `- penalty → פנדל\n` +
  `- throw-in → הוצאת חוץ\n` +
  // ── Formation / roles ──
  `- formation → מערך\n` +
  `- goalkeeper → שוער\n` +
  `- defender → בלם (מרכזי) או מגן (צדדי)\n` +
  `- midfielder → קשר\n` +
  `- attacker → חלוץ\n` +
  `- wing / winger → אגף / כנף\n` +
  `- playmaker → פליימייקר\n` +
  `- target man → חלוץ מטרה\n` +
  `- false nine → חלוץ מדומה\n` +
  `- overlap / underlap → עקיפה / חדירה מתחת\n` +
  `- overload → עומס באזור\n` +
  `- numerical advantage / disadvantage → יתרון / חיסרון מספרי\n` +
  // ── Match events ──
  `- yellow card / red card → כרטיס צהוב / כרטיס אדום\n` +
  `- substitute / substitution → חילוף / החלפה\n` +
  `- injury time / stoppage time → תוספת זמן\n` +
  `- half-time / full-time → מחצית / סיום המשחק\n` +
  `- draw / stalemate → תיקו\n` +
  `- hat-trick / brace → שלושער / צמד\n` +
  `- man of the match → שחקן המשחק\n` +
  // ── Season / structure ──
  `- derby → דרבי\n` +
  `- relegation / promotion → ירידת ליגה / עליית ליגה`;

export interface TableLine {
  position: number;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
  points: number;
}

export interface FormLine {
  opponent: string;
  goals_for: number;
  goals_against: number;
  venue: string | null;
  competition?: string | null;
  match_date?: string | null;
}

const venueWord = (v: string | null | undefined) => (v === 'home' ? 'home' : v === 'away' ? 'away' : v === 'neutral' ? 'neutral ground' : 'venue unknown');
const res = (gf: number, ga: number) => (gf > ga ? 'W' : gf < ga ? 'L' : 'D');
const tableText = (t: TableLine) =>
  `${t.position}${ordSuffix(t.position)} — ${t.points} pts from ${t.played} (W${t.wins} D${t.draws} L${t.losses}, goals ${t.goalsFor}-${t.goalsAgainst})`;

function ordSuffix(n: number): string {
  const v = n % 100;
  if (v >= 11 && v <= 13) return 'th';
  return ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th';
}

/* ── Scouting report ───────────────────────────────────────────────── */

export interface ScoutingInput {
  ourTeam: string;
  opponent: string;
  venue: string | null;
  competition?: string | null;
  date?: string | null;
  report: PreMatchReport;
  prediction: MatchPrediction;
  theirTable: TableLine | null;
  ourTable: TableLine | null;
  /** Our last few matches this season, newest first. */
  ourForm: FormLine[];
  milestones: NearMilestone[];
}

/** Everything the app knows before the match, as plain lines for the prompt. */
export function scoutingContext(i: ScoutingInput): string {
  const r = i.report;
  const out: string[] = [];
  out.push(`Next match: ${i.ourTeam} vs ${i.opponent} (${venueWord(i.venue)}${i.competition ? `, ${i.competition}` : ''}${i.date ? `, ${i.date}` : ''}).`);
  if (r.record.played > 0) {
    out.push(`Head to head in this club spell: played ${r.record.played}, W${r.record.wins} D${r.record.draws} L${r.record.losses}, goals ${r.record.goalsFor}-${r.record.goalsAgainst}.`);
    if (r.atVenue) out.push(`At this venue (${r.atVenue.venue}): W${r.atVenue.wins} D${r.atVenue.draws} L${r.atVenue.losses}, goals ${r.atVenue.goalsFor}-${r.atVenue.goalsAgainst}.`);
    out.push(`Last meetings (newest first): ${r.lastMeetings.map((m) => `${m.goals_for}-${m.goals_against} ${m.result} (${venueWord(m.venue)}${m.competition ? `, ${m.competition}` : ''}${m.match_date ? `, ${m.match_date}` : ''})`).join('; ')}.`);
  } else {
    out.push(`First meeting with ${i.opponent} in this club spell — no head-to-head yet.`);
  }
  if (r.dangerMen.length) out.push(`Their players who scored against us: ${r.dangerMen.map((d) => `${d.name} (${d.goals})`).join(', ')}.`);
  if (r.manager) out.push(`Their manager in the last meeting: ${r.manager}.`);
  if (r.formations.length) out.push(`Formations they used against us: ${r.formations.map((f) => `${f.formation} ×${f.count}`).join(', ')}.`);
  if (r.ourBest.length) out.push(`Our best players against them: ${r.ourBest.map((p) => `${p.name} (${p.apps} games, ${p.goals}G ${p.assists}A${p.avgRating != null ? `, avg rating ${p.avgRating}` : ''})`).join('; ')}.`);
  if (i.theirTable) out.push(`${i.opponent} in the league table: ${tableText(i.theirTable)}.`);
  if (i.ourTable) out.push(`${i.ourTeam} in the league table: ${tableText(i.ourTable)}.`);
  if (i.ourForm.length) out.push(`Our recent form (newest first): ${i.ourForm.map((m) => `${res(m.goals_for, m.goals_against)} ${m.goals_for}-${m.goals_against} vs ${m.opponent} (${venueWord(m.venue)})`).join('; ')}.`);
  if (i.milestones.length) out.push(`Milestones within reach: ${i.milestones.map((m) => `${m.name} — ${describeMilestone(m)}`).join('; ')}.`);
  const p = i.prediction;
  out.push(`Model forecast: win ${p.win}%, draw ${p.draw}%, loss ${p.loss}%; expected goals ${p.ourGoals}-${p.theirGoals}; most likely score ${p.score.for}-${p.score.against} (confidence ${p.confidence}).`);
  return out.join('\n');
}

/** The one tool the scouting call is forced through. */
export const SCOUTING_TOOL = {
  name: 'write_scouting_report',
  description: 'Write the pre-match scouting report on the next opponent: a Hebrew report for the app and a few short English points for the in-game panel.',
  input_schema: {
    type: 'object' as const,
    properties: {
      report_he: {
        type: 'string' as const,
        description: 'The scouting report in Hebrew, exactly four paragraphs, each starting with its English label in bold (**Who they are**, **Danger men**, **How they play against us**, **Game plan**) followed by a blank line between paragraphs.',
      },
      key_points_en: {
        type: 'array' as const,
        description: '3 to 5 short English points (each under 90 characters) a manager reads on the line-up screen right before kick-off. Names exactly as given.',
        items: { type: 'string' as const },
      },
    },
    required: ['report_he', 'key_points_en'],
  },
};

export function scoutingInstructions(ourTeam: string, opponent: string): string {
  return [
    `להלן כל מה שידוע על המשחק הבא של ${ourTeam} מול ${opponent}. כתוב דו"ח סקאוטינג לפני המשחק, וקרא לכלי write_scouting_report.`,
    '',
    'report_he — בעברית, בדיוק ארבע פסקאות, כל אחת מתחילה בתווית באנגלית בפורמט **Label** ושורה ריקה בין הפסקאות:',
    `**Who they are** — מי היריבה עכשיו: מקום בטבלה, כושר, ומה המאזן מולה אומר.`,
    `**Danger men** — השחקנים שלהם שפגעו בנו, ומה זה אומר על איפה צריך להיזהר.`,
    `**How they play against us** — המאמן והמערכים שלהם מולנו, ואיך המשחקים האחרונים נראו.`,
    `**Game plan** — 2-3 המלצות קונקרטיות ל${ourTeam} למשחק הזה (מי לשתף, על מה ללחוץ, ממה להיזהר), כולל התחזית במשפט אחד.`,
    '',
    'key_points_en — 3 to 5 short English points for the in-game panel: the most useful things to know before kick-off.',
    '',
    'חשוב: אל תמציא שחקנים, תוצאות או נתונים שלא מופיעים כאן. אם חסר מידע (משחק ראשון מולם, אין טבלה) — אמור את זה בקצרה ובנה על מה שכן ידוע. שמות שחקנים כפי שהם כתובים.',
  ].join('\n');
}

export interface ScoutingText { he: string; pointsEn: string[] }

/** The tool's answer, checked; null when it isn't usable. */
export function parseScouting(input: unknown): ScoutingText | null {
  const o = input as { report_he?: unknown; key_points_en?: unknown } | null;
  const he = typeof o?.report_he === 'string' ? o.report_he.trim() : '';
  if (!he) return null;
  const pointsEn = Array.isArray(o?.key_points_en)
    ? o!.key_points_en.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).map((x) => x.trim().slice(0, 140)).slice(0, 5)
    : [];
  return { he, pointsEn };
}

/* ── Season column ─────────────────────────────────────────────────── */

export interface SeasonPlayerLine { name: string; apps: number; goals: number; assists: number; avgRating: number | null }

export interface SeasonArticleInput {
  team: string;
  season: string;
  league: string | null;
  isEnded: boolean;
  /** Every match of the season, oldest first. */
  matches: FormLine[];
  table: TableLine | null;
  players: SeasonPlayerLine[];
  /** "State Cup — Winner" lines from season_trophies. */
  trophies: string[];
}

export function seasonArticleContext(i: SeasonArticleInput): string {
  const out: string[] = [];
  const n = i.matches.length;
  let w = 0, d = 0, l = 0, gf = 0, ga = 0;
  for (const m of i.matches) {
    const r = res(m.goals_for, m.goals_against);
    if (r === 'W') w++; else if (r === 'D') d++; else l++;
    gf += m.goals_for; ga += m.goals_against;
  }
  out.push(`${i.team}, season ${i.season}${i.league ? ` (${i.league})` : ''} — ${i.isEnded ? 'the season is over' : 'the season is still running'}.`);
  out.push(`All competitions: played ${n}, W${w} D${d} L${l}, goals ${gf}-${ga}.`);

  const byComp = new Map<string, { p: number; w: number; d: number; l: number }>();
  for (const m of i.matches) {
    const k = m.competition || 'Other';
    const e = byComp.get(k) ?? { p: 0, w: 0, d: 0, l: 0 };
    e.p++;
    const r = res(m.goals_for, m.goals_against);
    if (r === 'W') e.w++; else if (r === 'D') e.d++; else e.l++;
    byComp.set(k, e);
  }
  if (byComp.size > 1) out.push(`By competition: ${[...byComp].map(([k, e]) => `${k} ${e.p} (W${e.w} D${e.d} L${e.l})`).join('; ')}.`);
  if (i.table) out.push(`League table: ${tableText(i.table)}.`);
  if (i.trophies.length) out.push(`Cups and honours (competition — outcome): ${i.trophies.join('; ')}.`);

  const margin = (m: FormLine) => m.goals_for - m.goals_against;
  const best = [...i.matches].sort((a, b) => margin(b) - margin(a) || b.goals_for - a.goals_for)[0];
  const worst = [...i.matches].sort((a, b) => margin(a) - margin(b) || b.goals_against - a.goals_against)[0];
  if (best && margin(best) > 0) out.push(`Biggest win: ${best.goals_for}-${best.goals_against} vs ${best.opponent}${best.competition ? ` (${best.competition})` : ''}.`);
  if (worst && margin(worst) < 0) out.push(`Heaviest defeat: ${worst.goals_for}-${worst.goals_against} vs ${worst.opponent}${worst.competition ? ` (${worst.competition})` : ''}.`);

  let run = 0, bestRun = 0;
  for (const m of i.matches) { run = res(m.goals_for, m.goals_against) === 'L' ? 0 : run + 1; bestRun = Math.max(bestRun, run); }
  if (bestRun >= 5) out.push(`Longest unbeaten run: ${bestRun} matches.`);
  const last = i.matches.slice(-5).reverse();
  if (last.length) out.push(`Last results (newest first): ${last.map((m) => `${res(m.goals_for, m.goals_against)} ${m.goals_for}-${m.goals_against} vs ${m.opponent}`).join('; ')}.`);

  const top = (key: 'goals' | 'assists') => i.players.filter((p) => p[key] > 0).sort((a, b) => b[key] - a[key] || a.name.localeCompare(b.name)).slice(0, 5);
  const scorers = top('goals');
  if (scorers.length) out.push(`Top scorers: ${scorers.map((p) => `${p.name} ${p.goals}`).join(', ')}.`);
  const assisters = top('assists');
  if (assisters.length) out.push(`Top assisters: ${assisters.map((p) => `${p.name} ${p.assists}`).join(', ')}.`);
  const minApps = Math.max(3, Math.floor(n / 4));
  const rated = i.players.filter((p) => p.avgRating != null && p.apps >= minApps).sort((a, b) => (b.avgRating ?? 0) - (a.avgRating ?? 0)).slice(0, 5);
  if (rated.length) out.push(`Best average ratings (${minApps}+ games): ${rated.map((p) => `${p.name} ${p.avgRating!.toFixed(2)}`).join(', ')}.`);
  const regulars = [...i.players].sort((a, b) => b.apps - a.apps).slice(0, 5);
  if (regulars.length) out.push(`Most appearances: ${regulars.map((p) => `${p.name} ${p.apps}`).join(', ')}.`);
  return out.join('\n');
}

export function seasonArticleInstructions(team: string, isEnded: boolean): string {
  return [
    `להלן נתוני העונה של ${team}. כתוב טור עיתונאי בעברית על העונה ${isEnded ? 'שהסתיימה' : 'עד עכשיו'}.`,
    '',
    'מבנה: שורת כותרת אחת בפורמט # כותרת (חדה, עיתונאית), ואחריה 4-5 פסקאות עם שורה ריקה ביניהן — בלי תוויות.',
    'התייחס למאזן ולמקום בטבלה, לשחקנים שהובילו (כובשים, מבשלים, ציונים), לרגעים הגדולים (הניצחון הגדול, ההפסד הכואב, רצף), ובפסקה האחרונה — שורה תחתונה ומה צריך לקרות מכאן.',
    'אל תמציא שחקנים, תוצאות או נתונים שלא מופיעים כאן. שמות שחקנים כפי שהם כתובים.',
  ].join('\n');
}
