import * as React from 'react';
import { isTrophyWin, isTrophyRunnerUp, normTrophyResult } from '../lib/trophyResult';
import { useFetch } from '../hooks/useFetch';
import { playerDisplayName } from '../lib/playerDisplay';
import { pickXI, avgOf, type XIPlayer } from '../lib/bestXI';
import { Pitch } from '../components/BestXIPitch';
import { downloadSeasonReviewCard } from '../lib/seasonReviewCard';
import { useToast } from '../hooks/ToastProvider';
import { TrophyImage } from '../components/TrophyImage';
import { useOpenCompetition } from '../hooks/PlayerNav';
import { usePreferences } from '../hooks/PreferencesProvider';
import { competitionAccent } from '../lib/competitionColor';
import '../styles/sheets.css';
import '../styles/home.css';

/* ──────────────────────────────────────────────────────────────────────────
   SeasonReviewPage — the end-of-season recap as a page of its own inside the
   save (the sidebar / tab bar stay; player and match sheets open over it).

   Two fetches:
   · /api/seasons/:id/summary — trophies, headline awards, overview KPIs, the
     delta vs last season and per-competition leaders (the original recap).
   · /api/seasons/:id/review  — the story of the season: match of the
     season, upsets, results against the run of play, comebacks and late
     drama, the points arc, streaks, extra awards and "did you know" facts.
     Every rule behind those lives in src/seasonReview.ts; each section here
     shows a one-line "how it's picked" so the numbers are never a mystery.
   ────────────────────────────────────────────────────────────────────── */

type SeasonAggregate = {
  totalMatches: number;
  wins: number;
  draws: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
  cleanSheets: number;
  avgPossession: number;
  avgXg: number;
  winRate: number;
  topScorer: { name: string; goals: number } | null;
  topAssister: { name: string; assists: number } | null;
  topRated: { name: string; avgRating: number } | null;
};

type SummaryResponse = {
  current?: SeasonAggregate;
  previous?: { season: { id: number; name: string }; data: SeasonAggregate };
  trophies?: Array<{ id: number; competition: string; result: string; details: string | null }>;
  competitions?: Array<{ id: number; competition: string }>;
  competitionLeaders?: Record<
    string,
    {
      matches: number;
      topScorer: { name: string; goals: number } | null;
      topAssister: { name: string; assists: number } | null;
      topRated: { name: string; avgRating: number } | null;
    }
  >;
};

const TROPHY_RESULT_LABEL: Record<string, string> = {
  winner: 'Winner',
  'position-1': 'Champions',
  'position-2': 'Runner-up',
  'position-3': '3rd place',
  'runner-up': 'Runner-up',
  qualified: 'Qualified',
  'not-qualified': 'Not qualified',
};

/* ── /review payload (mirrors src/seasonReview.ts) ── */
type Result = 'W' | 'D' | 'L';
type RvCard = {
  matchId: number;
  opponent: string;
  competition: string | null;
  date: string | null;
  venue: string | null;
  gf: number;
  ga: number;
  result: Result;
  note: string;
};
type RvStreak = {
  length: number;
  from: { matchId: number; opponent: string; date: string | null } | null;
  to: { matchId: number; opponent: string; date: string | null } | null;
};
type RvArcPoint = {
  matchId: number; n: number; opponent: string; result: Result;
  gf: number; ga: number; points: number; cumPoints: number;
};
type RvWindow = { start: number; end: number; points: number } | null;
type ReviewResponse = {
  season: { id: number; name: string; teamName: string | null; leagueName: string | null };
  previousSeason: { id: number; name: string } | null;
  tableLabel: string | null;
  matchesPlayed: number;
  table: { ourPosition: number | null; teams: number } | null;
  upsets: { scalps: RvCard[]; shocks: RvCard[]; scalpMode: 'above' | 'top' };
  runOfPlay: { smashAndGrab: RvCard[]; robbed: RvCard[]; statsMatches: number };
  drama: {
    comebacks: RvCard[]; blownLeads: RvCard[]; lateWinners: RvCard[];
    lateEqualisers: RvCard[]; timelineMatches: number;
  };
  matchOfTheSeason: (RvCard & { score: number; reasons: string[] }) | null;
  arc: { scope: 'league' | 'none' | 'all'; points: RvArcPoint[]; best: RvWindow; worst: RvWindow };
  streaks: Record<'wins' | 'unbeaten' | 'cleanSheets' | 'scoring' | 'winless' | 'losses', RvStreak>;
  awards: Array<{ key: string; title: string; player: string; value: string; note: string }>;
  facts: Array<{ key: string; text: string }>;
  extremes?: { biggestWin: RvCard | null; heaviestDefeat: RvCard | null; highestScoring: RvCard | null };
  halves?: { first: RvSplit; second: RvSplit; verdict: 'improved' | 'faded' | 'steady'; scope: 'league' | 'all' } | null;
  homeAway?: { home: RvSplit; away: RvSplit; neutral: RvSplit | null; tags: string[] };
  months?: Array<RvSplit & { month: string }>;
  bestMonth?: string | null;
  worstMonth?: string | null;
  breakthrough?: Array<{ player: string; playerId: number; kind: 'youth'; apps: number; goals: number; assists: number; rating: number | null }>;
  milestones?: Array<{ player: string; playerId: number; kind: 'apps' | 'goals' | 'assists'; milestone: number; total: number }>;
  goalTiming?: { buckets: Array<{ from: number; to: number; goals: number }>; timed: number; total: number };
  saveRank?: { seasons: number; ranks: Array<{ key: string; label: string; rank: number; of: number; value: string; best: string }> } | null;
  metrics?: Array<{ key: string; label: string; unit: string; current: number | null; previous: number | null; currentN: number; previousN: number; higherIsBetter: boolean }>;
  squad?: SquadRow[];
};
type RvSplit = { played: number; w: number; d: number; l: number; gf: number; ga: number; ppg: number; winRate: number };
type SquadRow = {
  id: number; name: string; position: string | null; secondary_positions: string | null;
  shirt_number: number | null; is_youth: number; nation: string | null;
  apps: number; goals: number; assists: number; rating: number | null;
};

export type SeasonReviewPageProps = {
  seasonId: number | null;
  seasonName: string | null;
  onBack: () => void;
  onSelectPlayer?: (name: string) => void;
  onSelectMatch?: (matchId: number) => void;
};

