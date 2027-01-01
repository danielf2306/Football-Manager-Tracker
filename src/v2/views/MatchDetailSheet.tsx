import * as React from 'react';
import { ClaudeTextBody, ClaudeProgress, ClaudeError } from '../components/ClaudeText';
import { LINE, lineOf } from '../lib/squadPositions';
import '../styles/home.css';
import { usePreferences } from '../hooks/PreferencesProvider';
import { Sheet, SheetTitle, SheetDescription, SheetCloseButton } from '@/src/components/ui/Sheet';
import { useOpenStadium, useOpenCompetition } from '../hooks/PlayerNav';
import { LabelTiny } from '@/src/components/ui/LabelTiny';
import { ConfirmDialog } from '@/src/components/ui/ConfirmDialog';
import { Select } from '@/src/components/ui/Select';
import { ALL_KNOWN_COMPETITIONS } from '@/src/leagues';
import { useToast } from '../hooks/ToastProvider';
import { useFetch } from '../hooks/useFetch';
import { Ring } from '../components/motion';
import { clubAccent } from '../lib/clubColor';
import { competitionAccent } from '../lib/competitionColor';
import { ClubCrest } from '../components/ClubCrest';
import { sanitizeTeamStats, comparisonRows } from '@/src/matchTeamStats';
import { sanitizePlayerStats, playerStatColumns, formatPlayerStat, playerStatGroups, playerStatSummary, type PlayerStatLine } from '@/src/playerMatchStats';
import { sanitizeEventStats, formatEventStats, GOAL_TYPE_LABEL, ASSIST_TYPE_LABEL, type EventStats, type GoalType, type AssistType } from '@/src/matchEventStats';
import { TeamComparisonCard } from '../components/TeamComparisonCard';
import { PlayerAvatar } from '../components/PlayerAvatar';
import { playerDisplayName, usePlayerFullNameVersion } from '../lib/playerDisplay';
import { matchTimeline, type OppositionGoal } from '../lib/matchTimeline';
import { resultLine } from '@/src/matchDecided';

/* ──────────────────────────────────────────────────────────────────────────
   MatchDetailSheet — slides up (mobile) / in (desktop) when a match is
   tapped. Pulls the row from the season-stats payload we already cache —
   no extra fetch needed because /api/seasons/:id/stats already returns
   per-match goal_events, player_stats, and team metrics.
   ────────────────────────────────────────────────────────────────────── */

export type GoalEvent = {
  id: number;
  player_name: string;
  minute: number;
  is_own_goal: boolean;
  is_penalty: boolean;
  assist_player_name: string | null;
};

export type MatchPlayerStat = {
  player_id: number;
  name: string;
  goals: number;
  assists: number;
  rating: number;
  yellow_cards: number;
  red_cards: number;
  /** In-game plugin matches only (null for screenshot uploads). */
  minutes_played?: number | null;
  started?: number | null;
  sub_on_minute?: number | null;
  sub_off_minute?: number | null;
  /** Card minutes from the report's Player Stats screen (in-game plugin). */
  yellow_card_minute?: number | null;
  red_card_minute?: number | null;
  /** Position played in this match ("ST", "DM" …) when recorded. */
  position?: string | null;
};

export type FullMatch = {
  id: number;
  opponent: string;
  competition: string;
  goals_for: number;
  goals_against: number;
  /** How it was settled beyond 90' (src/matchDecided.ts). */
  extra_time?: number | null;
  pens_for?: number | null;
  pens_against?: number | null;
  match_date: string | null;
  venue: 'home' | 'away' | 'neutral';
  possession?: number;
  xg?: number;
  oppda?: number;
  shot_conversion?: number;
  total_shots?: number;
  shots_on_target?: number;
  penalties_won?: number;
  penalties_scored?: number;
  corners?: number;
  fouls?: number;
  crosses_completed?: number;
  crosses_total?: number;
  clear_cut_chances?: number;
  pass_accuracy?: number;
  woodwork?: number;
  final_third_passes?: number;
  offsides?: number;
  own_goals?: number;
  opponent_manager?: string | null;
  /** 1 = the name came from the season's other meetings with the club (src/managerFill.ts). */
  manager_inferred?: number | null;
  opponent_formation?: string | null;
  stadium?: string | null;
  goal_events?: GoalEvent[];
  /** Their scorers (match_opposition_goals). */
  opposition_goal_events?: OppositionGoal[];
  player_stats?: MatchPlayerStat[];
  /** Both teams' stats from FM's match report (in-game plugin) — JSON. */
  fm_team_stats?: string | null;
};

export type MatchDetailSheetProps = {
  match: FullMatch | null;
  clubName: string | null;
  /** Player name → shirt number, for the squad chips. */
  shirtByName?: Record<string, number>;
  /** Player name → registered position (fallback for the row's position tag). */
  positionByName?: Record<string, string>;
  /** Team (lower-case) → league position + points, for the hero chips. */
  tablePositions?: Record<string, { position: number; points: number }>;
  /** League matchday of this match (null for cups). */
  matchday?: number | null;
  onClose: () => void;
  /**
   * Invoked after a successful edit so the parent can invalidate the
   * stats cache (which then propagates fresh data back into this sheet
   * via the `match` prop).
   */
  onMatchUpdated?: () => void;
  /** Same as onMatchUpdated but fires after a destructive delete. */
  onMatchDeleted?: () => void;
  /** Fired when the user taps a player's name in the timeline or roster.
   *  Wires to the parent's PlayerProfileSheet. */
  onSelectPlayer?: (name: string) => void;
  /** Fired when the user taps the opponent name in the header (future) or
   *  the manager's coached-clubs. Wires to the parent's TeamProfileSheet. */
  onSelectTeam?: (name: string) => void;
  /** Fired when the user taps the opponent manager. Wires to the parent's
   *  ManagerProfileSheet. */
  onSelectManager?: (name: string) => void;
};

