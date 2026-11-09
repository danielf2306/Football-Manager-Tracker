/* ──────────────────────────────────────────────────────────────────────────
   gamePanel — what the in-game plugin draws inside FM (FMTrackerBridge
   0.10, MatchPreview.cs / GameToasts.cs), shaped here so the C# side only
   lays out rows:

     • preMatchPanel(): the "Match Data" panel on FM's Team Selection
       screen — the forecast, head-to-head, their scorers against us, the
       table, how they line up, our best against them, milestones within
       reach and the scouting report's English points;
     • gameToasts(): the pushes a plugin request just fired (milestones,
       records, streaks …), cut to the ones worth a pop-up in the game.

   English only: FM's UI lays Hebrew out back to front. Pure and tested.
   ────────────────────────────────────────────────────────────────────── */

import type { PreMatchReport } from './preMatchReport.ts';
import type { MatchPrediction } from './matchPrediction.ts';

export type Tone = 'pos' | 'neg' | 'muted' | 'gold';

export interface PanelRow { text: string; value?: string; tone?: Tone }
export interface PanelSection { title: string; rows: PanelRow[] }

export interface GamePanel {
  title: string;
  subtitle: string;
  forecast: {
    win: number;
    draw: number;
    loss: number;
    /** "2-1" */
    score: string;
    /** "1.8 - 0.9" */
    xg: string;
    confidence: MatchPrediction['confidence'];
  };
  sections: PanelSection[];
  /** True once a scouting report exists (its points are a section). */
  hasScouting: boolean;
}

export interface PanelInput {
  opponent: string;
  ourTeam: string;
  venue: string | null;
  report: PreMatchReport;
  prediction: MatchPrediction;
  milestones: Array<{ name: string; text: string }>;
  scouting: { pointsEn: string[] } | null;
}

const ord = (n: number) => {
  const v = n % 100;
  if (v >= 11 && v <= 13) return `${n}th`;
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
};
const venueWord = (v: string | null) => (v === 'home' ? 'Home' : v === 'away' ? 'Away' : v === 'neutral' ? 'Neutral' : '');
const toneOf = (r: 'W' | 'D' | 'L'): Tone => (r === 'W' ? 'pos' : r === 'L' ? 'neg' : 'muted');