export function SeasonReviewPage({
  seasonId,
  seasonName,
  onBack,
  onSelectPlayer,
  onSelectMatch,
}: SeasonReviewPageProps) {
  const openCompetition = useOpenCompetition();
  const summaryUrl = seasonId != null ? `/api/seasons/${seasonId}/summary` : null;
  const reviewUrl = seasonId != null ? `/api/seasons/${seasonId}/review` : null;
  const { data, loading } = useFetch<SummaryResponse>(summaryUrl, { persistKey: summaryUrl ?? undefined });
  const { data: review, error: reviewError } = useFetch<ReviewResponse>(reviewUrl, { persistKey: reviewUrl ?? undefined });

  React.useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [seasonId]);

  // /summary always returns an aggregate, even for a season with no matches —
  // treat an empty one as "nothing yet" instead of a page of zeros.
  const current = data?.current && data.current.totalMatches > 0 ? data.current : null;
  const previous = data?.previous ?? null;
  const trophies = data?.trophies ?? [];
  const leaders = data?.competitionLeaders ?? null;
  const { showToast } = useToast();
  const { legacy } = usePreferences();

  const shareCard = () => {
    if (!review || !current) return;
    const accent = getComputedStyle(document.documentElement).getPropertyValue('--team').trim() || null;
    const ok = downloadSeasonReviewCard({
      teamName: review.season.teamName ?? 'Season',
      seasonName: review.season.name,
      accent: accent && accent.startsWith('#') ? accent : null,
      record: { w: current.wins, d: current.draws, l: current.losses, gf: current.goalsFor, ga: current.goalsAgainst },
      position: review.table?.ourPosition ?? null,
      teams: review.table?.teams ?? null,
      trophies: trophies.filter((t) => isTrophyWin(t.result)).map((t) => t.competition),
      topScorer: current.topScorer ? { name: current.topScorer.name, goals: current.topScorer.goals } : null,
      matchOfTheSeason: review.matchOfTheSeason
        ? `${review.matchOfTheSeason.gf}–${review.matchOfTheSeason.ga} vs ${review.matchOfTheSeason.opponent}`
        : null,
      biggestWin: review.extremes?.biggestWin
        ? `${review.extremes.biggestWin.gf}–${review.extremes.biggestWin.ga} vs ${review.extremes.biggestWin.opponent}`
        : null,
      winStreak: review.streaks.wins.length,
      unbeaten: review.streaks.unbeaten.length,
      facts: review.facts.slice(0, 4).map((f) => f.text),
    });
    showToast(ok ? { tone: 'success', message: 'Season card downloaded' } : { tone: 'error', message: 'Could not generate image' });
  };

  return (
    <div style={{ maxWidth: 880, width: '100%', margin: '0 auto' }}>
      <div className={'bcast' + (legacy ? '' : ' rv-b')} style={{ gap: 18, padding: '16px 16px 48px' }}>
        <div>
          <button
            type="button"
            onClick={onBack}
            style={{
              background: 'none', border: 'none', padding: 0, cursor: 'pointer',
              fontSize: 11, fontWeight: 700, letterSpacing: '.14em', textTransform: 'uppercase', color: 'var(--ink-3)',
            }}
          >
            ← Back
          </button>
          <div className="bc-head" style={{ marginTop: 8 }}>
            <div className="min-w-0" style={{ flex: 1 }}>
              <div className="bc-title" style={{ fontSize: 24 }}>Season review</div>
              <div className="bc-desc">
                {seasonName ?? 'Recap'}
                {review?.table?.ourPosition != null && ` · finished ${ordinal(review.table.ourPosition)} of ${review.table.teams}`}
                {previous?.season && ` · vs ${previous.season.name}`}
              </div>
            </div>
            {review && current && (
              <button
                type="button"
                onClick={shareCard}
                title="Download a PNG card of the season"
                style={{
                  height: 34, padding: '0 12px', borderRadius: 9, border: '1px solid var(--line)', flexShrink: 0,
                  background: 'var(--surface-2)', color: 'var(--ink)', fontWeight: 800, fontSize: 12, cursor: 'pointer',
                }}
              >
                📤 Share card
              </button>
            )}
          </div>
        </div>

        {loading && !data ? (
          <div className="hint" style={{ textAlign: 'center', padding: 18 }}>Crunching the season…</div>
        ) : !current ? (
          <div className="hint" style={{ textAlign: 'center', padding: 18 }}>No matches recorded for this season yet.</div>
        ) : (
          <>
            {review?.matchOfTheSeason && (
              <MatchOfTheSeason m={review.matchOfTheSeason} onSelectMatch={onSelectMatch} />
            )}
            {review?.extremes && <Extremes x={review.extremes} onSelectMatch={onSelectMatch} />}

            {trophies.length > 0 && (
              <div className="grp">
                <span className="lab gold">Trophies &amp; results</span>
                <div className="tchips">
                  {trophies.map((t) => {
                    const win = isTrophyWin(t.result);
                    const runnerUp = isTrophyRunnerUp(t.result);
                    const label = TROPHY_RESULT_LABEL[normTrophyResult(t.result)] ?? t.result.replace(/-/g, ' ');
                    const tap = openCompetition ? () => openCompetition(t.competition) : undefined;
                    const Tag: any = tap ? 'button' : 'div';
                    return (
                      <Tag
                        type={tap ? 'button' : undefined}
                        onClick={tap}
                        className={'tchip' + (win ? ' win' : '')}
                        key={t.id}
                        style={tap ? { cursor: 'pointer', textAlign: 'left', font: 'inherit', color: 'inherit' } : undefined}
                      >
                        {win ? (
                          <span className="ti" aria-hidden><TrophyImage competition={t.competition} size={18} /></span>
                        ) : (
                          <span className="ti" aria-hidden>{runnerUp ? '🥈' : '🏅'}</span>
                        )}
                        <div>
                          <div className="tn">{t.competition}</div>
                          <div className="tr">{label}{t.details ? ` · ${t.details}` : ''}</div>
                        </div>
                      </Tag>
                    );
                  })}
                </div>
              </div>
            )}

            {(current.topScorer || current.topAssister || current.topRated) && (
              <div className="grp">
                <span className="lab">Season awards</span>
                <div className="awards">
                  {current.topScorer && <Award role="Top scorer" tint="gold" name={playerDisplayName(current.topScorer.name)} value={current.topScorer.goals} unit="G" onClick={onSelectPlayer ? () => onSelectPlayer(current.topScorer!.name) : undefined} />}
                  {current.topAssister && <Award role="Top assister" tint="blue" name={playerDisplayName(current.topAssister.name)} value={current.topAssister.assists} unit="A" onClick={onSelectPlayer ? () => onSelectPlayer(current.topAssister!.name) : undefined} />}
                  {current.topRated && <Award role="Top rated" tint="purple" name={playerDisplayName(current.topRated.name)} value={current.topRated.avgRating.toFixed(2)} onClick={onSelectPlayer ? () => onSelectPlayer(current.topRated!.name) : undefined} />}
                </div>
              </div>
            )}

            <div className="grp">
              <span className="lab">Season overview</span>
              <div className="kpis c4">
                <div className="kpi"><div className="v">{current.totalMatches}</div><div className="l">Matches</div></div>
                <div className="kpi"><div className="v pos">{current.wins}</div><div className="l">Wins</div></div>
                <div className="kpi"><div className="v">{current.draws}</div><div className="l">Draws</div></div>
                <div className="kpi"><div className="v neg">{current.losses}</div><div className="l">Losses</div></div>
                <div className="kpi"><div className="v">{current.goalsFor}</div><div className="l">GF</div></div>
                <div className="kpi"><div className="v neg">{current.goalsAgainst}</div><div className="l">GA</div></div>
                <div className="kpi"><div className="v pos">{current.cleanSheets}</div><div className="l">Clean</div></div>
                <div className="kpi"><div className="v blue">{current.winRate.toFixed(1)}%</div><div className="l">Win</div></div>
              </div>
            </div>

            <Pair>
            {previous ? (
              <div className="panel">
                <div className="ph"><span className="pt">vs {previous.season.name}</span></div>
                {buildDeltaRows(current, previous.data).map((r) => (
                  <div className="drow" key={r.label}>
                    <div>
                      <div className="dl">{r.label}</div>
                      <div className="dv num">{r.curr}</div>
                      <div className="dp">prev: {r.prev}</div>
                    </div>
                    <span className={'delta ' + (r.positive ? 'up' : r.negative ? 'down' : 'flat')}>
                      {r.positive ? '▲' : r.negative ? '▼' : '—'} {Math.abs(r.delta).toFixed(r.delta % 1 === 0 ? 0 : 2)}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="grp">
                <span className="lab">vs previous season</span>
                <div className="hint" style={{ textAlign: 'center', padding: 14 }}>No earlier season recorded for this team.</div>
              </div>
            )}

            {leaders && Object.keys(leaders).length > 0 && !legacy && (
              <div className="rv-card">
                <div className="rv-h"><span className="rv-ic" aria-hidden>⭐</span><span>Competition leaders</span></div>
                {Object.entries(leaders).map(([comp, cl]) => (
                  <div className="rv-lead" key={comp}>
                    <div className="rv-lead-c"><i style={{ background: competitionAccent(comp) }} />{comp}<span>· {cl.matches} {cl.matches === 1 ? 'match' : 'matches'}</span></div>
                    {([
                      ['Top scorer', 'gold', cl.topScorer?.name, cl.topScorer ? `${cl.topScorer.goals} G` : null],
                      ['Top assister', 'blue', cl.topAssister?.name, cl.topAssister ? `${cl.topAssister.assists} A` : null],
                      ['Top rated', 'purple', cl.topRated?.name, cl.topRated ? cl.topRated.avgRating.toFixed(2) : null],
                    ] as Array<[string, string, string | undefined, string | null]>).map(([role, tint, name, v]) => {
                      const tap = name && onSelectPlayer ? () => onSelectPlayer(name) : undefined;
                      const Tag: any = tap ? 'button' : 'div';
                      return (
                        <Tag key={role} type={tap ? 'button' : undefined} onClick={tap} className="rv-lead-r">
                          <span className={`role ${tint}`}>{role}</span>
                          <span className="nm">{name ? playerDisplayName(name) : '—'}</span>
                          <span className={`val ${tint}`}>{v ?? '—'}</span>
                        </Tag>
                      );
                    })}
                  </div>
                ))}
              </div>
            )}
            {leaders && Object.keys(leaders).length > 0 && legacy && (
              <div className="grp">
                <span className="lab">Competition leaders</span>
                {Object.entries(leaders).map(([comp, cl]) => (
                  <div className="panel" key={comp}>
                    <div className="ph"><span className="pt">{comp}<span className="ct">{cl.matches} matches</span></span></div>
                    <div className="awards" style={{ padding: 11 }}>
                      <Award role="Top scorer" tint="gold" name={cl.topScorer?.name ?? '—'} value={cl.topScorer ? cl.topScorer.goals : '—'} unit={cl.topScorer ? 'G' : undefined} onClick={cl.topScorer && onSelectPlayer ? () => onSelectPlayer(cl.topScorer!.name) : undefined} />
                      <Award role="Top assister" tint="blue" name={cl.topAssister?.name ?? '—'} value={cl.topAssister ? cl.topAssister.assists : '—'} unit={cl.topAssister ? 'A' : undefined} onClick={cl.topAssister && onSelectPlayer ? () => onSelectPlayer(cl.topAssister!.name) : undefined} />
                      <Award role="Top rated" tint="purple" name={cl.topRated?.name ?? '—'} value={cl.topRated ? cl.topRated.avgRating.toFixed(2) : '—'} onClick={cl.topRated && onSelectPlayer ? () => onSelectPlayer(cl.topRated!.name) : undefined} />
                    </div>
                  </div>
                ))}
              </div>
            )}
            </Pair>

            {reviewError && !review && (
              <div className="hint" style={{ textAlign: 'center', padding: 14 }}>Couldn't load the season story: {reviewError}</div>
            )}
            {review && (
              <>
                <SeasonArc review={review} onSelectMatch={onSelectMatch} />
                <Pair>
                {review.halves && <Halves h={review.halves} />}
                {review.homeAway && <HomeAway ha={review.homeAway} />}
                </Pair>
                {review.months && review.months.length > 1 && (
                  <Months months={review.months} best={review.bestMonth ?? null} worst={review.worstMonth ?? null} />
                )}
                <Streaks streaks={review.streaks} onSelectMatch={onSelectMatch} />
                <Upsets review={review} onSelectMatch={onSelectMatch} />
                <Pair>
                <RunOfPlay review={review} onSelectMatch={onSelectMatch} />
                <Drama review={review} onSelectMatch={onSelectMatch} />
                </Pair>
                <Pair>
                {review.goalTiming && review.goalTiming.timed > 0 && <GoalTiming t={review.goalTiming} />}
                {!legacy && review.saveRank && <SaveRank r={review.saveRank} />}
                </Pair>
                {review.squad && review.squad.length >= 11 && <SeasonXI squad={review.squad} />}
                <MoreAwards awards={review.awards} onSelectPlayer={onSelectPlayer} />
                <Pair>
                {review.breakthrough && review.breakthrough.length > 0 && (
                  <Breakthrough rows={review.breakthrough} onSelectPlayer={onSelectPlayer} />
                )}
                {review.milestones && review.milestones.length > 0 && (
                  <Milestones rows={review.milestones} onSelectPlayer={onSelectPlayer} />
                )}
                </Pair>
                {legacy && review.saveRank && <SaveRank r={review.saveRank} />}
                {review.metrics && review.metrics.length > 0 && (
                  <Metrics rows={review.metrics} prevName={review.previousSeason?.name ?? null} />
                )}
                <Facts facts={review.facts} />
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function ordinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

function shortDate(d: string | null): string | null {
  if (!d) return null;
  const m = String(d).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}` : String(d);
}

/** Section header + the one-line rule behind it. */
function Section({
  title,
  rule,
  tone,
  children,
}: {
  title: string;
  rule: React.ReactNode;
  tone?: 'gold';
  children: React.ReactNode;
}) {
  const { legacy } = usePreferences();
  if (!legacy) {
    // Broadcast: one card — an icon tile + title on top, the rule as a
    // footnote under the content. Titles carry their emoji up front.
    const m = /^(\S+)\s+(.*)$/u.exec(title);
    const icon = m && !/^[A-Za-z0-9]/.test(m[1]) ? m[1] : null;
    const text = icon ? m![2] : title;
    return (
      <div className={'rv-card' + (tone === 'gold' ? ' gold' : '')}>
        <div className="rv-h">
          {icon && <span className="rv-ic" aria-hidden>{icon}</span>}
          <span>{text}</span>
        </div>
        {children}
        <div className="rv-rule">{rule}</div>
      </div>
    );
  }
  return (
    <div className="grp">
      <span className={'lab' + (tone === 'gold' ? ' gold' : '')}>{title}</span>
      <div className="hint" style={{ marginTop: -3 }}>ⓘ {rule}</div>
      {children}
    </div>
  );
}

/** Broadcast: two sections side by side on a wide screen; Legacy stacks. */
function Pair({ children }: { children: React.ReactNode }) {
  const { legacy } = usePreferences();
  if (legacy) return <>{children}</>;
  return <div className="rv-pair">{children}</div>;
}

const RESULT_TONE: Record<Result, string> = { W: 'var(--pos)', D: 'var(--ink-3)', L: 'var(--neg)' };

function MatchCard({
  c,
  onSelectMatch,
  compact,
}: {
  key?: React.Key;
  c: RvCard;
  onSelectMatch?: (id: number) => void;
  compact?: boolean;
}) {
  const Tag: any = onSelectMatch ? 'button' : 'div';
  const venue = (c.venue ?? 'home').toLowerCase();
  return (
    <Tag
      type={onSelectMatch ? 'button' : undefined}
      onClick={onSelectMatch ? () => onSelectMatch(c.matchId) : undefined}
      style={{
        display: 'flex', alignItems: 'center', gap: 11, width: '100%', textAlign: 'left',
        padding: compact ? '9px 11px' : '11px 12px', borderRadius: 11, cursor: onSelectMatch ? 'pointer' : 'default',
        background: 'var(--surface-2)', border: '1px solid var(--line-soft)',
        borderLeft: `3px solid ${RESULT_TONE[c.result]}`, color: 'var(--ink)',
      }}
    >
      <div className="num exp" style={{ fontSize: 18, fontWeight: 800, minWidth: 44, textAlign: 'center' }}>
        {c.gf}–{c.ga}
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 800, fontSize: 13.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {venue === 'away' ? '@ ' : 'vs '}{c.opponent}
        </div>
        <div style={{ fontSize: 10.5, color: 'var(--ink-3)', fontWeight: 700, marginTop: 1 }}>
          {[c.competition, shortDate(c.date)].filter(Boolean).join(' · ')}
        </div>
        <div style={{ fontSize: 11.5, color: 'var(--ink-2)', fontWeight: 600, marginTop: 3 }}>{c.note}</div>
      </div>
      {onSelectMatch && <span aria-hidden style={{ color: 'var(--ink-4)', fontWeight: 800 }}>›</span>}
    </Tag>
  );
}

function CardList({
  cards,
  empty,
  onSelectMatch,
}: {
  cards: RvCard[];
  empty: string;
  onSelectMatch?: (id: number) => void;
}) {
  if (cards.length === 0) return <div className="hint" style={{ padding: '4px 2px' }}>{empty}</div>;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
      {cards.map((c) => <MatchCard key={c.matchId} c={c} onSelectMatch={onSelectMatch} compact />)}
    </div>
  );
}

function SubHead({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ fontSize: 11, fontWeight: 800, color: 'var(--ink-2)', marginTop: 4 }}>{children}</div>
  );
}

/* ── Match of the season ── */
function MatchOfTheSeason({
  m,
  onSelectMatch,
}: {
  m: NonNullable<ReviewResponse['matchOfTheSeason']>;
  onSelectMatch?: (id: number) => void;
}) {
  return (
    <Section
      title="🎬 Match of the season"
      tone="gold"
      rule="Drama score: 1 per goal · +2 decided by one goal or level · +3 decided from the 80' · +4 a comeback · +2 opponent finished top-4 · +1 a win. Highest score wins; ties go to more goals."
    >
      <MatchCard c={{ ...m, note: `Score ${m.score} — ${m.reasons.join(' · ')}` }} onSelectMatch={onSelectMatch} />
    </Section>
  );
}

/* ── Season arc — cumulative points, with best / worst 5-match runs ── */
function SeasonArc({ review, onSelectMatch }: { review: ReviewResponse; onSelectMatch?: (id: number) => void }) {
  const { points, best, worst, scope } = review.arc;
  const [hover, setHover] = React.useState<number | null>(null);
  const { legacy } = usePreferences();
  if (scope !== 'league' || points.length < 2) {
    return (
      <Section title="📈 Season arc" rule="Cumulative league points (win 3, draw 1) — league matches only; cups and Europe don't count.">
        <div className="hint" style={{ padding: '4px 2px' }}>
          Fewer than 5 league matches found this season, so there's no points arc. A match counts as a league match when its competition is the season's league.
        </div>
      </Section>
    );
  }
  const W = 640;
  const H = 200;
  const padL = 30;
  const padR = 12;
  const padT = 12;
  const padB = 22;
  const maxY = Math.max(3, points[points.length - 1].cumPoints);
  // Legacy plots a line end to end; Broadcast centres each matchday's bar
  // in its own slot, so marks, bands and hit targets use the same x.
  const x = (i: number) =>
    legacy
      ? padL + (i / (points.length - 1)) * (W - padL - padR)
      : padL + ((W - padL - padR) / points.length) * (i + 0.5);
  const y = (v: number) => padT + (1 - v / maxY) * (H - padT - padB);
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.cumPoints).toFixed(1)}`).join(' ');
  const ticks = [0, Math.round(maxY / 2), maxY];
  const band = (w: RvWindow, fill: string) =>
    w ? (
      <rect
        x={x(w.start) - 4}
        y={padT}
        width={Math.max(8, x(w.end) - x(w.start) + 8)}
        height={H - padT - padB}
        fill={fill}
        rx={4}
      />
    ) : null;
  const h = hover != null ? points[hover] : null;
  const winLabel = (w: RvWindow) =>
    w ? `matches ${w.start + 1}–${w.end + 1} (${points[w.start].opponent} → ${points[w.end].opponent}), ${w.points} pts` : '';

  return (
    <Section
      title="📈 Season arc"
      rule={
        <>
          Cumulative league points (win 3, draw 1), league matches only — cups and Europe don't count — in date order.
          The shaded runs are the best and worst stretch of 5 consecutive matches by points.
        </>
      }
    >
      <div className="panel" style={{ padding: '10px 10px 6px', position: 'relative' }}>
        <svg
          viewBox={`0 0 ${W} ${H}`}
          style={{ width: '100%', height: 'auto', display: 'block' }}
          role="img"
          aria-label={`Cumulative points across ${points.length} matches, ending on ${points[points.length - 1].cumPoints}`}
          onMouseLeave={() => setHover(null)}
        >
          {band(best, 'var(--pos-soft)')}
          {band(worst, 'var(--neg-soft)')}
          {ticks.map((t) => (
            <g key={t}>
              <line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} stroke="var(--line-soft)" strokeWidth={1} />
              <text x={padL - 6} y={y(t) + 3} textAnchor="end" fontSize={9} fill="var(--ink-4)">{t}</text>
            </g>
          ))}
          <text x={padL} y={H - 6} fontSize={9} fill="var(--ink-4)">1</text>
          <text x={W - padR} y={H - 6} textAnchor="end" fontSize={9} fill="var(--ink-4)">{points.length}</text>
          {legacy ? (
            <path d={path} fill="none" stroke="var(--accent)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          ) : (
            // Broadcast: one bar per matchday, height = points so far,
            // coloured by that match's result.
            points.map((p, i) => {
              const slot = (W - padL - padR) / points.length;
              const bw = Math.max(3, slot * 0.72);
              const cx = padL + slot * (i + 0.5);
              return (
                <rect
                  key={'b' + p.matchId}
                  x={cx - bw / 2}
                  y={y(p.cumPoints)}
                  width={bw}
                  height={Math.max(1.5, H - padB - y(p.cumPoints))}
                  rx={2}
                  fill={p.result === 'W' ? 'var(--pos)' : p.result === 'L' ? 'var(--neg)' : 'var(--ink-4)'}
                  opacity={hover == null || hover === i ? 1 : 0.55}
                />
              );
            })
          )}
          {h && hover != null && (
            <>
              <line x1={x(hover)} x2={x(hover)} y1={padT} y2={H - padB} stroke="var(--ink-4)" strokeWidth={1} strokeDasharray="3 3" />
              <circle cx={x(hover)} cy={y(h.cumPoints)} r={4.5} fill={RESULT_TONE[h.result]} stroke="var(--surface)" strokeWidth={2} />
            </>
          )}
          {/* Hit targets — one column per match, wider than the mark. */}
          {points.map((p, i) => (
            <rect
              key={p.matchId}
              x={x(i) - (W - padL - padR) / (points.length - 1) / 2}
              y={0}
              width={(W - padL - padR) / (points.length - 1)}
              height={H}
              fill="transparent"
              style={{ cursor: onSelectMatch ? 'pointer' : 'default' }}
              onMouseEnter={() => setHover(i)}
              onClick={() => { setHover(i); onSelectMatch?.(p.matchId); }}
            />
          ))}
        </svg>
        {h && (
          <div
            style={{
              position: 'absolute', top: 10, right: 12, padding: '5px 9px', borderRadius: 8,
              background: 'var(--surface)', border: '1px solid var(--line)', fontSize: 11.5, fontWeight: 700,
              color: 'var(--ink)', pointerEvents: 'none',
            }}
          >
            #{h.n} {h.result} {h.gf}–{h.ga} vs {h.opponent} · <span className="num">{h.cumPoints} pts</span>
          </div>
        )}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 11, fontWeight: 700, color: 'var(--ink-2)', padding: '6px 4px 2px' }}>
          {best && <span><span aria-hidden style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: 'var(--pos-soft)', border: '1px solid var(--pos)', marginRight: 6 }} />Best run: {winLabel(best)}</span>}
          {worst && <span><span aria-hidden style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: 'var(--neg-soft)', border: '1px solid var(--neg)', marginRight: 6 }} />Worst run: {winLabel(worst)}</span>}
        </div>
      </div>
    </Section>
  );
}