export function MatchDetailSheet({
  match: matchProp,
  clubName,
  shirtByName,
  positionByName,
  tablePositions,
  matchday,
  onClose,
  onMatchUpdated,
  onMatchDeleted,
  onSelectPlayer,
  onSelectTeam,
  onSelectManager,
}: MatchDetailSheetProps) {
  // What the last save wrote, shown until the refetched match arrives: an
  // Edit opened before the list reloads would otherwise start from the old
  // values and send them back (a formation just typed came back empty, and
  // the server then filled in the manager's usual one).
  const [saved, setSaved] = React.useState<Partial<FullMatch> | null>(null);
  React.useEffect(() => { setSaved(null); }, [matchProp]);
  const match = React.useMemo(
    () => (matchProp && saved ? { ...matchProp, ...saved } as typeof matchProp : matchProp),
    [matchProp, saved],
  );
  const open = match !== null;
  const [editing, setEditing] = React.useState(false);
  const [confirmingDelete, setConfirmingDelete] = React.useState(false);
  const [deleting, setDeleting] = React.useState(false);
  const { showToast } = useToast();

  // Reset edit mode any time we open a different match (or close).
  const matchId = match?.id ?? null;
  React.useEffect(() => {
    setEditing(false);
    setConfirmingDelete(false);
  }, [matchId]);

  const handleDelete = async () => {
    if (!match || deleting) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/matches/${match.id}`, { method: 'DELETE' });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || `HTTP ${res.status}`);
      }
      setConfirmingDelete(false);
      onMatchDeleted?.();
      onClose();
      showToast({ tone: 'success', message: 'Match deleted' });
    } catch (e: any) {
      showToast({ tone: 'error', message: e.message || 'Delete failed' });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      desktopWidth={460}
      ariaLabel="Match details"
      header={
        match && (
          <>
            <div className="min-w-0">
              <SheetTitle>{editing ? 'Edit match' : 'Match details'}</SheetTitle>
              <SheetDescription>
                <CompetitionHeaderLink name={match.competition} />
                {match.match_date && ` · ${formatDate(match.match_date)}`}
              </SheetDescription>
            </div>
            {!editing && (
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setEditing(true)}
                  className="text-[11px] uppercase tracking-widest font-semibold text-[color:var(--ink-2)] hover:text-[color:var(--ink)] px-2 py-1 rounded-md border border-[color:var(--line)] hover:border-[color:var(--accent)]"
                  aria-label="Edit match"
                >
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmingDelete(true)}
                  className="text-[11px] uppercase tracking-widest font-semibold text-rose-300 hover:text-[color:var(--ink)] px-2 py-1 rounded-md border border-rose-500/40 hover:bg-rose-500/10"
                  aria-label="Delete match"
                >
                  Delete
                </button>
              </div>
            )}
            <SheetCloseButton>✕</SheetCloseButton>
          </>
        )
      }
    >
      {match && !editing && (
        <MatchDetailBody
          match={match}
          clubName={clubName}
          shirtByName={shirtByName}
          positionByName={positionByName}
          tablePositions={tablePositions}
          matchday={matchday}
          onSelectPlayer={onSelectPlayer}
          onSelectTeam={onSelectTeam}
          onSelectManager={onSelectManager}
        />
      )}
      {match && editing && (
        <EditMatchForm
          match={match}
          onCancel={() => setEditing(false)}
          onSaved={(written) => {
            setSaved(written);
            setEditing(false);
            onMatchUpdated?.();
          }}
        />
      )}

      {match && (
        <ConfirmDialog
          open={confirmingDelete}
          onClose={() => setConfirmingDelete(false)}
          onConfirm={handleDelete}
          tone="destructive"
          icon="🗑"
          title="Delete this match?"
          description={`${match.opponent} · ${match.goals_for}-${match.goals_against}. This also removes player ratings and goal events recorded against it.`}
          confirmLabel={deleting ? 'Deleting…' : 'Delete'}
        />
      )}
    </Sheet>
  );
}

function MatchDetailBody({
  match,
  clubName,
  shirtByName,
  positionByName,
  tablePositions,
  matchday,
  onSelectPlayer,
  onSelectTeam,
  onSelectManager,
}: {
  match: FullMatch;
  clubName: string | null;
  shirtByName?: Record<string, number>;
  positionByName?: Record<string, string>;
  tablePositions?: Record<string, { position: number; points: number }>;
  matchday?: number | null;
  onSelectPlayer?: (name: string) => void;
  onSelectTeam?: (name: string) => void;
  onSelectManager?: (name: string) => void;
}) {
  const us = clubName ?? 'You';
  const oppAccent = clubAccent(match.opponent);
  const { legacy } = usePreferences();

  // Full squad, best-rated first; MOTM = the top-rated player with a real rating.
  const squad = React.useMemo(
    () => (match.player_stats ?? []).slice().sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0)),
    [match.player_stats],
  );
  const motmId = squad.length > 0 && squad[0].rating > 0 ? squad[0].player_id : null;

  // FM's other per-player numbers (fm_stats), when a report carried them —
  // shown on each player's row in the squad list.
  const { data: fmData } = useFetch<FmMatchExtras>(
    match.id != null ? `/api/matches/${match.id}/fm-player-stats` : null,
  );
  // The plugin's commentary counts per player (event_stats).
  const eventStats = React.useMemo(() => {
    const byId = new Map<number, EventStats>();
    for (const [id, v] of Object.entries(fmData?.events ?? {})) {
      const s = sanitizeEventStats(v);
      if (s) byId.set(Number(id), s);
    }
    return byId;
  }, [fmData]);
  const info = fmData?.info ?? null;
  const facts = info ? [
    info.attendance != null ? `${info.attendance.toLocaleString('en-US')} fans` : null,
    info.weather,
  ].filter(Boolean).join(' · ') : '';
  const fmStats = React.useMemo(() => {
    const byId = new Map<number, PlayerStatLine>();
    for (const p of squad) {
      const line = sanitizePlayerStats(fmData?.players?.[String(p.player_id)] ?? null);
      if (line) byId.set(p.player_id, line);
    }
    return { byId, cols: playerStatColumns([...byId.values()]) };
  }, [squad, fmData]);

  // Key moments: our goals and theirs, by minute.
  const timeline = React.useMemo(
    () => matchTimeline(match.goal_events, match.opposition_goal_events),
    [match.goal_events, match.opposition_goal_events],
  );

  // Performance metrics — rings only; the advanced-stats tiles live in
  // their own component (AdvancedStatsSection) which pulls directly from
  // `match` so we don't have to parallel-maintain field lists here.
  const poss = num(match.possession);
  const pass = num(match.pass_accuracy);
  const xg = num(match.xg);
  const hasPerf =
    poss +
      pass +
      xg +
      num(match.total_shots) +
      num(match.shots_on_target) +
      num(match.oppda) +
      num(match.corners) +
      num(match.fouls) >
    0;

  return (
    <div className="p-4 flex flex-col gap-4" style={{ fontFamily: 'var(--font-sans)' }}>
      {/* Broadcast scoreboard hero (legacy keeps the editorial line below). */}
      {!legacy && (
        <div className="bc rounded-2xl border mh-hero" style={{ background: 'var(--surface)', borderColor: 'var(--line-soft)' }}>
          <div className="bc-top">
            <span className="comp" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <span aria-hidden style={{ width: 6, height: 6, borderRadius: '50%', background: competitionAccent(match.competition) }} />
              {match.competition}
              {matchday != null && <span style={{ color: 'var(--ink-3)' }}> · Matchday {matchday}</span>}
            </span>
            <span className="vn">{match.venue === 'home' ? 'Home' : match.venue === 'neutral' ? 'Neutral' : 'Away'}</span>
          </div>
          <div className="bc-main">
            <div className="bc-team">
              <ClubCrest name={us} size={46} radius={14} fontSize={15} className="fmx-exp" />
              <div className="bc-tn" style={{ color: 'var(--accent-strong, var(--accent))' }}>{us}</div>
              <HeroPos p={tablePositions?.[us.toLowerCase()]} me />
            </div>
            <div className="bc-score">
              {match.goals_for}
              <span className="bc-dash">–</span>
              {match.goals_against}
            </div>
            <div className="bc-team">
              <ClubCrest name={match.opponent} size={46} radius={14} fontSize={15} className="fmx-exp" />
              {onSelectTeam ? (
                <button
                  type="button"
                  onClick={() => onSelectTeam(match.opponent)}
                  className="bc-tn fmx-club-name"
                  title={`Open ${match.opponent} profile`}
                  style={{ ['--club-h' as never]: oppAccent.h, ['--club-s' as never]: oppAccent.s, background: 'transparent', border: 0, padding: 0, fontFamily: 'inherit', cursor: 'pointer' }}
                >
                  {match.opponent}
                </button>
              ) : (
                <div className="bc-tn fmx-club-name" style={{ ['--club-h' as never]: oppAccent.h, ['--club-s' as never]: oppAccent.s }}>{match.opponent}</div>
              )}
              <HeroPos p={tablePositions?.[match.opponent.toLowerCase()]} />
            </div>
          </div>
          {(() => {
            const r = resultLine(match);
            return <div className={'bc-result ' + (r.tone === 'W' ? 'bc-win' : r.tone === 'L' ? 'bc-loss' : 'bc-draw')}>{r.text}</div>;
          })()}
          <div className="text-[12.5px] font-semibold text-center" style={{ color: 'var(--ink-3)', padding: '10px 14px 12px' }}>
            {buildSubline(match, squad)}
            <StadiumLink name={matchStadiumName(match)} />
          </div>
        </div>
      )}

      {/* Editorial header — your club in accent, opponent in its club colour. */}
      {legacy && <div>
        <CompetitionEyebrow name={match.competition} />
        <div
          className="fmx-exp"
          style={{ fontSize: 23, fontWeight: 800, lineHeight: 1.15, marginTop: 8, letterSpacing: '-0.01em', color: 'var(--ink)', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}
        >
          <ClubCrest name={us} size={28} radius={8} fontSize={11} />
          <span style={{ color: 'var(--accent-strong, var(--accent))' }}>{us}</span>
          <span className="fmx-num">
            {match.goals_for}–{match.goals_against}
          </span>
          <ClubCrest name={match.opponent} size={28} radius={8} fontSize={11} />
          {onSelectTeam ? (
            <button
              type="button"
              onClick={() => onSelectTeam(match.opponent)}
              className="fmx-club-name"
              title={`Open ${match.opponent} profile — change colour, view H2H`}
              style={{
                ['--club-h' as never]: oppAccent.h,
                ['--club-s' as never]: oppAccent.s,
                background: 'transparent',
                border: 0,
                padding: 0,
                font: 'inherit',
                cursor: 'pointer',
                textDecoration: 'underline',
                textDecorationColor: 'transparent',
                textUnderlineOffset: 4,
                transition: 'text-decoration-color 120ms',
              }}
              onMouseEnter={(e) => (e.currentTarget.style.textDecorationColor = 'currentColor')}
              onMouseLeave={(e) => (e.currentTarget.style.textDecorationColor = 'transparent')}
            >
              {match.opponent}
            </button>
          ) : (
            <span className="fmx-club-name" style={{ ['--club-h' as never]: oppAccent.h, ['--club-s' as never]: oppAccent.s }}>
              {match.opponent}
            </span>
          )}
        </div>
        <div className="text-[12.5px] font-semibold" style={{ color: 'var(--ink-3)', marginTop: 6 }}>
          {buildSubline(match, squad)}
          <StadiumLink name={matchStadiumName(match)} />
        </div>
      </div>}

      {/* Opponent context — coach, formation and (when set) club link. */}
      {(match.opponent_manager || match.opponent_formation) && (
        <section>
          <SecLabel>{match.opponent} · in charge</SecLabel>
          <div
            className="rounded-2xl border"
            style={{ background: 'var(--surface)', borderColor: 'var(--line-soft)', padding: '11px 14px', display: 'flex', flexWrap: 'wrap', gap: 14 }}
          >
            {match.opponent_manager && (
              <div style={{ flex: '1 1 140px', minWidth: 0 }}>
                <div style={{ fontSize: 9.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.06em', color: 'var(--ink-3)', marginBottom: 3 }}>
                  Manager
                </div>
                {onSelectManager ? (
                  <button
                    type="button"
                    onClick={() => onSelectManager(match.opponent_manager as string)}
                    className="fmx-press"
                    style={{ background: 'transparent', border: 0, padding: 0, textAlign: 'left', color: 'var(--ink)', fontWeight: 700, fontSize: 14, cursor: 'pointer' }}
                  >
                    {match.opponent_manager}
                  </button>
                ) : (
                  <div style={{ color: 'var(--ink)', fontWeight: 700, fontSize: 14 }}>{match.opponent_manager}</div>
                )}
                {Number(match.manager_inferred) === 1 && (
                  <div style={{ fontSize: 11, color: 'var(--ink-3)', marginTop: 2 }}>From the other meetings this season</div>
                )}
              </div>
            )}
            {match.opponent_formation && (
              <div style={{ flex: '1 1 100px', minWidth: 0 }}>
                <div style={{ fontSize: 9.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.06em', color: 'var(--ink-3)', marginBottom: 3 }}>
                  Formation
                </div>
                <div className="fmx-num" style={{ color: 'var(--ink)', fontWeight: 700, fontSize: 14 }}>{match.opponent_formation}</div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* The plugin's match facts: FM's own player of the match, the crowd, the weather. */}
      {info && (info.potm || facts) && (
        <div
          className="rounded-2xl border flex items-center gap-2 flex-wrap"
          style={{ background: 'var(--surface)', borderColor: 'var(--line-soft)', padding: '10px 14px', fontSize: 12, color: 'var(--ink-3)' }}
        >
          {info.potm && (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <span aria-hidden style={{ color: 'var(--gold)' }}>★</span>
              <span>FM player of the match</span>
              <b style={{ color: 'var(--ink)' }}>{info.potm}</b>
              {info.potmRating != null && <span className="fmx-num" style={{ color: 'var(--gold)', fontWeight: 700 }}>{info.potmRating.toFixed(2)}</span>}
            </span>
          )}
          {info.potm && facts && <span aria-hidden>·</span>}
          {facts && <span>{facts}</span>}
        </div>
      )}

      {/* Key moments — goal timeline. */}
      {timeline.length > 0 && (
        <section>
          <SecLabel>Key moments</SecLabel>
          <div className="relative">
            {timeline.map((t, i) =>
              t.side === 'us' ? (
                <GoalMoment
                  key={t.key}
                  event={t.event}
                  kind={fmData?.goals?.[String(t.event.id)]}
                  first={i === 0}
                  last={i === timeline.length - 1}
                  onSelectPlayer={onSelectPlayer}
                />
              ) : (
                <OppositionGoalMoment
                  key={t.key}
                  event={t.event}
                  opponent={match.opponent}
                  first={i === 0}
                  last={i === timeline.length - 1}
                />
              ),
            )}
          </div>
        </section>
      )}

      {/* Performance rings. */}
      {hasPerf && (
        <section>
          <SecLabel>Performance</SecLabel>
          <div className="grid grid-cols-3 gap-2">
            <RingStat pct={poss} label="Poss" value={`${trimNum(poss)}%`} />
            <RingStat pct={pass} label="Pass" value={`${trimNum(pass)}%`} />
            <RingStat pct={Math.min(100, (xg / 3) * 100)} label="xG" value={trimNum(xg)} />
          </div>
        </section>
      )}

      {/* Both teams side by side — FM's own numbers, plugin matches only. */}
      <TeamComparisonSection match={match} us={us} />

      {/* Advanced stat tiles — six headline tiles always, the full
         expanded grid behind a toggle so the sheet stays scrollable at
         glance height but still exposes every stat the match carries. */}
      {hasPerf && (
        <AdvancedStatsSection match={match} />
      )}

      {/* Claude-generated post-match analysis — on-demand, cached per match. */}
      {match.id != null && (
        <section>
          <SecLabel>Match analysis</SecLabel>
          <MatchAnalysisPanel matchId={match.id} />
        </section>
      )}

      {/* Full matchday squad. */}
      {squad.length > 0 && (
        <section>
          <SecLabel>Players · {squad.length}</SecLabel>
          <div className="rounded-2xl border overflow-hidden" style={{ background: 'var(--surface)', borderColor: 'var(--line-soft)' }}>
            {squad.map((p, i) => (
              <React.Fragment key={p.player_id}>
                {i > 0 && <div style={{ height: 1, background: 'var(--line-soft)', marginLeft: 52 }} />}
                <PlayerRow
                  player={p}
                  isMotm={motmId === p.player_id}
                  shirt={shirtByName?.[p.name]}
                  position={legacy ? undefined : (p.position ?? positionByName?.[p.name] ?? undefined)}
                  fmStats={fmStats.byId.get(p.player_id)}
                  fmCols={fmStats.cols}
                  eventStats={eventStats.get(p.player_id)}
                  onSelect={onSelectPlayer ? () => onSelectPlayer(p.name) : undefined}
                />
              </React.Fragment>
            ))}
          </div>
          {eventStats.size > 0 && (
            <div style={{ fontSize: 10.5, color: 'var(--ink-4)', marginTop: 6 }}>
              Shots, tackles and the rest under each name are counted from FM&apos;s commentary — close to FM&apos;s own numbers, not always equal.
            </div>
          )}
        </section>
      )}

      {/* Their players, as FM's report rates them (plugin matches). */}
      {info && info.opposition.length > 0 && (
        <section>
          <SecLabel>{match.opponent} · {info.opposition.length}</SecLabel>
          <div className="rounded-2xl border overflow-hidden" style={{ background: 'var(--surface)', borderColor: 'var(--line-soft)' }}>
            {info.opposition
              .slice()
              .sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0))
              .map((p, i) => (
                <div
                  key={`${p.name}-${i}`}
                  className="flex items-center gap-3"
                  style={{ padding: '9px 14px', borderTop: i > 0 ? '1px solid var(--line-soft)' : 'none' }}
                >
                  <span className="fmx-num" style={{ width: 22, textAlign: 'right', fontSize: 11, fontWeight: 700, color: 'var(--ink-4)' }}>{p.shirt ?? ''}</span>
                  <span className="flex-1 min-w-0 truncate" style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink)' }} title={p.full_name ?? undefined}>
                    {p.name}
                    {p.goals > 0 && <span aria-hidden style={{ marginLeft: 6, fontSize: 11 }}>{'⚽'.repeat(Math.min(p.goals, 3))}</span>}
                    {p.red && <span style={{ marginLeft: 6, fontSize: 10, fontWeight: 800, color: 'var(--neg)' }}>RED</span>}
                    {p.sub && <span style={{ marginLeft: 6, fontSize: 10, color: 'var(--ink-4)' }}>sub</span>}
                  </span>
                  <span className="fmx-num" style={{ fontSize: 12.5, fontWeight: 800, color: 'var(--ink-2)' }}>{p.rating != null ? p.rating.toFixed(1) : '–'}</span>
                </div>
              ))}
          </div>
        </section>
      )}
    </div>
  );
}

/** /api/matches/:id/fm-player-stats — the plugin's extras for this sheet. */
type FmMatchExtras = {
  players: Record<string, unknown>;
  events?: Record<string, unknown>;
  goals?: Record<string, { goal_type: GoalType | null; assist_type: AssistType | null }>;
  info?: {
    weather: string | null;
    attendance: number | null;
    potm: string | null;
    potmRating: number | null;
    opposition: Array<{ name: string; full_name: string | null; shirt: number | null; rating: number | null; goals: number; assists: number; red: boolean; sub: boolean }>;
  } | null;
};

function num(v: number | undefined | null): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

/** Trim trailing .0 ("55.0" → "55") while keeping real decimals ("1.25"). */
function trimNum(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
}

/** First letters of the first two words, e.g. "El Khannouss" → "EK". */
function nameInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .map((w) => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

/** Auto subline: result descriptor · standout feat · venue. */
/** The ground as recorded on the match, or null when it only has a venue. */
function matchStadiumName(match: FullMatch): string | null {
  const name = match.stadium?.trim();
  return name ? name : null;
}

/** Renders " · <ground>" as a tap target into the stadium page. Falls back to
 *  plain text outside a save scope, where no sheet can be opened. */
function StadiumLink({ name }: { name: string | null }) {
  const openStadium = useOpenStadium();
  if (!name) return null;
  if (!openStadium) return <> · {name}</>;
  return (
    <>
      {' · '}
      <button
        type="button"
        onClick={() => openStadium(name)}
        className="underline decoration-dotted underline-offset-2 hover:text-[color:var(--ink)]"
        style={{ background: 'none', border: 0, padding: 0, font: 'inherit', color: 'inherit', cursor: 'pointer' }}
      >
        {name}
      </button>
    </>
  );
}

/** Eyebrow row above the score. The competition name is tappable (opens
 *  the CompetitionDetailPage) inside a save scope, plain text outside. */
function CompetitionEyebrow({ name }: { name: string }) {
  const openCompetition = useOpenCompetition();
  const style: React.CSSProperties = { letterSpacing: '0.14em', color: competitionAccent(name) };
  const cls = 'text-[10.5px] font-extrabold uppercase';
  if (!openCompetition) return <div className={cls} style={style}>{name}</div>;
  return (
    <button
      type="button"
      onClick={() => openCompetition(name)}
      className={cls}
      style={{ ...style, background: 'none', border: 0, padding: 0, cursor: 'pointer', textAlign: 'left' }}
    >
      {name}
    </button>
  );
}

/** The competition name shown in the sheet header (under "Match details").
 *  Wired to openCompetition the same way as the eyebrow — SaveScope's
 *  handler closes the sheet as it flips the page in, so a tap just works. */
function CompetitionHeaderLink({ name }: { name: string }) {
  const openCompetition = useOpenCompetition();
  const style: React.CSSProperties = { color: competitionAccent(name), fontWeight: 600 };
  if (!openCompetition) return <span style={style}>{name}</span>;
  return (
    <button
      type="button"
      onClick={() => openCompetition(name)}
      style={{ ...style, background: 'none', border: 0, padding: 0, cursor: 'pointer', textDecoration: 'underline', textDecorationStyle: 'dotted', textUnderlineOffset: 2, font: 'inherit' }}
    >
      {name}
    </button>
  );
}

function buildSubline(match: FullMatch, squad: MatchPlayerStat[]): string {
  const gf = match.goals_for;
  const ga = match.goals_against;
  const margin = Math.abs(gf - ga);
  let result: string;
  if (gf > ga) result = margin >= 3 ? 'Comfortable win' : margin === 1 ? 'Narrow win' : 'Win';
  else if (gf === ga) result = 'Draw';
  else result = margin >= 3 ? 'Heavy defeat' : 'Defeat';

  const parts = [result];
  const topScorer = squad.slice().sort((a, b) => (b.goals ?? 0) - (a.goals ?? 0))[0];
  if (topScorer && (topScorer.goals ?? 0) >= 2) {
    const g = topScorer.goals;
    parts.push(`${topScorer.name} ${g === 2 ? 'brace' : g === 3 ? 'hat-trick' : `${g} goals`}`);
  }
  // The ground is rendered separately by the caller so it can be tapped
  // through to the stadium page; only fall back to the venue word here.
  if (!matchStadiumName(match)) {
    parts.push(match.venue === 'home' ? 'Home' : match.venue === 'neutral' ? 'Neutral' : 'Away');
  }
  return parts.join(' · ');
}

function MatchAnalysisPanel({ matchId }: { matchId: number }) {
  const { showToast } = useToast();
  const [analysis, setAnalysis] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [generating, setGenerating] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  // Load the cached analysis for this match.
  React.useEffect(() => {
    let alive = true;
    setLoading(true);
    setAnalysis(null);
    setError(null);
    setGenerating(false);
    fetch(`/api/matches/${matchId}/analysis`)
      .then((r) => r.json())
      .then((d) => { if (alive) { setAnalysis(d.analysis ?? null); setLoading(false); } })
      .catch(() => { if (alive) { setLoading(false); } });
    return () => { alive = false; };
  }, [matchId]);

  const genCounterRef = React.useRef(0);
  React.useEffect(() => { genCounterRef.current++; }, [matchId]);

  const generate = async () => {
    const snap = ++genCounterRef.current;
    setGenerating(true);
    setError(null);
    try {
      const res = await fetch(`/api/matches/${matchId}/analysis`, { method: 'POST' });
      if (genCounterRef.current !== snap) return;
      const raw = await res.text();
      let data: any = {};
      try { data = raw ? JSON.parse(raw) : {}; } catch {
        throw new Error(`Server returned non-JSON (HTTP ${res.status}). Check the deploy is up.`);
      }
      if (!res.ok) throw new Error(data.error || `Analysis failed (HTTP ${res.status})`);
      if (!data.analysis || !data.analysis.trim()) throw new Error('Empty analysis returned. Try again.');
      if (genCounterRef.current !== snap) return;
      setAnalysis(data.analysis);
      showToast({ tone: 'success', message: 'Analysis ready' });
    } catch (e: any) {
      if (genCounterRef.current !== snap) return;
      const msg = e.message || 'Analysis failed';
      setError(msg);
      showToast({ tone: 'error', message: msg });
    } finally {
      if (genCounterRef.current === snap) setGenerating(false);
    }
  };

  return (
    <div className="rounded-2xl border p-4" style={{ background: 'var(--surface)', borderColor: 'var(--line-soft)' }}>
      {loading ? (
        <div className="text-[12px]" style={{ color: 'var(--ink-3)' }}>Loading…</div>
      ) : analysis ? (
        <>
          <ClaudeTextBody text={analysis} />
          {generating && <ClaudeProgress label="Regenerating with Claude…" />}
          {error && !generating && <ClaudeError message={error} />}
          <div className="mt-3 flex justify-end">
            <button
              type="button"
              onClick={generate}
              disabled={generating}
              className="text-[12px] font-semibold px-3 py-1.5 rounded-md border disabled:opacity-50"
              style={{ background: 'transparent', borderColor: 'var(--line)', color: 'var(--ink-2)' }}
            >
              {generating ? 'Regenerating…' : 'Regenerate'}
            </button>
          </div>
        </>
      ) : generating ? (
        <ClaudeProgress label="Reading with Claude — this can take up to a minute" />
      ) : (
        <div className="flex flex-col gap-2 items-start">
          <div className="text-[12.5px]" style={{ color: 'var(--ink-2)' }}>
            Get a Claude-written breakdown: tactical read, match summary, and how to improve.
          </div>
          {error && <ClaudeError message={error} />}
          <button
            type="button"
            onClick={generate}
            disabled={generating}
            className="text-[13px] font-semibold px-3.5 py-2 rounded-md disabled:opacity-60"
            style={{
              background: 'linear-gradient(135deg, var(--accent-strong, var(--accent)), var(--accent))',
              color: 'var(--on-accent, white)',
              border: 0,
            }}
          >
            Analyze this match
          </button>
        </div>
      )}
    </div>
  );
}

function SecLabel({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="mb-2.5 text-[11px] font-bold uppercase tracking-[0.12em]" style={{ color: 'var(--ink-3)' }}>
      {children}
    </h3>
  );
}

function GoalMoment({
  event,
  kind,
  first,
  last,
  onSelectPlayer,
}: {
  event: GoalEvent;
  /** How it was scored / set up, from the plugin's recording. */
  kind?: { goal_type: GoalType | null; assist_type: AssistType | null };
  first: boolean;
  last: boolean;
  onSelectPlayer?: (name: string) => void;
  key?: React.Key;
}) {
  // Own-goal scorers aren't players on our side — the name is the opponent
  // who scored past us — so don't route them into our player profile.
  const scorerTap =
    onSelectPlayer && event.player_name && !event.is_own_goal
      ? () => onSelectPlayer(event.player_name)
      : null;
  const assistTap =
    onSelectPlayer && event.assist_player_name
      ? () => onSelectPlayer(event.assist_player_name as string)
      : null;
  const nameCls = 'truncate' + (scorerTap ? ' underline decoration-transparent hover:decoration-current cursor-pointer' : '');
  const assistCls = 'truncate' + (assistTap ? ' underline decoration-transparent hover:decoration-current cursor-pointer' : '');
  return (
    <div className="flex gap-3">
      <div className="relative flex-none" style={{ width: 16 }}>
        <div style={{ position: 'absolute', left: 7, top: first ? '50%' : 0, bottom: last ? '50%' : 0, width: 2, background: 'var(--line-soft)' }} />
        <div
          style={{ position: 'absolute', left: 2, top: '50%', transform: 'translateY(-50%)', width: 12, height: 12, borderRadius: '50%', background: 'var(--accent-strong, var(--accent))', boxShadow: '0 0 0 3px var(--surface)' }}
        />
      </div>
      <div className="flex-1 flex items-center gap-2" style={{ padding: '11px 0', borderBottom: last ? 'none' : '1px solid var(--line-soft)' }}>
        <span className="fmx-num" style={{ fontWeight: 800, fontSize: 12.5, color: 'var(--accent-strong, var(--accent))', width: 30 }}>
          {event.minute}&apos;
        </span>
        <span aria-hidden style={{ fontSize: 13 }}>⚽</span>
        <div className="flex-1 min-w-0">
          <div className={nameCls} style={{ fontWeight: 700, fontSize: 13.5, color: 'var(--ink)' }}>
            {scorerTap ? (
              <button type="button" onClick={scorerTap} className="bg-transparent p-0 text-inherit font-inherit">
                {playerDisplayName(event.player_name)}
              </button>
            ) : (
              playerDisplayName(event.player_name)
            )}
            {event.is_penalty && <span style={{ color: 'var(--warn)', marginLeft: 4, fontSize: 11, fontWeight: 600 }}>(pen)</span>}
            {event.is_own_goal && <span style={{ color: 'var(--neg)', marginLeft: 4, fontSize: 11, fontWeight: 600 }}>(OG)</span>}
            {kind?.goal_type && kind.goal_type !== 'shot' && kind.goal_type !== 'penalty' && (
              <span style={{ color: 'var(--ink-3)', marginLeft: 6, fontSize: 11, fontWeight: 600 }}>{GOAL_TYPE_LABEL[kind.goal_type]}</span>
            )}
          </div>
          {event.assist_player_name && (
            <div className={assistCls} style={{ fontSize: 11, color: 'var(--ink-3)' }}>
              assist ·{' '}
              {assistTap ? (
                <button type="button" onClick={assistTap} className="bg-transparent p-0 text-inherit font-inherit">
                  {event.assist_player_name}
                </button>
              ) : (
                event.assist_player_name
              )}
              {kind?.assist_type && <span style={{ color: 'var(--ink-4)' }}> · {ASSIST_TYPE_LABEL[kind.assist_type].toLowerCase()}</span>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** A goal against us in the Key moments timeline: their colour, the
 *  scorer and the club, not tappable (not one of our players). */
function OppositionGoalMoment({
  event,
  opponent,
  first,
  last,
}: {
  event: OppositionGoal;
  opponent: string;
  first: boolean;
  last: boolean;
  key?: React.Key;
}) {
  return (
    <div className="flex gap-3">
      <div className="relative flex-none" style={{ width: 16 }}>
        <div style={{ position: 'absolute', left: 7, top: first ? '50%' : 0, bottom: last ? '50%' : 0, width: 2, background: 'var(--line-soft)' }} />
        <div
          style={{ position: 'absolute', left: 2, top: '50%', transform: 'translateY(-50%)', width: 12, height: 12, borderRadius: '50%', background: 'var(--neg)', boxShadow: '0 0 0 3px var(--surface)' }}
        />
      </div>
      <div className="flex-1 flex items-center gap-2" style={{ padding: '11px 0', borderBottom: last ? 'none' : '1px solid var(--line-soft)' }}>
        <span className="fmx-num" style={{ fontWeight: 800, fontSize: 12.5, color: 'var(--neg)', width: 30 }}>
          {event.minute != null ? `${event.minute}'` : '–'}
        </span>
        <span aria-hidden style={{ fontSize: 13, opacity: 0.7 }}>⚽</span>
        <div className="flex-1 min-w-0">
          <div className="truncate" style={{ fontWeight: 700, fontSize: 13.5, color: 'var(--ink-2)' }}>
            {event.scorer_name}
            {event.is_penalty && <span style={{ color: 'var(--warn)', marginLeft: 4, fontSize: 11, fontWeight: 600 }}>(pen)</span>}
          </div>
          <div className="truncate" style={{ fontSize: 11, color: 'var(--ink-3)' }}>{opponent}</div>
        </div>
      </div>
    </div>
  );
}

