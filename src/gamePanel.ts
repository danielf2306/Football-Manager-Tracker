/* ──────────────────────────────────────────────────────────────────────────
   gamePanel — what the in-game plugin draws inside FM (FMTrackerBridge
   0.10, MatchPreview.cs / GameToasts.cs), shaped here so the C# side only
   lays out rows:

     • preMatchPanel(): the "Match Data" panel on FM's Team Selection
       screen — the forecast, head-to-head, their scorers against us, the
       table, how they line up, our best against them and milestones
       within reach;
     • crossSavePanel(): the same panel's "All saves" view — this club
       against this opponent across every save (src/crossSaveHistory.ts);
     • gameToasts(): the pushes a plugin request just fired (milestones,
       records, streaks …), cut to the ones worth a pop-up in the game.

   English only: FM's UI lays Hebrew out back to front. Pure and tested.
   ────────────────────────────────────────────────────────────────────── */

import type { PreMatchReport } from './preMatchReport.ts';
import type { MatchPrediction } from './matchPrediction.ts';
import type { CrossSaveHistory } from './crossSaveHistory.ts';
import { combineRealAndFm, type RealH2h } from './realH2h.ts';

export type Tone = 'pos' | 'neg' | 'muted' | 'gold';

export interface PanelRow { text: string; value?: string; tone?: Tone }
export interface PanelSection { title: string; rows: PanelRow[] }

export interface GamePanel {
  title: string;
  subtitle: string;
  /** null on the "All saves" view. */
  forecast: {
    win: number;
    draw: number;
    loss: number;
    /** "2-1" */
    score: string;
    /** "1.8 - 0.9" */
    xg: string;
    confidence: MatchPrediction['confidence'];
  } | null;
  sections: PanelSection[];
}

export interface PanelInput {
  opponent: string;
  ourTeam: string;
  venue: string | null;
  report: PreMatchReport;
  prediction: MatchPrediction;
  milestones: Array<{ name: string; text: string }>;
  /** The real-world all-time record and the FM meetings across every save. */
  realWorld?: RealH2h | null;
  allSavesRecord?: CrossSaveHistory['record'] | null;
}

/** "Real world" rows: the real record, its source, and real + FM on top. */
export function realWorldRows(real: RealH2h | null | undefined, fm: CrossSaveHistory['record'] | null | undefined): PanelRow[] {
  if (!real || real.wins == null || real.draws == null || real.losses == null) return [];
  const goals = (f: number | null, a: number | null) => (f != null && a != null ? `${f}-${a}` : undefined);
  const rows: PanelRow[] = [{
    text: `Played ${real.wins + real.draws + real.losses} · W${real.wins} D${real.draws} L${real.losses}`,
    value: goals(real.goals_for, real.goals_against),
  }];
  const where = [real.scope, real.as_of ? `as of ${real.as_of}` : null].filter(Boolean).join(' · ');
  if (where) rows.push({ text: where, tone: 'muted' });
  const both = fm && fm.played > 0 ? combineRealAndFm(real, fm) : null;
  if (both) {
    rows.push({
      text: `With your FM saves · Played ${both.played} · W${both.wins} D${both.draws} L${both.losses}`,
      value: goals(both.goalsFor, both.goalsAgainst),
      tone: 'gold',
    });
  }
  return rows;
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

  const real = realWorldRows(i.realWorld, i.allSavesRecord);
  if (real.length) sections.push({ title: 'Real world', rows: real });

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
  };
}

/* ── All saves ─────────────────────────────────────────────────────── */

const recText = (r: { played: number; wins: number; draws: number; losses: number }) =>
  `Played ${r.played} · W${r.wins} D${r.draws} L${r.losses}`;
const winPct = (r: { played: number; wins: number }) => (r.played ? `${Math.round((r.wins / r.played) * 100)}% won` : '');

export function crossSavePanel(i: { ourTeam: string; opponent: string; history: CrossSaveHistory; realWorld?: RealH2h | null }): GamePanel {
  const h = i.history;
  const sections: PanelSection[] = [];
  const real = realWorldRows(i.realWorld, h.record);
  if (real.length) sections.push({ title: 'Real world', rows: real });
  const saves = h.bySave.length;
  const subtitle = `${i.ourTeam} across ${saves} ${saves === 1 ? 'save' : 'saves'} · FM Stats Tracker`;

  if (h.record.played === 0) {
    sections.push({ title: 'All saves', rows: [{ text: `${i.ourTeam} has never played ${i.opponent} in any save`, tone: 'muted' }] });
    return { title: `${i.ourTeam} vs ${i.opponent} · all saves`, subtitle, forecast: null, sections };
  }

  const overall: PanelRow[] = [{ text: recText(h.record), value: `${h.record.goalsFor}-${h.record.goalsAgainst}` }];
  overall.push({ text: winPct(h.record), tone: 'muted' });
  for (const v of h.byVersion) overall.push({ text: `${v.gameVersion} · ${recText(v)}`, value: `${v.goalsFor}-${v.goalsAgainst}`, tone: 'muted' });
  sections.push({ title: 'All saves', rows: overall });

  sections.push({
    title: 'Save by save',
    rows: h.bySave.map((s) => ({
      text: `${s.name} (${s.gameVersion}) · W${s.wins} D${s.draws} L${s.losses}`,
      value: `${s.goalsFor}-${s.goalsAgainst}`,
      tone: (s.wins > s.losses ? 'pos' : s.wins < s.losses ? 'neg' : 'muted') as Tone,
    })),
  });

  const extremes: PanelRow[] = [];
  const where = (m: { saveName: string; season_name: string | null; competition: string | null }) =>
    [m.saveName, m.season_name, m.competition].filter(Boolean).join(' · ');
  if (h.biggestWin) extremes.push({ text: `Biggest win · ${where(h.biggestWin)}`, value: `${h.biggestWin.goals_for}-${h.biggestWin.goals_against}`, tone: 'pos' });
  if (h.heaviestDefeat) extremes.push({ text: `Heaviest defeat · ${where(h.heaviestDefeat)}`, value: `${h.heaviestDefeat.goals_for}-${h.heaviestDefeat.goals_against}`, tone: 'neg' });
  if (extremes.length) sections.push({ title: 'Best and worst', rows: extremes });

  if (h.ourScorers.length) {
    sections.push({
      title: `Your scorers vs ${i.opponent}`,
      rows: h.ourScorers.map((p) => ({
        text: `${p.name}${p.saves > 1 ? ` · in ${p.saves} saves` : ''}`,
        value: `${p.goals}G ${p.assists}A`,
        tone: 'pos' as Tone,
      })),
    });
  }
  if (h.theirScorers.length) {
    sections.push({ title: 'Their scorers vs you', rows: h.theirScorers.map((s) => ({ text: s.name, value: String(s.goals), tone: 'neg' as Tone })) });
  }
  sections.push({
    title: 'Latest meetings',
    rows: h.lastMeetings.map((m) => ({
      text: [`${m.saveName} (${m.gameVersion})`, m.season_name, m.competition].filter(Boolean).join(' · '),
      value: `${m.result} ${m.goals_for}-${m.goals_against}`,
      tone: m.result === 'W' ? 'pos' : m.result === 'L' ? 'neg' : 'muted',
    })),
  });

  return { title: `${i.ourTeam} vs ${i.opponent} · all saves`, subtitle, forecast: null, sections };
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