/* ── Streaks ── */
function Streaks({ streaks, onSelectMatch }: { streaks: ReviewResponse['streaks']; onSelectMatch?: (id: number) => void }) {
  const rows: Array<{ k: keyof ReviewResponse['streaks']; label: string; tone: string }> = [
    { k: 'wins', label: 'Wins in a row', tone: 'pos' },
    { k: 'unbeaten', label: 'Unbeaten run', tone: 'pos' },
    { k: 'cleanSheets', label: 'Clean sheets in a row', tone: 'pos' },
    { k: 'scoring', label: 'Scored in every match', tone: 'blue' },
    { k: 'winless', label: 'Without a win', tone: 'neg' },
    { k: 'losses', label: 'Defeats in a row', tone: 'neg' },
  ];
  return (
    <Section title="🔥 Streaks" rule="Longest run of consecutive matches in every competition, in date order. The first longest run wins a tie.">
      <div className="kpis" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(128px, 1fr))' }}>
        {rows.map((r) => {
          const s = streaks[r.k];
          const Tag: any = s.from && onSelectMatch ? 'button' : 'div';
          return (
            <Tag
              key={r.k}
              type={Tag === 'button' ? 'button' : undefined}
              className="kpi"
              onClick={Tag === 'button' ? () => onSelectMatch!(s.from!.matchId) : undefined}
              style={{ cursor: Tag === 'button' ? 'pointer' : 'default', color: 'inherit' }}
            >
              <div className={`v ${r.tone}`}>{s.length}</div>
              <div className="l">{r.label}</div>
              {s.from && s.to && s.length > 1 && (
                <div style={{ fontSize: 9.5, color: 'var(--ink-3)', fontWeight: 600, marginTop: 4, lineHeight: 1.3 }}>
                  {s.from.opponent} → {s.to.opponent}
                </div>
              )}
            </Tag>
          );
        })}
      </div>
    </Section>
  );
}