function RingStat({ pct, label, value }: { pct: number; label: string; value: string; key?: React.Key }) {
  return (
    <div className="rounded-2xl border" style={{ background: 'var(--surface)', borderColor: 'var(--line-soft)', padding: '14px 10px', textAlign: 'center' }}>
      <div className="inline-grid place-items-center">
        <Ring pct={Math.max(0, Math.min(100, pct))} size={60} sw={7} tint="var(--accent)">
          <span className="fmx-exp fmx-num" style={{ fontSize: 14, fontWeight: 800, color: 'var(--ink)' }}>
            {value}
          </span>
        </Ring>
      </div>
      <div style={{ fontSize: 9.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--ink-3)', marginTop: 2 }}>
        {label}
      </div>
    </div>
  );
}

function StatTile({ label, value }: { label: string; value: string; key?: React.Key }) {
  return (
    <div className="rounded-2xl border" style={{ background: 'var(--surface)', borderColor: 'var(--line-soft)', padding: '12px 12px' }}>
      <div style={{ fontSize: 9.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--ink-3)' }}>{label}</div>
      <div className="fmx-exp fmx-num" style={{ fontSize: 19, fontWeight: 800, marginTop: 4, color: 'var(--accent-strong, var(--accent))' }}>{value}</div>
    </div>
  );
}

/** Both teams side by side — only matches whose report the in-game plugin
 *  read (matches.fm_team_stats). */
function TeamComparisonSection({ match, us }: { match: FullMatch; us: string }) {
  const rows = React.useMemo(() => {
    const stats = sanitizeTeamStats(match.fm_team_stats ?? null);
    return stats ? comparisonRows(stats) : [];
  }, [match.fm_team_stats]);
  if (rows.length === 0) return null;
  return (
    <section>
      <SecLabel>Match stats</SecLabel>
      <TeamComparisonCard rows={rows} us={us} them={match.opponent} />
    </section>
  );
}

/** Advanced stats section with a six-tile glance view and a "Show all"
 *  toggle that reveals every stat the match actually carries — shot
 *  conversion, penalties, crosses, clear-cut chances, woodwork, final-
 *  third passes, offsides, own goals. Tiles with zero / missing values
 *  are hidden from the expanded view so a match without crosses
 *  recorded doesn't paint half the panel with "0". */
function AdvancedStatsSection({ match }: { match: FullMatch }) {
  const [expanded, setExpanded] = React.useState(false);
  const headline: Array<{ label: string; value: string }> = [
    { label: 'Shots', value: trimNum(num(match.total_shots)) },
    { label: 'On target', value: trimNum(num(match.shots_on_target)) },
    { label: 'OPPDA', value: trimNum(num(match.oppda)) },
    { label: 'Corners', value: trimNum(num(match.corners)) },
    { label: 'Fouls', value: trimNum(num(match.fouls)) },
    { label: 'Pass %', value: trimNum(num(match.pass_accuracy)) },
  ];
  // Each extra tile declares its own "do I have a value?" rule — most
  // use "> 0" but penalties_won kept as a sibling of penalties_scored so
  // a match where the user won a penalty but missed it still shows up.
  const crossesCompleted = num(match.crosses_completed);
  const crossesTotal = num(match.crosses_total);
  const crossesLabel = crossesTotal > 0
    ? `${crossesCompleted}/${crossesTotal}${crossesTotal > 0 ? ` · ${Math.round((crossesCompleted / crossesTotal) * 100)}%` : ''}`
    : null;
  const extras: Array<{ label: string; value: string } | null> = [
    num(match.shot_conversion) > 0 ? { label: 'Shot conv.', value: `${trimNum(num(match.shot_conversion))}%` } : null,
    num(match.penalties_scored) > 0 || num(match.penalties_won) > 0
      ? { label: 'Pens scored/won', value: `${num(match.penalties_scored)}/${num(match.penalties_won)}` }
      : null,
    num(match.clear_cut_chances) > 0 ? { label: 'Clear-cut', value: trimNum(num(match.clear_cut_chances)) } : null,
    crossesLabel ? { label: 'Crosses', value: crossesLabel } : null,
    num(match.final_third_passes) > 0 ? { label: 'Final-3rd passes', value: trimNum(num(match.final_third_passes)) } : null,
    num(match.offsides) > 0 ? { label: 'Offsides', value: trimNum(num(match.offsides)) } : null,
    num(match.woodwork) > 0 ? { label: 'Woodwork', value: trimNum(num(match.woodwork)) } : null,
    num(match.own_goals) > 0 ? { label: 'Own goals', value: trimNum(num(match.own_goals)) } : null,
  ];
  const extraTiles = extras.filter((t): t is { label: string; value: string } => t != null);
  const hasExtras = extraTiles.length > 0;

  return (
    <section>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
        <SecLabel>Advanced stats</SecLabel>
        {hasExtras && (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            style={{
              background: 'none',
              border: 'none',
              padding: '2px 6px',
              cursor: 'pointer',
              fontSize: 10,
              fontWeight: 800,
              letterSpacing: '0.08em',
              textTransform: 'uppercase',
              color: 'var(--accent, var(--team, #2563eb))',
            }}
          >
            {expanded ? 'Show less ↑' : `Show all · +${extraTiles.length} ↓`}
          </button>
        )}
      </div>
      <div className="grid grid-cols-3 gap-2">
        {headline.map((t) => <StatTile key={t.label} label={t.label} value={t.value} />)}
        {expanded && extraTiles.map((t) => <StatTile key={t.label} label={t.label} value={t.value} />)}
      </div>
    </section>
  );
}

/** Yellow / red card chip — a thin coloured rectangle matching the football
 *  shorthand. Count is only rendered for the rare multi-card case (defaults
 *  to 1 — the visual itself already says "one card"). */
function CardChip({ kind, count, minute }: { kind: 'yellow' | 'red'; count: number; minute?: number | null }) {
  const isYellow = kind === 'yellow';
  return (
    <span
      aria-label={`${count} ${kind} card${count === 1 ? '' : 's'}`}
      title={`${count} ${kind} card${count === 1 ? '' : 's'}`}
      className="shrink-0 inline-flex items-center gap-1"
    >
      <span
        aria-hidden
        style={{
          display: 'inline-block',
          width: 9,
          height: 12,
          borderRadius: 1.5,
          background: isYellow ? '#facc15' : '#ef4444',
          boxShadow: isYellow ? '0 0 0 1px #b88806 inset' : '0 0 0 1px #991b1b inset',
        }}
      />
      {count > 1 && (
        <span style={{ fontSize: 9, fontWeight: 800, color: 'var(--ink-3)' }}>×{count}</span>
      )}
      {minute != null && (
        <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--ink-3)' }}>{minute}'</span>
      )}
    </span>
  );
}

function PlayerRow({
  player,
  isMotm,
  shirt,
  fmStats,
  fmCols,
  eventStats,
  onSelect,
  position,
}: {
  player: MatchPlayerStat;
  /** Commentary counts from the plugin's recording (event_stats). */
  eventStats?: EventStats;
  isMotm?: boolean;
  shirt?: number;
  /** FM's other numbers for this player (fm_stats), in the match's key order. */
  fmStats?: PlayerStatLine;
  fmCols?: string[];
  onSelect?: () => void;
  /** Broadcast: the position played, as a line-coloured tag. */
  position?: string;
  key?: React.Key;
}) {
  const r = player.rating ?? 0;
  const rated = r > 0;
  const col = r >= 8 ? 'var(--pos)' : r >= 7.3 ? 'var(--accent-strong, var(--accent))' : 'var(--warn)';
  const contribs = [
    player.goals > 0 && `${player.goals}G`,
    player.assists > 0 && `${player.assists}A`,
    // Sub timings + minutes exist only for matches the in-game plugin recorded.
    player.sub_on_minute != null && `On ${player.sub_on_minute}'`,
    player.sub_off_minute != null && `Off ${player.sub_off_minute}'`,
    player.minutes_played != null && `${player.minutes_played} min`,
  ]
    .filter(Boolean)
    .join(' · ');
  // FM27's Player Stats screen gives ~50 numbers: a short line on the row,
  // the rest in groups behind a toggle (FM26's few keep their one line).
  const groups = React.useMemo(() => (fmStats ? playerStatGroups(fmStats) : []), [fmStats]);
  const many = fmStats ? Object.keys(fmStats).length > 8 : false;
  const [open, setOpen] = React.useState(false);
  const Tag: any = onSelect ? 'button' : 'div';
  const tapProps = onSelect
    ? { type: 'button' as const, onClick: onSelect, className: 'w-full text-left flex items-center gap-[11px] hover:bg-white/[0.03] transition-colors' }
    : { className: 'flex items-center gap-[11px]' };
  return (
    <>
    <Tag {...tapProps} style={{ padding: '9px 14px' }}>
      {/* Photo tile (falls back to shirt number / initials when there
         is no uploaded headshot) plus the shirt number as a small
         chip next to it, so the number is always visible even for
         a player whose photo covers the avatar. */}
      <PlayerAvatar
        playerId={player.player_id}
        name={player.name}
        shirtNumber={shirt ?? null}
        size={36}
        radius={8}
      />
      {shirt != null && (
        <span
          aria-hidden
          className="fmx-exp fmx-num grid place-items-center shrink-0"
          style={{
            width: 26, height: 26, borderRadius: 7,
            background: 'var(--surface-3)',
            border: '1px solid var(--line-soft)',
            fontSize: 12, fontWeight: 800, color: 'var(--ink-2)',
            marginLeft: -3,
          }}
        >
          {shirt}
        </span>
      )}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5" style={{ fontWeight: 700, fontSize: 13.5, color: 'var(--ink)' }}>
          {position && <PosTag pos={position} />}
          <span className="truncate">{player.name}</span>
          {isMotm && (
            <span
              className="shrink-0"
              style={{ fontSize: 8.5, fontWeight: 800, color: 'var(--gold)', background: 'var(--gold-soft)', padding: '2px 5px', borderRadius: 5, letterSpacing: '0.04em' }}
            >
              MOTM
            </span>
          )}
          {player.yellow_cards > 0 && <CardChip kind="yellow" count={player.yellow_cards} minute={player.yellow_card_minute} />}
          {player.red_cards > 0 && <CardChip kind="red" count={player.red_cards} minute={player.red_card_minute} />}
        </div>
        {contribs && <div style={{ fontSize: 10.5, color: 'var(--ink-3)', marginTop: 1 }}>{contribs}</div>}
        {fmStats && (
          <div className="fmx-num" style={{ fontSize: 10.5, color: 'var(--ink-3)', marginTop: 1 }}>
            {many
              ? playerStatSummary(fmStats)
              : (fmCols ?? Object.keys(fmStats)).filter((k) => fmStats[k] != null).map((k) => formatPlayerStat(k, fmStats[k])).join(' · ')}
          </div>
        )}
        {eventStats && (
          <div className="fmx-num" style={{ fontSize: 10.5, color: 'var(--ink-4)', marginTop: 1 }}>
            {formatEventStats(eventStats)}
          </div>
        )}
      </div>
      <span
        className="fmx-exp fmx-num shrink-0"
        style={{
          minWidth: 44,
          textAlign: 'center',
          padding: '4px 0',
          borderRadius: 8,
          fontWeight: 800,
          fontSize: 13.5,
          background: rated ? `color-mix(in srgb, ${col} 14%, transparent)` : 'var(--surface-3)',
          color: rated ? col : 'var(--ink-4)',
        }}
      >
        {rated ? r.toFixed(1) : '–'}
      </span>
    </Tag>
    {many && groups.length > 0 && (
      <div style={{ padding: '0 14px 9px 61px' }}>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="bg-transparent p-0"
          style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--accent-strong, var(--accent))', cursor: 'pointer' }}
        >
          {open ? '▾ Hide match stats' : `▸ All match stats (${Object.keys(fmStats!).length})`}
        </button>
        {open && (
          <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', marginTop: 6 }}>
            {groups.map((g) => (
              <div key={g.group} className="rounded-lg border" style={{ borderColor: 'var(--line-soft)', background: 'var(--surface-2)', padding: '7px 9px' }}>
                <div style={{ fontSize: 9.5, fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--ink-3)', marginBottom: 4 }}>{g.group}</div>
                {g.items.map((it) => (
                  <div key={it.key} className="flex justify-between gap-2" style={{ fontSize: 11, lineHeight: 1.6 }}>
                    <span style={{ color: 'var(--ink-3)' }}>{it.label}</span>
                    <span className="fmx-num" style={{ color: 'var(--ink)', fontWeight: 700, whiteSpace: 'nowrap' }}>{it.value}</span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>
    )}
    </>
  );
}

function formatDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  return `${m[3]}/${m[2]}/${m[1].slice(2)}`;
}

/** ISO (YYYY-MM-DD) → DD/MM/YYYY for the editable date field. */
function isoToDisplay(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}

/** DD/MM/YYYY (or D/M/YYYY) → ISO YYYY-MM-DD, or null when not a valid date. */
function displayToIso(s: string): string | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s.trim());
  if (!m) return null;
  const day = Number(m[1]);
  const mon = Number(m[2]);
  if (mon < 1 || mon > 12 || day < 1 || day > 31) return null;
  return `${m[3]}-${String(mon).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/* ─── Edit Match form ─────────────────────────────────────────────────── */

type EditableGoalEvent = {
  /** Stable client-side key — server ids aren't preserved across the
   * full-replace path the API uses for goal_events. */
  uid: string;
  player_name: string;
  assist_player_name: string;
  minute: number;
  is_penalty: boolean;
  is_own_goal: boolean;
};

type EditablePlayerStat = {
  uid: string;
  player_id: number;
  name: string;
  goals: number;
  assists: number;
  rating: number;
  yellow_cards: number;
  red_cards: number;
};

let editUidCounter = 0;
const nextEditUid = () => `edit-${++editUidCounter}`;

/* Quick-pick opponent formations — same presets as the v9 editor, tappable
   instead of typing. Free-text entry still works for anything off-list. */
const FORMATION_PRESETS = [
  '4-4-2', '4-3-3', '4-2-3-1', '4-1-2-3', '4-5-1', '4-4-2 Diamond',
  '3-5-2', '3-4-3', '3-4-2-1', '5-3-2', '5-4-1',
] as const;

function EditMatchForm({
  match,
  onCancel,
  onSaved,
}: {
  match: FullMatch;
  onCancel: () => void;
  /** The match's fields as this save wrote them. */
  onSaved: (written: Partial<FullMatch>) => void;
}) {
  const [opponent, setOpponent] = React.useState(match.opponent);
  const [competition, setCompetition] = React.useState(match.competition);
  const [matchDate, setMatchDate] = React.useState(match.match_date ?? '');
  // Editable date as DD/MM/YYYY text; matchDate stays ISO (YYYY-MM-DD) for the
  // API. Native <input type="date"> can't be forced to DD/MM/YYYY, so we use a
  // text field and convert.
  const [dateText, setDateText] = React.useState(isoToDisplay(match.match_date ?? ''));
  const [venue, setVenue] = React.useState<'home' | 'away' | 'neutral'>(match.venue);
  const [goalsFor, setGoalsFor] = React.useState<string>(String(match.goals_for));
  const [goalsAgainst, setGoalsAgainst] = React.useState<string>(String(match.goals_against));
  // How it was settled beyond 90' (src/matchDecided.ts).
  const [extraTime, setExtraTime] = React.useState<boolean>(Number(match.extra_time) === 1);
  const [pensFor, setPensFor] = React.useState<string>(match.pens_for != null ? String(match.pens_for) : '');
  const [pensAgainst, setPensAgainst] = React.useState<string>(match.pens_against != null ? String(match.pens_against) : '');

  // Context fields — stadium + opponent manager / formation.
  const [stadium, setStadium] = React.useState(match.stadium ?? '');
  const [opponentManager, setOpponentManager] = React.useState(match.opponent_manager ?? '');
  const [opponentFormation, setOpponentFormation] = React.useState(match.opponent_formation ?? '');

  // Advanced metrics — kept as strings so empty input is honoured.
  const numericInitial = (v: number | undefined) =>
    v == null || v === 0 ? '' : String(v);
  const [possession, setPossession] = React.useState(numericInitial(match.possession));
  const [xg, setXg] = React.useState(numericInitial(match.xg));
  const [oppda, setOppda] = React.useState(numericInitial(match.oppda));
  const [shotConversion, setShotConversion] = React.useState(numericInitial(match.shot_conversion));
  const [totalShots, setTotalShots] = React.useState(numericInitial(match.total_shots));
  const [shotsOnTarget, setShotsOnTarget] = React.useState(numericInitial(match.shots_on_target));
  const [penaltiesScored, setPenaltiesScored] = React.useState(numericInitial(match.penalties_scored));
  const [penaltiesWon, setPenaltiesWon] = React.useState(numericInitial(match.penalties_won));
  const [corners, setCorners] = React.useState(numericInitial(match.corners));
  const [fouls, setFouls] = React.useState(numericInitial(match.fouls));
  const [crossesCompleted, setCrossesCompleted] = React.useState(numericInitial(match.crosses_completed));
  const [crossesTotal, setCrossesTotal] = React.useState(numericInitial(match.crosses_total));
  const [clearCutChances, setClearCutChances] = React.useState(numericInitial(match.clear_cut_chances));
  const [passAccuracy, setPassAccuracy] = React.useState(numericInitial(match.pass_accuracy));
  const [woodwork, setWoodwork] = React.useState(numericInitial(match.woodwork));
  const [finalThirdPasses, setFinalThirdPasses] = React.useState(numericInitial(match.final_third_passes));
  const [offsides, setOffsides] = React.useState(numericInitial(match.offsides));
  const [ownGoals, setOwnGoals] = React.useState(numericInitial(match.own_goals));

  const [stadiumOptions, setStadiumOptions] = React.useState<string[]>([]);
  React.useEffect(() => {
    let cancelled = false;
    fetch('/api/stadiums')
      .then((r) => r.json())
      .then((rows: Array<{ name: string }>) => {
        if (!cancelled && Array.isArray(rows)) setStadiumOptions(rows.map((r) => r.name).filter(Boolean));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const [goalEvents, setGoalEvents] = React.useState<EditableGoalEvent[]>(() =>
    (match.goal_events ?? []).map((g) => ({
      uid: nextEditUid(),
      player_name: g.player_name ?? '',
      assist_player_name: g.assist_player_name ?? '',
      minute: Number(g.minute) || 0,
      is_penalty: !!g.is_penalty,
      is_own_goal: !!g.is_own_goal,
    })),
  );

  const [playerStats, setPlayerStats] = React.useState<EditablePlayerStat[]>(() =>
    (match.player_stats ?? []).map((p) => ({
      uid: nextEditUid(),
      player_id: p.player_id,
      name: p.name,
      goals: Number(p.goals) || 0,
      assists: Number(p.assists) || 0,
      rating: Number(p.rating) || 0,
      yellow_cards: Number(p.yellow_cards) || 0,
      red_cards: Number(p.red_cards) || 0,
    })),
  );

  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  // ─── Add-player-to-match (parity with the v9 editor) ──────────────────
  // Existing players are added in-memory (the PUT upserts new player_ids on
  // save); a brand-new player needs a row minted server-side first to get an
  // id, so it survives the save's "drop players not in the submitted list".
  const [showAddPlayer, setShowAddPlayer] = React.useState(false);
  const [allPlayers, setAllPlayers] = React.useState<Array<{ id: number; name: string; position: string | null }>>([]);
  const [playerQuery, setPlayerQuery] = React.useState('');
  const [newPlayerName, setNewPlayerName] = React.useState('');
  const [newPlayerPosition, setNewPlayerPosition] = React.useState('');
  const [addingPlayer, setAddingPlayer] = React.useState(false);

  const openAddPlayer = () => {
    setShowAddPlayer(true);
    setPlayerQuery('');
    setNewPlayerName('');
    setNewPlayerPosition('');
    if (allPlayers.length === 0) {
      fetch('/api/players')
        .then((r) => r.json())
        .then((rows) => setAllPlayers(Array.isArray(rows) ? rows : []))
        .catch(() => {});
    }
  };

  const addExistingPlayer = (p: { id: number; name: string }) => {
    setPlayerStats((prev) =>
      prev.some((s) => s.player_id === p.id)
        ? prev
        : [...prev, { uid: nextEditUid(), player_id: p.id, name: p.name, goals: 0, assists: 0, rating: 0, yellow_cards: 0, red_cards: 0 }],
    );
    setShowAddPlayer(false);
  };

  const createAndAddPlayer = async () => {
    const name = newPlayerName.trim();
    if (!name || !newPlayerPosition || addingPlayer) return;
    setAddingPlayer(true);
    setError(null);
    try {
      const res = await fetch(`/api/matches/${match.id}/players`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, position: newPlayerPosition }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j.player_id) throw new Error(j.error || `HTTP ${res.status}`);
      setPlayerStats((prev) =>
        prev.some((s) => s.player_id === j.player_id)
          ? prev
          : [...prev, { uid: nextEditUid(), player_id: j.player_id, name: j.name || name, goals: 0, assists: 0, rating: 0, yellow_cards: 0, red_cards: 0 }],
      );
      setShowAddPlayer(false);
    } catch (e: any) {
      setError(e.message || 'Failed to add player');
    } finally {
      setAddingPlayer(false);
    }
  };

  // Narrow the picker to the competitions this save actually uses — see
  // /api/matches/:id/allowed-competitions. Firing on open and falling back
  // to ALL_KNOWN_COMPETITIONS while the fetch is in flight (or if it fails)
  // means the field is never empty. The match's current competition is
  // always in the list — the server guarantees that too, but we also force
  // it here so the local state can round-trip during the first paint.
  const [allowedComps, setAllowedComps] = React.useState<string[] | null>(null);
  React.useEffect(() => {
    let cancelled = false;
    fetch(`/api/matches/${match.id}/allowed-competitions`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { competitions?: string[] } | null) => {
        if (cancelled) return;
        if (j && Array.isArray(j.competitions) && j.competitions.length > 0) {
          setAllowedComps(j.competitions);
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [match.id]);
  const competitionOptions = React.useMemo(() => {
    const base = allowedComps ?? ALL_KNOWN_COMPETITIONS;
    const set = new Set<string>(base);
    if (match.competition) set.add(match.competition);
    return [...set].sort();
  }, [allowedComps, match.competition]);

  // Suggestion list for goal-event name fields — start from the players we
  // already know about in this match, so most picks are one tap.
  const playerSuggestions = React.useMemo(() => {
    const set = new Set<string>();
    for (const p of playerStats) if (p.name) set.add(p.name);
    return [...set].sort();
  }, [playerStats]);

  const canSave =
    opponent.trim().length > 0 &&
    competition.trim().length > 0 &&
    !saving;

  const handleSave = async () => {
    if (!canSave) return;
    setSaving(true);
    setError(null);
    try {
      const num = (v: string) => (v.trim() === '' ? 0 : Number(v) || 0);
      const body = {
        // Preserve every existing field so the backend's full-update
        // statement doesn't blank advanced metrics out.
        ...match,
        opponent: opponent.trim(),
        competition: competition.trim(),
        match_date: matchDate || null,
        venue,
        goals_for: Number(goalsFor) || 0,
        goals_against: Number(goalsAgainst) || 0,
        extra_time: extraTime ? 1 : 0,
        // Both or neither — the server keeps half a shootout as none.
        pens_for: pensFor.trim() !== '' && pensAgainst.trim() !== '' ? Number(pensFor) : null,
        pens_against: pensFor.trim() !== '' && pensAgainst.trim() !== '' ? Number(pensAgainst) : null,
        stadium: stadium.trim() || null,
        opponent_manager: opponentManager.trim() || null,
        opponent_formation: opponentFormation.trim() || null,
        possession: num(possession),
        xg: num(xg),
        oppda: num(oppda),
        shot_conversion: num(shotConversion),
        total_shots: num(totalShots),
        shots_on_target: num(shotsOnTarget),
        penalties_scored: num(penaltiesScored),
        penalties_won: num(penaltiesWon),
        corners: num(corners),
        fouls: num(fouls),
        crosses_completed: num(crossesCompleted),
        crosses_total: num(crossesTotal),
        clear_cut_chances: num(clearCutChances),
        pass_accuracy: num(passAccuracy),
        woodwork: num(woodwork),
        final_third_passes: num(finalThirdPasses),
        offsides: num(offsides),
        own_goals: num(ownGoals),
        // goal_events: full-replace. The server deletes then re-inserts,
        // matching player names back to player_id rows.
        goal_events: goalEvents.map((g) => ({
          player_name: g.player_name.trim(),
          assist_player_name: g.assist_player_name.trim() || null,
          minute: Number(g.minute) || 0,
          is_penalty: g.is_penalty ? 1 : 0,
          is_own_goal: g.is_own_goal ? 1 : 0,
        })),
        // player_stats: per-row upsert. Players removed from this array
        // also have their match_player_stats / match_goals dropped.
        player_stats: playerStats.map((p) => ({
          player_id: p.player_id,
          goals: p.goals,
          assists: p.assists,
          rating: p.rating,
          yellow_cards: p.yellow_cards,
          red_cards: p.red_cards,
        })),
      };
      const res = await fetch(`/api/matches/${match.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || `HTTP ${res.status}`);
      }
      // Nudge PushCenter to refetch — a match save can resolve a sticky
      // missing_opponent_formation push (and its propagated siblings) on
      // the server side, and we want the bell + sheet to drop those rows
      // immediately rather than waiting for the 60s poll.
      try {
        window.dispatchEvent(new CustomEvent('fm-match-updated', {
          detail: { matchId: match.id },
        }));
      } catch { /* SSR — nothing to do */ }
      const { goal_events: _g, player_stats: _p, ...written } = body;
      onSaved(written as Partial<FullMatch>);
    } catch (e: any) {
      setError(e.message || 'Failed to save');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      className="p-4 flex flex-col gap-3.5"
      onSubmit={(e) => {
        e.preventDefault();
        handleSave();
      }}
    >
      {/* ─── Result ──────────────────────────────────────────────── */}
      <SecCard title="Result">
        <VenueSegmented venue={venue} onChange={setVenue} />
        <div className="grid grid-cols-2 gap-3 mt-3">
          <ScoreStepper label="YOU" value={goalsFor} onChange={setGoalsFor} />
          <ScoreStepper label="OPPONENT" value={goalsAgainst} onChange={setGoalsAgainst} />
        </div>
        <label className="flex items-center gap-2 mt-3 text-sm text-[color:var(--ink-2)] cursor-pointer">
          <input type="checkbox" checked={extraTime} onChange={(e) => setExtraTime(e.target.checked)} style={{ accentColor: 'var(--accent)' }} />
          After extra time
        </label>
        <div className="grid grid-cols-2 gap-3 mt-3">
          <Field label="Penalties — you">
            <input
              type="number" min={0} max={30} inputMode="numeric" placeholder="—"
              value={pensFor}
              onChange={(e) => setPensFor(e.target.value)}
              className="w-full bg-[color:var(--surface-2)] border border-[color:var(--line)] rounded-md px-3 py-2 text-sm text-[color:var(--ink)] focus:outline-none focus:border-[color:var(--accent)]"
            />
          </Field>
          <Field label="Penalties — opponent">
            <input
              type="number" min={0} max={30} inputMode="numeric" placeholder="—"
              value={pensAgainst}
              onChange={(e) => setPensAgainst(e.target.value)}
              className="w-full bg-[color:var(--surface-2)] border border-[color:var(--line)] rounded-md px-3 py-2 text-sm text-[color:var(--ink)] focus:outline-none focus:border-[color:var(--accent)]"
            />
          </Field>
        </div>
        <p className="text-[11px] text-[color:var(--ink-3)] mt-1.5">Leave the penalties empty unless the match was settled by a shootout. The score above stays the score after play.</p>
      </SecCard>

      {/* ─── Match details ───────────────────────────────────────── */}
      <SecCard title="Match details">
        <div className="space-y-3">
          <Field label="Opponent">
            <input
              type="text"
              value={opponent}
              onChange={(e) => setOpponent(e.target.value)}
              className="w-full bg-[color:var(--surface-2)] border border-[color:var(--line)] rounded-md px-3 py-2 text-sm text-[color:var(--ink)] focus:outline-none focus:border-[color:var(--accent)]"
              autoFocus
            />
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Competition">
              <Select
                value={competition}
                onChange={setCompetition}
                className="w-full bg-[color:var(--surface-2)] border border-[color:var(--line)] rounded-md px-3 py-2 text-sm text-[color:var(--ink)] focus:outline-none focus:border-[color:var(--accent)]"
                options={competitionOptions.map((c) => ({ value: c, label: c }))}
              />
            </Field>

            <Field label="Date">
              <input
                type="text"
                inputMode="numeric"
                placeholder="DD/MM/YYYY"
                value={dateText}
                onChange={(e) => {
                  const v = e.target.value;
                  setDateText(v);
                  const iso = displayToIso(v);
                  if (iso) setMatchDate(iso);
                  else if (v.trim() === '') setMatchDate('');
                }}
                className="w-full bg-[color:var(--surface-2)] border border-[color:var(--line)] rounded-md px-3 py-2 text-sm text-[color:var(--ink)] focus:outline-none focus:border-[color:var(--accent)]"
              />
            </Field>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Manager">
              <input
                type="text"
                value={opponentManager}
                onChange={(e) => setOpponentManager(e.target.value)}
                placeholder="e.g. Pep Guardiola"
                className="w-full bg-[color:var(--surface-2)] border border-[color:var(--line)] rounded-md px-3 py-2 text-sm text-[color:var(--ink)] focus:outline-none focus:border-[color:var(--accent)]"
              />
            </Field>

            <Field label="Formation">
              <input
                type="text"
                value={opponentFormation}
                onChange={(e) => setOpponentFormation(e.target.value)}
                placeholder="e.g. 4-3-3"
                className="w-full bg-[color:var(--surface-2)] border border-[color:var(--line)] rounded-md px-3 py-2 text-sm text-[color:var(--ink)] focus:outline-none focus:border-[color:var(--accent)]"
              />
            </Field>
          </div>

          {/* Tap-to-pick formation presets (free-text above still works). */}
          <div className="flex flex-wrap gap-1.5">
            {FORMATION_PRESETS.map((f) => {
              const active = opponentFormation.trim() === f;
              return (
                <button
                  key={f}
                  type="button"
                  onClick={() => setOpponentFormation(active ? '' : f)}
                  aria-pressed={active}
                  className={
                    'fmx-press px-2.5 py-1 rounded-md text-[11px] font-bold border transition-colors ' +
                    (active ? 'team-bg team-border text-white' : '')
                  }
                  style={active ? undefined : { background: 'var(--surface-2)', borderColor: 'var(--line)', color: 'var(--ink-3)' }}
                >
                  {f}
                </button>
              );
            })}
          </div>

          <Field label="Stadium">
            <input
              type="text"
              list="match-stadium-suggestions"
              value={stadium}
              onChange={(e) => setStadium(e.target.value)}
              placeholder="e.g. Old Trafford"
              className="w-full bg-[color:var(--surface-2)] border border-[color:var(--line)] rounded-md px-3 py-2 text-sm text-[color:var(--ink)] focus:outline-none focus:border-[color:var(--accent)]"
            />
            <datalist id="match-stadium-suggestions">
              {stadiumOptions.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </Field>
        </div>
      </SecCard>

      {/* ─── Advanced stats ──────────────────────────────────────── */}
      <SecCard title="Advanced stats">
        <div className="grid grid-cols-2 gap-2.5">
          <AdvancedInput label="Possession %" value={possession} onChange={setPossession} step={0.1} />
          <AdvancedInput label="xG" value={xg} onChange={setXg} step={0.01} />
          <AdvancedInput label="OPPDA" value={oppda} onChange={setOppda} step={0.01} />
          <AdvancedInput label="Shot conv %" value={shotConversion} onChange={setShotConversion} step={0.1} />
          <AdvancedInput label="Total shots" value={totalShots} onChange={setTotalShots} />
          <AdvancedInput label="Shots on target" value={shotsOnTarget} onChange={setShotsOnTarget} />
          <AdvancedInput label="Pens scored" value={penaltiesScored} onChange={setPenaltiesScored} />
          <AdvancedInput label="Pens won" value={penaltiesWon} onChange={setPenaltiesWon} />
          <AdvancedInput label="Corners" value={corners} onChange={setCorners} />
          <AdvancedInput label="Fouls" value={fouls} onChange={setFouls} />
          <AdvancedInput label="Crosses ✓" value={crossesCompleted} onChange={setCrossesCompleted} />
          <AdvancedInput label="Crosses total" value={crossesTotal} onChange={setCrossesTotal} />
          <AdvancedInput label="Clear-cut chances" value={clearCutChances} onChange={setClearCutChances} />
          <AdvancedInput label="Pass accuracy %" value={passAccuracy} onChange={setPassAccuracy} step={0.1} />
          <AdvancedInput label="Woodwork" value={woodwork} onChange={setWoodwork} />
          <AdvancedInput label="Final-third passes" value={finalThirdPasses} onChange={setFinalThirdPasses} />
          <AdvancedInput label="Offsides" value={offsides} onChange={setOffsides} />
          <AdvancedInput label="Own goals" value={ownGoals} onChange={setOwnGoals} />
        </div>
      </SecCard>

      {/* ─── Goal events ─────────────────────────────────────────── */}
      <SecCard
        title={`Goal events (${goalEvents.length})`}
        action={
          <button
            type="button"
            onClick={() =>
              setGoalEvents((prev) => [
                ...prev,
                { uid: nextEditUid(), player_name: '', assist_player_name: '', minute: 0, is_penalty: false, is_own_goal: false },
              ])
            }
            className="text-[11px] uppercase tracking-widest font-semibold team-text hover:underline"
          >
            + Add
          </button>
        }
      >
        {goalEvents.length === 0 ? (
          <p className="text-[11px] text-[color:var(--ink-3)]">No goals recorded.</p>
        ) : (
          <ul className="space-y-2">
            {goalEvents.map((g, idx) => (
              <GoalEventRowEditor
                key={g.uid}
                event={g}
                playerSuggestions={playerSuggestions}
                onChange={(next) =>
                  setGoalEvents((prev) => {
                    const out = [...prev];
                    out[idx] = next;
                    return out;
                  })
                }
                onRemove={() => setGoalEvents((prev) => prev.filter((_, i) => i !== idx))}
              />
            ))}
          </ul>
        )}
      </SecCard>

      {/* ─── Player stats ────────────────────────────────────────── */}
      <SecCard
        title={`Player stats (${playerStats.length})`}
        action={
          <button
            type="button"
            onClick={openAddPlayer}
            className="text-[11px] uppercase tracking-widest font-semibold team-text hover:underline"
          >
            + Add
          </button>
        }
      >
        {playerStats.length === 0 ? (
          <p className="text-[11px] text-[color:var(--ink-3)]">No players yet — use “+ Add” to record one.</p>
        ) : (
          <div className="rounded-md border border-[color:var(--line)] overflow-hidden divide-y divide-[color:var(--line)]">
            {playerStats.map((p, idx) => (
              <PlayerStatRowEditor
                key={p.uid}
                stat={p}
                onChange={(next) =>
                  setPlayerStats((prev) => {
                    const out = [...prev];
                    out[idx] = next;
                    return out;
                  })
                }
                onRemove={() => setPlayerStats((prev) => prev.filter((_, i) => i !== idx))}
              />
            ))}
          </div>
        )}

        {showAddPlayer && (
          <AddPlayerPanel
            allPlayers={allPlayers}
            existingIds={new Set(playerStats.map((s) => s.player_id))}
            query={playerQuery}
            onQueryChange={setPlayerQuery}
            newName={newPlayerName}
            onNewNameChange={setNewPlayerName}
            newPosition={newPlayerPosition}
            onNewPositionChange={setNewPlayerPosition}
            busy={addingPlayer}
            onPickExisting={addExistingPlayer}
            onCreate={createAndAddPlayer}
            onClose={() => setShowAddPlayer(false)}
          />
        )}
      </SecCard>

      {error && (
        <p className="text-xs text-[color:var(--neg)] bg-rose-500/10 border border-rose-500/30 rounded-md px-3 py-2">
          {error}
        </p>
      )}

      {/* Sticky action bar — Cancel (1) / Save changes (2), always reachable. */}
      <div
        className="sticky bottom-0 -mx-4 px-4 pt-3 pb-1 flex gap-2.5"
        style={{ background: 'var(--surface)', borderTop: '1px solid var(--line-soft)' }}
      >
        <button
          type="button"
          onClick={onCancel}
          className="flex-1 px-3 py-2.5 rounded-md bg-[color:var(--surface-2)] border border-[color:var(--line)] text-sm text-[color:var(--ink-2)] hover:text-[color:var(--ink)] hover:border-[color:var(--accent)]"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={!canSave}
          className="flex-[2] px-3 py-2.5 rounded-md team-bg text-sm text-white font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {saving ? 'Saving…' : 'Save changes'}
        </button>
      </div>
    </form>
  );
}

function GoalEventRowEditor({
  event,
  playerSuggestions,
  onChange,
  onRemove,
}: {
  event: EditableGoalEvent;
  playerSuggestions: string[];
  onChange: (next: EditableGoalEvent) => void;
  onRemove: () => void;
  key?: React.Key;
}) {
  const listId = React.useId();
  return (
    <li className="rounded-md border border-[color:var(--line)] bg-[color:var(--surface-2)] p-2.5 space-y-2">
      <div className="grid grid-cols-[56px_1fr_auto] gap-2 items-end">
        <label className="block">
          <span className="text-[9px] uppercase tracking-widest text-[color:var(--ink-3)] font-semibold">
            Min
          </span>
          <input
            type="number"
            min={0}
            max={130}
            inputMode="numeric"
            value={event.minute ?? ''}
            onChange={(e) =>
              onChange({ ...event, minute: Number(e.target.value) || 0 })
            }
            className="mt-0.5 w-full bg-[color:var(--surface-2)] border border-[color:var(--line)] rounded px-2 py-1.5 text-sm text-[color:var(--ink)] tabular-nums focus:outline-none focus:border-[color:var(--accent)]"
          />
        </label>
        <label className="block">
          <span className="text-[9px] uppercase tracking-widest text-[color:var(--ink-3)] font-semibold">
            {event.is_own_goal ? 'OG against' : 'Scorer'}
          </span>
          <input
            type="text"
            list={listId}
            value={event.player_name}
            onChange={(e) => onChange({ ...event, player_name: e.target.value })}
            placeholder={event.is_own_goal ? 'Opponent player' : 'Player name'}
            className="mt-0.5 w-full bg-[color:var(--surface-2)] border border-[color:var(--line)] rounded px-2 py-1.5 text-sm text-[color:var(--ink)] focus:outline-none focus:border-[color:var(--accent)]"
          />
          <datalist id={listId}>
            {playerSuggestions.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </label>
        <button
          type="button"
          onClick={onRemove}
          aria-label="Remove goal event"
          className="w-8 h-8 rounded-md bg-rose-500/10 border border-rose-500/30 text-rose-300 hover:text-[color:var(--ink)] hover:bg-rose-500/20 text-sm"
        >
          ✕
        </button>
      </div>
      {!event.is_own_goal && (
        <label className="block">
          <span className="text-[9px] uppercase tracking-widest text-[color:var(--ink-3)] font-semibold">
            Assist (optional)
          </span>
          <input
            type="text"
            list={listId}
            value={event.assist_player_name}
            onChange={(e) =>
              onChange({ ...event, assist_player_name: e.target.value })
            }
            placeholder="Player name"
            className="mt-0.5 w-full bg-[color:var(--surface-2)] border border-[color:var(--line)] rounded px-2 py-1.5 text-sm text-[color:var(--ink)] focus:outline-none focus:border-[color:var(--accent)]"
          />
        </label>
      )}
      <div className="flex gap-2 text-[11px]">
        <label className="inline-flex items-center gap-1.5 cursor-pointer">
          <input
            type="checkbox"
            checked={event.is_penalty}
            onChange={(e) => onChange({ ...event, is_penalty: e.target.checked })}
            className="accent-[color:var(--team)]"
          />
          Penalty
        </label>
        <label className="inline-flex items-center gap-1.5 cursor-pointer">
          <input
            type="checkbox"
            checked={event.is_own_goal}
            onChange={(e) => onChange({ ...event, is_own_goal: e.target.checked })}
            className="accent-[color:var(--team)]"
          />
          Own goal
        </label>
      </div>
    </li>
  );
}

function AddPlayerPanel({
  allPlayers,
  existingIds,
  query,
  onQueryChange,
  newName,
  onNewNameChange,
  newPosition,
  onNewPositionChange,
  busy,
  onPickExisting,
  onCreate,
  onClose,
}: {
  allPlayers: Array<{ id: number; name: string; position: string | null }>;
  existingIds: Set<number>;
  query: string;
  onQueryChange: (v: string) => void;
  newName: string;
  onNewNameChange: (v: string) => void;
  newPosition: string;
  onNewPositionChange: (v: string) => void;
  busy: boolean;
  onPickExisting: (p: { id: number; name: string }) => void;
  onCreate: () => void;
  onClose: () => void;
}) {
  const matches = query.trim()
    ? allPlayers
        .filter((p) => !existingIds.has(p.id) && p.name.toLowerCase().includes(query.trim().toLowerCase()))
        .slice(0, 8)
    : [];
  // Swallow Enter so typing in this panel never submits the whole edit form.
  const noEnter = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') e.preventDefault();
  };
  const fieldCls =
    'w-full bg-[color:var(--surface)] border border-[color:var(--line)] rounded-md px-3 py-2 text-sm text-[color:var(--ink)] focus:outline-none focus:border-[color:var(--accent)] transition-colors';
  return (
    <div className="mt-2 rounded-lg border p-3 space-y-3" style={{ background: 'var(--surface-2)', borderColor: 'var(--line)' }}>
      <div className="flex items-center justify-between">
        <span className="text-[10px] uppercase tracking-widest font-semibold" style={{ color: 'var(--ink-2)' }}>
          Add player to match
        </span>
        <button type="button" onClick={onClose} aria-label="Close" className="text-[color:var(--ink-3)] hover:text-[color:var(--ink)] text-sm">
          ✕
        </button>
      </div>

      <input
        type="text"
        value={query}
        onChange={(e) => onQueryChange(e.target.value)}
        onKeyDown={noEnter}
        placeholder="Search existing players…"
        className={fieldCls}
        autoFocus
      />
      {query.trim() &&
        (matches.length > 0 ? (
          <div className="max-h-44 overflow-y-auto space-y-1 rounded-md border p-1" style={{ borderColor: 'var(--line)', background: 'var(--surface)' }}>
            {matches.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => onPickExisting(p)}
                className="w-full text-left px-3 py-2 rounded text-sm flex items-center justify-between hover:bg-[color:var(--surface-3)] transition-colors"
                style={{ color: 'var(--ink-2)' }}
              >
                <span className="truncate">{p.name}</span>
                {p.position && <span className="text-[11px] shrink-0 ml-2" style={{ color: 'var(--ink-4)' }}>{p.position}</span>}
              </button>
            ))}
          </div>
        ) : (
          <p className="text-[11px]" style={{ color: 'var(--ink-4)' }}>No matching player — create one below.</p>
        ))}

      <div className="flex items-center gap-3">
        <div className="flex-1 border-t" style={{ borderColor: 'var(--line)' }} />
        <span className="text-[10px] uppercase tracking-widest" style={{ color: 'var(--ink-4)' }}>or create new</span>
        <div className="flex-1 border-t" style={{ borderColor: 'var(--line)' }} />
      </div>

      <div className="grid grid-cols-2 gap-2">
        <input
          type="text"
          value={newName}
          onChange={(e) => onNewNameChange(e.target.value)}
          onKeyDown={noEnter}
          placeholder="Player name"
          className={fieldCls}
        />
        <Select
          value={newPosition}
          onChange={onNewPositionChange}
          className={fieldCls}
          placeholder="Position…"
          options={[
            { value: 'Goalkeeper', label: 'Goalkeeper' },
            { value: 'Defender', label: 'Defender' },
            { value: 'Midfielder', label: 'Midfielder' },
            { value: 'Attacker', label: 'Attacker' },
          ]}
        />
      </div>
      <button
        type="button"
        onClick={onCreate}
        disabled={!newName.trim() || !newPosition || busy}
        className="w-full py-2 rounded-md team-bg text-white text-sm font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {busy ? 'Adding…' : 'Create & add player'}
      </button>
    </div>
  );
}

function PlayerStatRowEditor({
  stat,
  onChange,
  onRemove,
}: {
  stat: EditablePlayerStat;
  onChange: (next: EditablePlayerStat) => void;
  onRemove: () => void;
  key?: React.Key;
}) {
  return (
    <div className="grid grid-cols-[1fr_auto] gap-2 p-2.5 items-center">
      <div>
        <p className="text-sm text-[color:var(--ink)] font-semibold truncate">{stat.name}</p>
        <div className="mt-1.5 grid grid-cols-5 gap-1.5">
          <StatNumberInput
            label="G"
            value={stat.goals}
            onChange={(v) => onChange({ ...stat, goals: v })}
          />
          <StatNumberInput
            label="A"
            value={stat.assists}
            onChange={(v) => onChange({ ...stat, assists: v })}
          />
          <StatNumberInput
            label="Rat"
            value={stat.rating}
            step={0.01}
            onChange={(v) => onChange({ ...stat, rating: v })}
          />
          <StatNumberInput
            label="YC"
            value={stat.yellow_cards}
            onChange={(v) => onChange({ ...stat, yellow_cards: v })}
          />
          <StatNumberInput
            label="RC"
            value={stat.red_cards}
            onChange={(v) => onChange({ ...stat, red_cards: v })}
          />
        </div>
      </div>
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove ${stat.name}`}
        className="w-8 h-8 rounded-md bg-rose-500/10 border border-rose-500/30 text-rose-300 hover:text-[color:var(--ink)] hover:bg-rose-500/20 text-sm shrink-0"
      >
        ✕
      </button>
    </div>
  );
}

function StatNumberInput({
  label,
  value,
  step = 1,
  onChange,
}: {
  label: string;
  value: number;
  step?: number;
  onChange: (v: number) => void;
}) {
  return (
    <label className="block">
      <span className="block text-[8px] uppercase tracking-widest text-[color:var(--ink-3)] text-center">
        {label}
      </span>
      <input
        type="number"
        min={0}
        step={step}
        inputMode="decimal"
        value={value || ''}
        onChange={(e) => onChange(Number(e.target.value) || 0)}
        className="mt-0.5 w-full bg-[color:var(--surface-2)] border border-[color:var(--line)] rounded px-1.5 py-1 text-sm text-[color:var(--ink)] text-center tabular-nums focus:outline-none focus:border-[color:var(--accent)]"
      />
    </label>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block text-[11.5px] font-bold" style={{ color: 'var(--ink-2)' }}>
        {label}
      </span>
      <div className="mt-1.5">{children}</div>
    </label>
  );
}

/* Sectioned card wrapper for the edit form (Result / Match details / …). */
function SecCard({
  title,
  action,
  children,
}: {
  title: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-2xl border" style={{ background: 'var(--surface)', borderColor: 'var(--line-soft)', padding: 15 }}>
      <div className="flex items-center justify-between mb-3">
        <span className="text-[10.5px] font-extrabold uppercase" style={{ letterSpacing: '0.1em', color: 'var(--ink-3)' }}>
          {title}
        </span>
        {action}
      </div>
      {children}
    </section>
  );
}

/* Home / Away / Neutral segmented control. */
type Venue = 'home' | 'away' | 'neutral';
const VENUE_LABEL: Record<Venue, string> = { home: 'Home', away: 'Away', neutral: 'Neutral' };
function VenueSegmented({ venue, onChange }: { venue: Venue; onChange: (v: Venue) => void }) {
  return (
    <div className="grid grid-cols-3 gap-1 rounded-xl p-1" style={{ background: 'var(--surface-2)', border: '1px solid var(--line-soft)', height: 42 }}>
      {(['home', 'away', 'neutral'] as const).map((v) => {
        const active = venue === v;
        return (
          <button
            key={v}
            type="button"
            onClick={() => onChange(v)}
            aria-pressed={active}
            className="fmx-press rounded-lg text-sm font-bold transition-colors"
            style={active ? { background: 'var(--accent-strong, var(--accent))', color: 'var(--on-accent)' } : { background: 'transparent', color: 'var(--ink-3)' }}
          >
            {VENUE_LABEL[v]}
          </button>
        );
      })}
    </div>
  );
}

/* Score stepper — − / value / + (value kept as a string, clamped 0–99). */
function ScoreStepper({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const n = Number(value) || 0;
  const set = (next: number) => onChange(String(Math.max(0, Math.min(99, next))));
  return (
    <div>
      <div className="mb-1.5 text-[10.5px] font-bold" style={{ color: 'var(--ink-4)' }}>{label}</div>
      <div className="flex items-center justify-between rounded-xl" style={{ background: 'var(--surface-2)', border: '1px solid var(--line-soft)', padding: '5px 6px', height: 48 }}>
        <button
          type="button"
          aria-label={`Decrease ${label}`}
          onClick={() => set(n - 1)}
          className="fmx-press grid place-items-center"
          style={{ width: 36, height: 36, borderRadius: 9, border: 'none', background: 'var(--surface-3)', color: 'var(--ink-2)', fontSize: 20, fontWeight: 700 }}
        >
          −
        </button>
        <span className="fmx-exp fmx-num" style={{ fontSize: 22, fontWeight: 800, color: 'var(--ink)' }}>{n}</span>
        <button
          type="button"
          aria-label={`Increase ${label}`}
          onClick={() => set(n + 1)}
          className="fmx-press grid place-items-center"
          style={{ width: 36, height: 36, borderRadius: 9, border: 'none', background: 'var(--accent-soft)', color: 'var(--accent-strong, var(--accent))', fontSize: 20, fontWeight: 700 }}
        >
          +
        </button>
      </div>
    </div>
  );
}

function AdvancedInput({
  label,
  value,
  onChange,
  step = 1,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  step?: number;
}) {
  return (
    <label className="block">
      <span className="block text-[9px] uppercase tracking-widest text-[color:var(--ink-3)]">
        {label}
      </span>
      <input
        type="number"
        min={0}
        step={step}
        inputMode="decimal"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="0"
        className="mt-0.5 w-full bg-[color:var(--surface-2)] border border-[color:var(--line)] rounded px-2 py-1.5 text-sm text-[color:var(--ink)] tabular-nums focus:outline-none focus:border-[color:var(--accent)]"
      />
    </label>
  );
}

/** "1st · 29 pts" under a side of the Broadcast hero (from the league table). */
function HeroPos({ p, me }: { p?: { position: number; points: number }; me?: boolean }) {
  if (!p) return null;
  const v = p.position % 100;
  const suf = v >= 11 && v <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][p.position % 10] ?? 'th';
  return <span className={'hb-pos' + (me ? ' me' : '')} style={{ marginTop: 6 }}>{p.position}{suf} · {p.points} pts</span>;
}

/** The position played, tinted by its line (GK / DEF / MID / ATT). */
function PosTag({ pos }: { pos: string }) {
  const line = lineOf(pos);
  const L = line ? LINE[line] : null;
  return (
    <span
      className="shrink-0"
      style={{
        fontSize: 9, fontWeight: 800, letterSpacing: '.04em', padding: '2px 5px', borderRadius: 5,
        background: L ? L.soft : 'var(--surface-3)', color: L ? L.c : 'var(--ink-3)',
      }}
    >
      {pos.toUpperCase()}
    </span>
  );
}
