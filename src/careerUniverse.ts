/* ──────────────────────────────────────────────────────────────────────────
   careerUniverse — the pure aggregation behind GET /api/career/universe.

   The route itself is SQL plus a call to each of these; everything that makes
   a judgement call about the numbers lives here so it can be unit-tested
   without a database. Two of these encode decisions that are easy to get
   subtly wrong and hard to spot in the UI:

     · mergePlayers  — a player who turned out for two saves is ONE career
       row. `players` is global and keyed by a unique name, so the merge is
       really just the absence of a save filter; what needs care is the
       rating, which must be weighted by appearances rather than averaged
       across saves (a 9.0 over 3 games shouldn't outrank a 7.8 over 200).

     · scanMatches   — streaks are per-save. A run cannot continue across two
       different saves, so the walker resets on every save boundary and the
       career best is the max of the per-save bests.
   ────────────────────────────────────────────────────────────────────── */

/* ── players ─────────────────────────────────────────────────────────── */

/** One (player, save) group as it comes back from SQL. */
export type PlayerSaveRow = {
  id: number;
  name: string;
  save_id: number;
  apps: number;
  goals: number;
  assists: number;
  /** Mean rating within this save, or null when nothing was rated. */
  rating: number | null;
  /** Appearances that actually carried a rating — the weight for the merge. */
  rated_apps: number;
  /** Sum of minutes_played across the save's matches. 0 (or omitted —
   *  older test fixtures predate this field) when the save has no
   *  plugin-recorded matches at all. */
  minutes?: number;
  /** Goals only from matches that had minutes_played recorded (plugin
   *  matches). Used for per-90 so OCR-only goals don't inflate the rate. */
  goals_with_minutes?: number;
  /** Assists only from matches that had minutes_played recorded. */
  assists_with_minutes?: number;
};

export type PlayerSplit = { save_id: number; apps: number; goals: number; assists: number; minutes: number };

export type MergedPlayer = {
  id: number;
  name: string;
  apps: number;
  goals: number;
  assists: number;
  rating: number | null;
  save_ids: number[];
  splits: PlayerSplit[];
  /** Career-wide minutes (sum of per-save minutes, only matches that had
   *  plugin minutes recorded). 0 when every match of theirs was an
   *  OCR upload. */
  minutes: number;
  /** Rate stats, computed only when the player has >= PER90_MIN_MINUTES
   *  minutes so a tiny sample doesn't produce an absurd rate. null below
   *  the floor OR when minutes is 0. */
  goals_per90: number | null;
  assists_per90: number | null;
  contributions_per90: number | null;
};

/** Minutes floor for career per-90 rates. Set a bit higher than the
 *  per-season floor since this spans a whole career — a careerless cameo
 *  of a single 10-minute goal shouldn't appear as "9.0 G/90 career". */
export const CAREER_PER90_MIN_MINUTES = 450; // 5 full matches

/**
 * Collapse per-save player rows into one career row each.
 *
 * Ratings are weighted by rated appearances, so merging a 3-game cameo into a
 * 200-game career barely moves the number. Splits come back biggest-first so
 * a merged row reads "Newcastle 49 · Lens 17".
 */