/* ── Upsets ── */
function Upsets({ review, onSelectMatch }: { review: ReviewResponse; onSelectMatch?: (id: number) => void }) {
  if (!review.table) {
    return (
      <Section title="😱 Upsets" rule="Needs a league table uploaded for this season — opponents are ranked by where they finished.">
        <div className="hint" style={{ padding: '4px 2px' }}>No league table for this season (or your club isn't in it), so upsets can't be judged.</div>
      </Section>
    );
  }
  const { scalps, shocks, scalpMode } = review.upsets;
  return (
    <Section
      title="😱 Upsets"
      rule={
        <>
          Judged by the season's latest uploaded league table{review.tableLabel ? ` (${review.tableLabel})` : ''}, in every competition,
          against teams in that table. Big scalp = a win over a team that finished above you (biggest gap first).
          Shock defeat = a loss to a team that finished 5+ places below you. Top 3 of each.
        </>
      }
    >
      <SubHead>{scalpMode === 'above' ? 'Biggest scalps' : 'Biggest scalps — you finished top, so: wins over the top 4'}</SubHead>
      <CardList cards={scalps} empty="No wins over teams that finished above you." onSelectMatch={onSelectMatch} />
      <SubHead>Shock defeats</SubHead>
      <CardList cards={shocks} empty="No defeats to teams 5+ places below — nothing embarrassing. 👏" onSelectMatch={onSelectMatch} />
    </Section>
  );
}

/* ── Against the run of play ── */
function RunOfPlay({ review, onSelectMatch }: { review: ReviewResponse; onSelectMatch?: (id: number) => void }) {
  const { smashAndGrab, robbed, statsMatches } = review.runOfPlay;
  return (
    <Section
      title="🎲 Against the run of play"
      rule={
        <>
          Uses the matches with xG or possession recorded ({statsMatches} of {review.matchesPlayed}); opponent xG isn't stored.
          Smash &amp; grab = a win with goals ≥ xG + 1.5, or with ≤ 40% possession.
          Robbed = a draw/defeat with xG ≥ goals + 1.5, or a defeat with ≥ 60% possession.
        </>
      }
    >
      <SubHead>Smash &amp; grab wins</SubHead>
      <CardList cards={smashAndGrab} empty="No wins against the run of play." onSelectMatch={onSelectMatch} />
      <SubHead>Robbed</SubHead>
      <CardList cards={robbed} empty="No results that clearly got away." onSelectMatch={onSelectMatch} />
    </Section>
  );
}

/* ── Comebacks & late drama ── */
function Drama({ review, onSelectMatch }: { review: ReviewResponse; onSelectMatch?: (id: number) => void }) {
  const d = review.drama;
  return (
    <Section
      title="⚡ Comebacks & late drama"
      rule={
        <>
          Late winner = the game-winning goal (the one that put you one ahead of the opponent's final total) came from the 80'.
          Comebacks, blown leads and late equalisers need the minute of every goal on both sides — conceded-goal minutes are
          only saved for rival matches, so those were checked in {d.timelineMatches} match{d.timelineMatches === 1 ? '' : 'es'}.
        </>
      }
    >
      <SubHead>Late winners</SubHead>
      <CardList cards={d.lateWinners} empty="No wins settled from the 80th minute." onSelectMatch={onSelectMatch} />
      {(d.comebacks.length > 0 || d.timelineMatches > 0) && (
        <>
          <SubHead>Comebacks</SubHead>
          <CardList cards={d.comebacks} empty="No comebacks in the matches that could be checked." onSelectMatch={onSelectMatch} />
        </>
      )}
      {d.lateEqualisers.length > 0 && (
        <>
          <SubHead>Late equalisers</SubHead>
          <CardList cards={d.lateEqualisers} empty="" onSelectMatch={onSelectMatch} />
        </>
      )}
      {d.blownLeads.length > 0 && (
        <>
          <SubHead>Blown leads</SubHead>
          <CardList cards={d.blownLeads} empty="" onSelectMatch={onSelectMatch} />
        </>
      )}
    </Section>
  );
}

/* ── More awards ── */
function MoreAwards({
  awards,
  onSelectPlayer,
}: {
  awards: ReviewResponse['awards'];
  onSelectPlayer?: (name: string) => void;
}) {
  if (awards.length === 0) return null;
  return (
    <Section title="🏅 More awards" rule="Each award's rule is under its name. An award only appears when someone clears its bar (e.g. 2+ game-winning goals).">
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 8 }}>
        {awards.map((a) => {
          const pair = a.key === 'duo';
          const label = pair
            ? a.player.split(' → ').map((n) => playerDisplayName(n)).join(' → ')
            : playerDisplayName(a.player);
          const Tag: any = !pair && onSelectPlayer ? 'button' : 'div';
          return (
            <Tag
              key={a.key}
              type={Tag === 'button' ? 'button' : undefined}
              className="award"
              onClick={Tag === 'button' ? () => onSelectPlayer!(a.player) : undefined}
              style={{ textAlign: 'left', cursor: Tag === 'button' ? 'pointer' : 'default', color: 'inherit' }}
            >
              <div className="role gold">{a.title}</div>
              <div className="nm">{label}</div>
              <div className="val gold" style={{ fontSize: 15 }}>{a.value}</div>
              <div className="hint" style={{ marginTop: 4 }}>{a.note}</div>
            </Tag>
          );
        })}
      </div>
    </Section>
  );
}