export function preMatchPanel(i: PanelInput): GamePanel {
  const r = i.report;
  const sections: PanelSection[] = [];

  if (i.scouting && i.scouting.pointsEn.length) {
    sections.push({ title: 'Scouting report', rows: i.scouting.pointsEn.map((text) => ({ text })) });
  }

  if (r.record.played > 0) {
    const rows: PanelRow[] = [{
      text: `Played ${r.record.played} · W${r.record.wins} D${r.record.draws} L${r.record.losses}`,
      value: `${r.record.goalsFor}-${r.record.goalsAgainst}`,
    }];
    if (r.atVenue) rows.push({ text: `${venueWord(r.atVenue.venue)} · W${r.atVenue.wins} D${r.atVenue.draws} L${r.atVenue.losses}`, value: `${r.atVenue.goalsFor}-${r.atVenue.goalsAgainst}`, tone: 'muted' });
    for (const m of r.lastMeetings) {
      rows.push({
        text: [m.season_name, m.competition, venueWord(m.venue)].filter(Boolean).join(' · ') || 'Meeting',
        value: `${m.result} ${m.goals_for}-${m.goals_against}`,
        tone: toneOf(m.result),
      });
    }
    sections.push({ title: 'Head to head', rows });
  } else {
    sections.push({ title: 'Head to head', rows: [{ text: `First meeting with ${i.opponent} in this club spell`, tone: 'muted' }] });
  }

  if (r.dangerMen.length) {
    sections.push({
      title: 'Their scorers vs you',
      rows: r.dangerMen.map((d) => ({ text: d.repeat ? `${d.name} · more than once` : d.name, value: String(d.goals), tone: 'neg' as Tone })),
    });
  }

  if (r.table) {
    const t = r.table;
    const gap = t.ourPoints != null ? t.ourPoints - t.points : null;
    const rows: PanelRow[] = [{ text: `${i.opponent}: ${ord(t.position)} · ${t.played} played`, value: `${t.points} pts` }];
    if (t.ourPosition != null && t.ourPoints != null) {
      rows.push({
        text: `${i.ourTeam}: ${ord(t.ourPosition)}${gap != null ? ` · ${gap === 0 ? 'level' : gap > 0 ? `${gap} pts ahead` : `${-gap} pts behind`}` : ''}`,
        value: `${t.ourPoints} pts`,
        tone: gap == null || gap === 0 ? 'muted' : gap > 0 ? 'pos' : 'neg',
      });
    }
    sections.push({ title: 'League table', rows });
  }

  if (r.manager || r.formations.length) {
    const rows: PanelRow[] = [];
    if (r.manager) rows.push({ text: `Manager: ${r.manager}` });
    for (const f of r.formations) rows.push({ text: f.formation, value: `×${f.count}`, tone: 'muted' });
    sections.push({ title: 'How they line up vs you', rows });
  }

  if (r.ourBest.length) {
    sections.push({
      title: `Your best vs ${i.opponent}`,
      rows: r.ourBest.map((p) => ({
        text: `${p.name} · ${p.apps} ${p.apps === 1 ? 'game' : 'games'}${p.avgRating != null ? ` · avg ${p.avgRating.toFixed(2)}` : ''}`,
        value: `${p.goals}G ${p.assists}A`,
        tone: 'pos' as Tone,
      })),
    });
  }

  if (i.milestones.length) {
    sections.push({ title: 'Milestones within reach', rows: i.milestones.map((m) => ({ text: m.name, value: m.text, tone: 'gold' as Tone })) });
  }

  const p = i.prediction;
  return {
    title: `${i.ourTeam} vs ${i.opponent}`,
    subtitle: [venueWord(i.venue), 'FM Stats Tracker'].filter(Boolean).join(' · '),
    forecast: {
      win: p.win, draw: p.draw, loss: p.loss,
      score: `${p.score.for}-${p.score.against}`,
      xg: `${p.ourGoals.toFixed(1)} - ${p.theirGoals.toFixed(1)}`,
      confidence: p.confidence,
    },
    sections,
    hasScouting: !!(i.scouting && i.scouting.pointsEn.length),
  };
}

/* ── In-game pop-ups ───────────────────────────────────────────────── */

export interface FiredPush { category: string; title: string; body: string }
export interface GameToast { title: string; body: string; tone: Tone }

/** Pushes about routine bookkeeping — fine on the phone, noise in the game. */
const NOT_IN_GAME = new Set([
  'league_table_update',
  'upcoming_fixtures',
  'squad_update',
  'stale_data_reminder',
  'missing_opponent_formation',
  'missing_birth_date',
  'plugin_needs_attention',
  'match_analysis_ready',
  'save_anniversary',
]);

const GOLD = new Set(['player_milestone', 'club_record', 'trophy_won', 'trophy_double_treble', 'hattrick', 'club_goals_milestone', 'historical_comparison']);
const NEG = new Set(['losing_streak', 'relegation_threat', 'player_injury', 'red_card', 'opposition_repeat_scorer']);

/** FM's fonts have no emoji — the pushes' 🎯 / 🔥 would draw as boxes. */
export function stripEmoji(s: string): string {
  return s.replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{1F3FB}-\u{1F3FF}]/gu, '').replace(/\s{2,}/g, ' ').trim();
}

/** The pushes one request fired, as in-game pop-ups (at most `limit`, in order). */
export function gameToasts(pushes: FiredPush[], limit = 4): GameToast[] {
  const seen = new Set<string>();
  const out: GameToast[] = [];
  for (const p of pushes) {
    if (NOT_IN_GAME.has(p.category)) continue;
    const title = stripEmoji(String(p.title ?? ''));
    const body = stripEmoji(String(p.body ?? ''));
    if (!title && !body) continue;
    const key = `${title}\n${body}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ title: title || body, body: title ? body : '', tone: GOLD.has(p.category) ? 'gold' : NEG.has(p.category) ? 'neg' : 'pos' });
    if (out.length >= limit) break;
  }
  return out;
}