export function mergePlayers(rows: PlayerSaveRow[]): MergedPlayer[] {
  type Acc = MergedPlayer & { ratingSum: number; ratedApps: number; goalsWithMin: number; assistsWithMin: number };
  const byId = new Map<number, Acc>();

  for (const r of rows) {
    const id = Number(r.id);
    const apps = num(r.apps);
    const minutes = num(r.minutes);
    const cur: Acc =
      byId.get(id) ??
      {
        id,
        name: r.name,
        apps: 0,
        goals: 0,
        assists: 0,
        rating: null,
        save_ids: [],
        splits: [],
        ratingSum: 0,
        ratedApps: 0,
        minutes: 0,
        goalsWithMin: 0,
        assistsWithMin: 0,
        goals_per90: null,
        assists_per90: null,
        contributions_per90: null,
      };
    cur.apps += apps;
    cur.goals += num(r.goals);
    cur.assists += num(r.assists);
    cur.minutes += minutes;
    cur.goalsWithMin += num(r.goals_with_minutes);
    cur.assistsWithMin += num(r.assists_with_minutes);
    const ratedApps = num(r.rated_apps);
    if (r.rating != null && ratedApps > 0) {
      cur.ratingSum += Number(r.rating) * ratedApps;
      cur.ratedApps += ratedApps;
    }
    const saveId = Number(r.save_id);
    if (!cur.save_ids.includes(saveId)) cur.save_ids.push(saveId);
    cur.splits.push({ save_id: saveId, apps, goals: num(r.goals), assists: num(r.assists), minutes });
    byId.set(id, cur);
  }

  return Array.from(byId.values()).map((p) => {
    const eligible = p.minutes >= CAREER_PER90_MIN_MINUTES;
    const per90 = (count: number) => (eligible ? round((count / p.minutes) * 90, 2) : null);
    return {
      id: p.id,
      name: p.name,
      apps: p.apps,
      goals: p.goals,
      assists: p.assists,
      rating: p.ratedApps > 0 ? round(p.ratingSum / p.ratedApps, 2) : null,
      save_ids: p.save_ids,
      splits: p.splits.slice().sort((a, b) => b.apps - a.apps),
      minutes: p.minutes,
      goals_per90: per90(p.goalsWithMin),
      assists_per90: per90(p.assistsWithMin),
      contributions_per90: per90(p.goalsWithMin + p.assistsWithMin),
    };
  });
}

/**
 * Appearance floor for the rating leaderboard. A fixed 40 keeps one hot cup
 * tie off the chart but leaves the card permanently empty for a young career,
 * so scale it to the most-used player and cap it at 40.
 */
export function ratingMinApps(players: MergedPlayer[]): number {
  const maxApps = players.reduce((mx, p) => Math.max(mx, p.apps), 0);
  return Math.min(40, Math.max(5, Math.round(maxApps * 0.25)));
}

/* ── matches ─────────────────────────────────────────────────────────── */

export type ScanMatch = {
  id: number;
  save_id: number;
  opponent: string;
  competition: string | null;
  season_name: string | null;
  match_date: string | null;
  goals_for: number;
  goals_against: number;
  venue: string | null;
};

export type Rec = {
  played: number;
  wins: number;
  draws: number;
  losses: number;
  goals_for: number;
  goals_against: number;
};

export type ScanResult = {
  venue: { home: Rec; away: Rec; neutral: Rec };
  competitions: Array<Rec & { competition: string; points: number; win_rate: number }>;
  /** Goals scored per match, bucketed 0…5 with a 6+ tail. */
  distribution: number[];
  biggest_win: ScanMatch | null;
  heaviest_defeat: ScanMatch | null;
  highest_scoring: ScanMatch | null;
  streaks: { win: number; unbeaten: number; clean_sheet: number; scoring: number };
};

const blankRec = (): Rec => ({ played: 0, wins: 0, draws: 0, losses: 0, goals_for: 0, goals_against: 0 });

/**
 * One pass over every match in the career.
 *
 * `matches` must be ordered by save, then chronologically — the streak walker
 * relies on that grouping, and resets whenever the save changes so a run can
 * never bridge two saves.
 */