/* ── Biggest results ── */
function Extremes({
  x,
  onSelectMatch,
}: {
  x: NonNullable<ReviewResponse['extremes']>;
  onSelectMatch?: (id: number) => void;
}) {
  if (!x.biggestWin && !x.heaviestDefeat && !x.highestScoring) return null;
  const labels = ['Biggest win', 'Heaviest defeat', 'Highest-scoring'];
  return (
    <Section
      title="📊 Biggest results"
      rule="Biggest win / heaviest defeat = largest goal margin (ties go to more goals scored / conceded). Highest-scoring = most goals in one match (ties go to the better result)."
    >
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 7 }}>
        {[x.biggestWin, x.heaviestDefeat, x.highestScoring].map((c, i) =>
          c ? (
            <div key={labels[i]} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <SubHead>{labels[i]}</SubHead>
              <MatchCard c={c} onSelectMatch={onSelectMatch} compact />
            </div>
          ) : null,
        )}
      </div>
    </Section>
  );
}

function SplitRow({ label, s, tag }: { key?: React.Key; label: string; s: RvSplit; tag?: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 13px', borderTop: '1px solid var(--line-soft)' }}>
      <div style={{ width: 92, fontWeight: 800, fontSize: 12.5, color: 'var(--ink)' }}>{label}{tag}</div>
      <div className="num" style={{ flex: 1, fontSize: 12, fontWeight: 700, color: 'var(--ink-2)' }}>
        {s.played} P · <span style={{ color: 'var(--pos)' }}>{s.w}W</span> {s.d}D <span style={{ color: 'var(--neg)' }}>{s.l}L</span> · {s.gf}–{s.ga}
      </div>
      <div className="num" style={{ textAlign: 'right', minWidth: 76 }}>
        <div style={{ fontWeight: 800, fontSize: 14, color: 'var(--ink)' }}>{s.ppg.toFixed(2)}</div>
        <div style={{ fontSize: 9, fontWeight: 800, letterSpacing: '.08em', color: 'var(--ink-4)', textTransform: 'uppercase' }}>pts / game</div>
      </div>
    </div>
  );
}

function Tag({ children, tone }: { children: React.ReactNode; tone: string }) {
  return (
    <span style={{ marginLeft: 6, fontSize: 9, fontWeight: 800, padding: '1px 6px', borderRadius: 999, color: tone, border: `1px solid ${tone}` }}>
      {children}
    </span>
  );
}

/* ── First half vs second half ── */
function Halves({ h }: { h: NonNullable<ReviewResponse['halves']> }) {
  const verdict = h.verdict === 'improved' ? '📈 Finished stronger' : h.verdict === 'faded' ? '📉 Faded in the second half' : '➖ Steady all season';
  return (
    <Section
      title="🌓 First half vs second half"
      rule={`${h.scope === 'league' ? 'League matches' : 'All matches'} split in two by date (odd count: the extra match goes to the first half). A swing of 0.3+ points per game is a trend; less is steady.`}
    >
      <div className="panel">
        <div style={{ padding: '10px 13px', fontWeight: 800, fontSize: 13.5, color: 'var(--ink)' }}>{verdict}</div>
        <SplitRow label="1st half" s={h.first} />
        <SplitRow label="2nd half" s={h.second} />
      </div>
    </Section>
  );
}

/* ── Home vs away ── */
function HomeAway({ ha }: { ha: NonNullable<ReviewResponse['homeAway']> }) {
  return (
    <Section
      title="🏟️ Home vs away"
      rule="Every competition, by the venue saved on the match. Fortress = 70%+ wins at home (5+ home games). Road warriors = more points per game away than at home; Travel sickness = a point per game or more worse away (5+ games each)."
    >
      <div className="panel">
        {ha.tags.length > 0 && (
          <div style={{ padding: '10px 13px', display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {ha.tags.map((t) => (
              <span key={t} style={{ fontSize: 11, fontWeight: 800, padding: '3px 9px', borderRadius: 999, background: 'var(--accent-soft)', color: 'var(--ink)' }}>
                {t === 'Fortress' ? '🏰 ' : t === 'Road warriors' ? '🚌 ' : '🤢 '}{t}
              </span>
            ))}
          </div>
        )}
        <SplitRow label="Home" s={ha.home} />
        <SplitRow label="Away" s={ha.away} />
        {ha.neutral && <SplitRow label="Neutral" s={ha.neutral} />}
      </div>
    </Section>
  );
}

/* ── Month by month ── */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function monthLabel(k: string): string {
  const [y, m] = k.split('-');
  return `${MONTHS[Number(m) - 1] ?? m} ${y.slice(2)}`;
}
function Months({
  months,
  best,
  worst,
}: {
  months: NonNullable<ReviewResponse['months']>;
  best: string | null;
  worst: string | null;
}) {
  return (
    <Section
      title="🗓️ Month by month"
      rule="Matches with a date, grouped by calendar month. Best / worst month = highest / lowest points per game among months with 3+ matches (ties on goal difference)."
    >
      <div className="panel">
        {months.map((m) => (
          <SplitRow
            key={m.month}
            label={monthLabel(m.month)}
            s={m}
            tag={m.month === best ? <Tag tone="var(--pos)">BEST</Tag> : m.month === worst ? <Tag tone="var(--neg)">WORST</Tag> : undefined}
          />
        ))}
      </div>
    </Section>
  );
}

/* ── Goal timing — columns per 15 minutes ── */
function GoalTiming({ t }: { t: NonNullable<ReviewResponse['goalTiming']> }) {
  const max = Math.max(1, ...t.buckets.map((b) => b.goals));
  const peak = t.buckets.reduce((a, b) => (b.goals > a.goals ? b : a), t.buckets[0]);
  return (
    <Section
      title="⏱️ When we score"
      rule={`Our goals by 15-minute slice, from the minute saved on each goal (${t.timed} of ${t.total} goals have one). Stoppage time counts in the slice it belongs to (45+ → 31–45, 90+ → 76–90).`}
    >
      <div className="panel" style={{ padding: '14px 13px 10px' }}>
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8, height: 120 }}>
          {t.buckets.map((b) => (
            <div key={b.from} title={`${b.from}'–${b.to}': ${b.goals} goal${b.goals === 1 ? '' : 's'}`} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', height: '100%' }}>
              <div className="num" style={{ fontSize: 11, fontWeight: 800, color: 'var(--ink-2)', marginBottom: 3 }}>{b.goals}</div>
              <div style={{ width: '100%', maxWidth: 46, height: `${(b.goals / max) * 88}%`, minHeight: b.goals ? 4 : 1, background: 'var(--accent)', borderRadius: '4px 4px 0 0', opacity: b === peak && b.goals > 0 ? 1 : 0.55 }} />
            </div>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 5, borderTop: '1px solid var(--line)' }}>
          {t.buckets.map((b) => (
            <div key={b.from} className="num" style={{ flex: 1, textAlign: 'center', fontSize: 9.5, fontWeight: 700, color: 'var(--ink-3)', paddingTop: 4 }}>
              {b.from}–{b.to}
            </div>
          ))}
        </div>
        {peak.goals > 0 && (
          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--ink-2)', marginTop: 8 }}>
            Most dangerous: {peak.from}'–{peak.to}' ({Math.round((peak.goals / Math.max(1, t.timed)) * 100)}% of timed goals)
          </div>
        )}
      </div>
    </Section>
  );
}