export function scanMatches(matches: ScanMatch[]): ScanResult {
  const venue = { home: blankRec(), away: blankRec(), neutral: blankRec() };
  const compMap = new Map<string, Rec>();
  const distribution = [0, 0, 0, 0, 0, 0, 0];
  let biggestWin: ScanMatch | null = null;
  let heaviestDefeat: ScanMatch | null = null;
  let highestScoring: ScanMatch | null = null;

  let curSave: number | null = null;
  let runWin = 0;
  let runUnbeaten = 0;
  let runCleanSheet = 0;
  let runScoring = 0;
  const best = { win: 0, unbeaten: 0, clean_sheet: 0, scoring: 0 };

  for (const m of matches) {
    const gf = num(m.goals_for);
    const ga = num(m.goals_against);
    const won = gf > ga;
    const drew = gf === ga;

    const v = m.venue === 'away' ? 'away' : m.venue === 'neutral' ? 'neutral' : 'home';
    tally(venue[v], won, drew, gf, ga);

    const compKey = m.competition || '—';
    const comp = compMap.get(compKey) ?? blankRec();
    tally(comp, won, drew, gf, ga);
    compMap.set(compKey, comp);

    distribution[Math.min(gf, 6)] += 1;

    if (won && beatsWin(m, biggestWin)) biggestWin = m;
    if (!won && !drew && beatsDefeat(m, heaviestDefeat)) heaviestDefeat = m;
    if (highestScoring === null || gf + ga > num(highestScoring.goals_for) + num(highestScoring.goals_against)) {
      highestScoring = m;
    }

    if (curSave !== Number(m.save_id)) {
      curSave = Number(m.save_id);
      runWin = runUnbeaten = runCleanSheet = runScoring = 0;
    }
    runWin = won ? runWin + 1 : 0;
    runUnbeaten = !won && !drew ? 0 : runUnbeaten + 1;
    runCleanSheet = ga === 0 ? runCleanSheet + 1 : 0;
    runScoring = gf > 0 ? runScoring + 1 : 0;
    if (runWin > best.win) best.win = runWin;
    if (runUnbeaten > best.unbeaten) best.unbeaten = runUnbeaten;
    if (runCleanSheet > best.clean_sheet) best.clean_sheet = runCleanSheet;
    if (runScoring > best.scoring) best.scoring = runScoring;
  }

  const competitions = Array.from(compMap.entries())
    .map(([competition, row]) => ({
      competition,
      ...row,
      points: row.wins * 3 + row.draws,
      win_rate: row.played > 0 ? round((row.wins / row.played) * 100, 1) : 0,
    }))
    .sort((a, b) => b.played - a.played || a.competition.localeCompare(b.competition));

  return {
    venue,
    competitions,
    distribution,
    biggest_win: biggestWin,
    heaviest_defeat: heaviestDefeat,
    highest_scoring: highestScoring,
    streaks: best,
  };
}

/* ── grounds ─────────────────────────────────────────────────────────── */

export type Ground = {
  stadium: string;
  matches: number;
  wins: number;
  draws: number;
  losses: number;
  win_rate: number;
};

/** A fortress needs enough visits to mean something. */
export const FORTRESS_MIN = 5;
/** A graveyard needs fewer — the grounds you keep losing at are ones you
 *  rarely reach in the first place. */
export const GRAVEYARD_MIN = 3;

export function pickFortress<T extends Ground>(grounds: T[]): T | null {
  return (
    grounds
      .filter((g) => g.matches >= FORTRESS_MIN)
      .sort((a, b) => b.win_rate - a.win_rate || b.matches - a.matches)[0] ?? null
  );
}

export function pickGraveyard<T extends Ground>(grounds: T[]): T | null {
  return (
    grounds
      .filter((g) => g.matches >= GRAVEYARD_MIN && g.losses > 0)
      .sort((a, b) => a.win_rate - b.win_rate || b.matches - a.matches)[0] ?? null
  );
}

export function neverLostCount(grounds: Ground[]): number {
  return grounds.filter((g) => g.matches >= GRAVEYARD_MIN && g.losses === 0).length;
}

/* ── helpers ─────────────────────────────────────────────────────────── */

function tally(rec: Rec, won: boolean, drew: boolean, gf: number, ga: number): void {
  rec.played += 1;
  if (won) rec.wins += 1;
  else if (drew) rec.draws += 1;
  else rec.losses += 1;
  rec.goals_for += gf;
  rec.goals_against += ga;
}

/** Bigger margin wins; on an equal margin the higher-scoring game wins. */
function beatsWin(m: ScanMatch, cur: ScanMatch | null): boolean {
  if (cur === null) return true;
  const a = num(m.goals_for) - num(m.goals_against);
  const b = num(cur.goals_for) - num(cur.goals_against);
  return a > b || (a === b && num(m.goals_for) > num(cur.goals_for));
}

function beatsDefeat(m: ScanMatch, cur: ScanMatch | null): boolean {
  if (cur === null) return true;
  const a = num(m.goals_against) - num(m.goals_for);
  const b = num(cur.goals_against) - num(cur.goals_for);
  return a > b || (a === b && num(m.goals_against) > num(cur.goals_against));
}

function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

export function round(v: number, places: number): number {
  return Number(v.toFixed(places));
}