/* ── Team of the season — the Squad tab's Best XI engine on this season ── */
function SeasonXI({ squad }: { squad: SquadRow[] }) {
  const slots = React.useMemo(() => {
    const players: XIPlayer[] = squad.map((p) => ({
      id: p.id,
      name: p.name,
      pos: p.position ? p.position.toUpperCase() : null,
      pos2: (p.secondary_positions ?? '').split(',').map((x) => x.trim().toUpperCase()).filter(Boolean),
      apps: p.apps,
      rating: p.rating ?? 0,
      shirt: p.shirt_number,
      goals: p.goals,
      assists: p.assists,
      youth: p.is_youth === 1,
      nation: p.nation,
    }));
    return pickXI('4-3-3', players);
  }, [squad]);
  return (
    <Section
      title="⭐ Team of the season"
      rule="4-3-3 picked by the same engine as the Squad tab's Best XI, on this season only: regulars (10+ apps) first by average rating, each placed in their main position, then a secondary position, then the same line; gaps go to the best remaining player."
    >
      <div className="panel" style={{ padding: 10 }}>
        <div style={{ fontSize: 11, fontWeight: 800, color: 'var(--ink-3)', margin: '0 2px 8px' }}>Average rating {avgOf(slots)}</div>
        <Pitch slots={slots} activeIdx={null} />
      </div>
    </Section>
  );
}

/* ── Breakthrough ── */
function Breakthrough({
  rows,
  onSelectPlayer,
}: {
  rows: NonNullable<ReviewResponse['breakthrough']>;
  onSelectPlayer?: (name: string) => void;
}) {
  return (
    <Section
      title="🌱 Breakthrough of the season"
      rule="Youth players only (marked youth on the player), with 5+ apps. Ranked by average rating, then goals + assists. New signings have their own award (Signing of the season) under More awards."
    >
      <div className="panel">
        {rows.map((b, i) => (
          <PlayerLine
            key={b.playerId}
            first={i === 0}
            name={b.player}
            onSelectPlayer={onSelectPlayer}
            badge="YOUTH"
            meta={`${b.apps} apps · ${b.goals}G ${b.assists}A${b.rating != null ? ` · ${b.rating.toFixed(2)}` : ''}`}
          />
        ))}
      </div>
    </Section>
  );
}

function PlayerLine({
  name,
  meta,
  badge,
  first,
  onSelectPlayer,
}: {
  key?: React.Key;
  name: string;
  meta: string;
  badge?: string;
  first: boolean;
  onSelectPlayer?: (name: string) => void;
}) {
  const Tag2: any = onSelectPlayer ? 'button' : 'div';
  return (
    <Tag2
      type={onSelectPlayer ? 'button' : undefined}
      onClick={onSelectPlayer ? () => onSelectPlayer(name) : undefined}
      style={{
        display: 'flex', alignItems: 'center', gap: 10, width: '100%', textAlign: 'left', padding: '10px 13px',
        background: 'transparent', border: 'none', borderTop: first ? undefined : '1px solid var(--line-soft)',
        color: 'var(--ink)', cursor: onSelectPlayer ? 'pointer' : 'default',
      }}
    >
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 800, fontSize: 13.5 }}>
          {playerDisplayName(name)}
          {badge && <span style={{ marginLeft: 7, fontSize: 9, fontWeight: 800, letterSpacing: '.06em', color: 'var(--gold)' }}>{badge}</span>}
        </div>
        <div className="num" style={{ fontSize: 11, color: 'var(--ink-3)', fontWeight: 700, marginTop: 1 }}>{meta}</div>
      </div>
      {onSelectPlayer && <span aria-hidden style={{ color: 'var(--ink-4)', fontWeight: 800 }}>›</span>}
    </Tag2>
  );
}

/* ── Milestones ── */
function Milestones({
  rows,
  onSelectPlayer,
}: {
  rows: NonNullable<ReviewResponse['milestones']>;
  onSelectPlayer?: (name: string) => void;
}) {
  const word = { apps: 'appearances', goals: 'goals', assists: 'assists' } as const;
  return (
    <Section
      title="🎖️ Milestones"
      rule="Save totals (every season of this save up to and including this one) that crossed a round number during this season — apps 50/100/150/200/250/300/400/500, goals 25/50/75/100/150/200/250/300, assists 25/50/75/100/150/200. Only the highest one crossed is shown."
    >
      <div className="panel">
        {rows.map((m, i) => (
          <PlayerLine
            key={`${m.playerId}-${m.kind}`}
            first={i === 0}
            name={m.player}
            onSelectPlayer={onSelectPlayer}
            meta={`Reached ${m.milestone} ${word[m.kind]} for the save — now on ${m.total}`}
          />
        ))}
      </div>
    </Section>
  );
}

/* ── Where the season ranks in the save ── */
function SaveRank({ r }: { r: NonNullable<ReviewResponse['saveRank']> }) {
  return (
    <Section
      title="📚 Against the save's other seasons"
      rule={`This season ranked against all ${r.seasons} seasons of the save that have matches, every competition. Equal values share a rank.`}
    >
      <div className="panel">
        {r.ranks.map((x, i) => (
          <div key={x.key} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 13px', borderTop: i ? '1px solid var(--line-soft)' : undefined }}>
            <div className="num exp" style={{ minWidth: 42, fontWeight: 800, fontSize: 17, color: x.rank === 1 ? 'var(--gold)' : 'var(--ink)' }}>
              {ordinal(x.rank)}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 800, fontSize: 13 }}>{x.label} · <span className="num">{x.value}</span></div>
              <div style={{ fontSize: 11, color: 'var(--ink-3)', fontWeight: 600 }}>
                {x.rank === 1 ? `Best of ${x.of} seasons` : `of ${x.of} · best: ${x.best}`}
              </div>
            </div>
          </div>
        ))}
      </div>
    </Section>
  );
}

/* ── Match stats vs last season ── */
function Metrics({
  rows,
  prevName,
}: {
  rows: NonNullable<ReviewResponse['metrics']>;
  prevName: string | null;
}) {
  const fmt = (v: number | null, unit: string) => (v == null ? '—' : unit === '%' ? `${v.toFixed(1)}%` : v.toFixed(2));
  return (
    <Section
      title="📐 Match stats"
      rule={`Per-match averages over the matches that have the stat recorded (a 0 counts as not recorded)${prevName ? `, against ${prevName}` : ''}. The arrow is green when the change is in the good direction.`}
    >
      <div className="panel rv-metrics">
        {rows.map((m, i) => {
          const delta = m.current != null && m.previous != null ? m.current - m.previous : null;
          const good = delta != null && (m.higherIsBetter ? delta > 0 : delta < 0);
          const bad = delta != null && (m.higherIsBetter ? delta < 0 : delta > 0);
          return (
            <div key={m.key} className="drow" style={{ borderTop: i ? undefined : 'none' }}>
              <div>
                <div className="dl">{m.label}</div>
                <div className="dv num">{fmt(m.current, m.unit)}</div>
                <div className="dp">
                  {m.currentN} match{m.currentN === 1 ? '' : 'es'}
                  {m.previous != null ? ` · prev: ${fmt(m.previous, m.unit)}` : ''}
                </div>
              </div>
              {delta != null && (
                <span className={'delta ' + (good ? 'up' : bad ? 'down' : 'flat')}>
                  {delta > 0 ? '▲' : delta < 0 ? '▼' : '—'} {Math.abs(delta).toFixed(m.unit === '%' ? 1 : 2)}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </Section>
  );
}

/* ── Did you know ── */
function Facts({ facts }: { facts: ReviewResponse['facts'] }) {
  if (facts.length === 0) return null;
  return (
    <Section title="💡 Did you know?" rule="Only facts that clear their bar show up — e.g. 3+ clean sheets, a scoreline seen 3+ times, a scorer with 3+ scoring games and no defeat.">
      <div className="panel">
        {facts.map((f, i) => (
          <div
            key={f.key}
            style={{
              padding: '10px 13px', fontSize: 13, fontWeight: 600, color: 'var(--ink)',
              borderTop: i ? '1px solid var(--line-soft)' : undefined,
            }}
          >
            {f.text}
          </div>
        ))}
      </div>
    </Section>
  );
}

function Award({
  role,
  tint,
  name,
  value,
  unit,
  onClick,
}: {
  role: string;
  tint: 'gold' | 'blue' | 'purple';
  name: string;
  value: React.ReactNode;
  unit?: string;
  onClick?: () => void;
}) {
  const Tag: any = onClick ? 'button' : 'div';
  return (
    <Tag type={onClick ? 'button' : undefined} className="award" onClick={onClick}>
      <div className={`role ${tint}`}>{role}</div>
      <div className="nm">{name}</div>
      <div className={`val ${tint}`}>{value}{unit && <small>{unit}</small>}</div>
    </Tag>
  );
}

function buildDeltaRows(
  current: SeasonAggregate,
  prev: SeasonAggregate,
): Array<{ label: string; curr: string; prev: string; delta: number; positive: boolean; negative: boolean }> {
  const gpm = (s: SeasonAggregate) => (s.totalMatches > 0 ? s.goalsFor / s.totalMatches : 0);
  const cpm = (s: SeasonAggregate) => (s.totalMatches > 0 ? s.goalsAgainst / s.totalMatches : 0);
  const raw: Array<{ label: string; curr: string; prev: string; delta: number; invert?: boolean }> = [
    { label: 'Win rate', curr: `${current.winRate.toFixed(1)}%`, prev: `${prev.winRate.toFixed(1)}%`, delta: current.winRate - prev.winRate },
    { label: 'Goals / match', curr: gpm(current).toFixed(2), prev: gpm(prev).toFixed(2), delta: gpm(current) - gpm(prev) },
    { label: 'Conceded / match', curr: cpm(current).toFixed(2), prev: cpm(prev).toFixed(2), delta: cpm(current) - cpm(prev), invert: true },
    { label: 'Avg possession', curr: `${current.avgPossession.toFixed(1)}%`, prev: `${prev.avgPossession.toFixed(1)}%`, delta: current.avgPossession - prev.avgPossession },
    { label: 'Avg xG', curr: current.avgXg.toFixed(2), prev: prev.avgXg.toFixed(2), delta: current.avgXg - prev.avgXg },
    { label: 'Clean sheets', curr: String(current.cleanSheets), prev: String(prev.cleanSheets), delta: current.cleanSheets - prev.cleanSheets },
  ];
  return raw.map((r) => ({
    label: r.label,
    curr: r.curr,
    prev: r.prev,
    delta: r.delta,
    positive: r.invert ? r.delta < 0 : r.delta > 0,
    negative: r.invert ? r.delta > 0 : r.delta < 0,
  }));
}
