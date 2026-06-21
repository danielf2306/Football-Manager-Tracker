import * as React from 'react';
import { Sheet, SheetTitle, SheetDescription, SheetCloseButton } from '@/src/components/ui/Sheet';
import { LabelTiny } from '@/src/components/ui/LabelTiny';
import { ConfirmDialog } from '@/src/components/ui/ConfirmDialog';
import { ALL_KNOWN_COMPETITIONS } from '@/src/leagues';
import { useToast } from '../hooks/ToastProvider';
import { CountUp, GlowField, resultTint, ratingColor } from '../components/motion';
import { clubAccent } from '../lib/clubColor';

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
};

export type FullMatch = {
  id: number;
  opponent: string;
  competition: string;
  goals_for: number;
  goals_against: number;
  match_date: string | null;
  venue: 'home' | 'away';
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
  opponent_formation?: string | null;
  stadium?: string | null;
  goal_events?: GoalEvent[];
  player_stats?: MatchPlayerStat[];
};

export type MatchDetailSheetProps = {
  match: FullMatch | null;
  clubName: string | null;
  onClose: () => void;
  /**
   * Invoked after a successful edit so the parent can invalidate the
   * stats cache (which then propagates fresh data back into this sheet
   * via the `match` prop).
   */
  onMatchUpdated?: () => void;
  /** Same as onMatchUpdated but fires after a destructive delete. */
  onMatchDeleted?: () => void;
};

export function MatchDetailSheet({
  match,
  clubName,
  onClose,
  onMatchUpdated,
  onMatchDeleted,
}: MatchDetailSheetProps) {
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
                {match.competition}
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
      {match && !editing && <MatchDetailBody match={match} clubName={clubName} />}
      {match && editing && (
        <EditMatchForm
          match={match}
          onCancel={() => setEditing(false)}
          onSaved={() => {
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
}: {
  match: FullMatch;
  clubName: string | null;
}) {
  const result =
    match.goals_for > match.goals_against
      ? 'W'
      : match.goals_for === match.goals_against
        ? 'D'
        : 'L';

  const home = match.venue === 'home' ? clubName ?? 'You' : match.opponent;
  const away = match.venue === 'home' ? match.opponent : clubName ?? 'You';
  const homeScore = match.venue === 'home' ? match.goals_for : match.goals_against;
  const awayScore = match.venue === 'home' ? match.goals_against : match.goals_for;

  const events = (match.goal_events ?? []).slice().sort((a, b) => a.minute - b.minute);

  // Every player who featured, best-rated first — the full squad, not a top-5
  // slice (the old cap hid most of the lineup on the match page).
  const squad = React.useMemo(() => {
    return (match.player_stats ?? [])
      .slice()
      .sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
  }, [match.player_stats]);

  // Man of the Match = the top-rated player who actually carries a rating.
  const motm = squad.length > 0 && squad[0].rating > 0 ? squad[0] : null;

  const perf: Array<{ label: string; value: string; bar: number }> = [];
  if (match.possession != null)
    perf.push({ label: 'Possession', value: `${match.possession}%`, bar: match.possession });
  if (match.xg != null)
    perf.push({ label: 'Expected goals', value: match.xg.toFixed(2), bar: Math.min(100, (match.xg / 3) * 100) });
  if (match.total_shots != null)
    perf.push({
      label: 'Shots (on target)',
      value: `${match.total_shots} (${match.shots_on_target ?? 0})`,
      bar: Math.min(100, (match.total_shots / 35) * 100),
    });
  if (match.pass_accuracy != null)
    perf.push({ label: 'Pass accuracy', value: `${match.pass_accuracy}%`, bar: match.pass_accuracy });
  if (match.oppda != null)
    perf.push({ label: 'OPPDA', value: match.oppda.toFixed(1), bar: 100 - Math.min(100, (match.oppda / 20) * 100) });
  if (match.corners != null)
    perf.push({ label: 'Corners', value: String(match.corners), bar: Math.min(100, (match.corners / 25) * 100) });

  return (
    <div className="p-4 space-y-5" style={{ fontFamily: 'var(--font-sans)' }}>
      <ScoreCard home={home} away={away} homeScore={homeScore} awayScore={awayScore} result={result} match={match} />

      {motm && <MotmCard player={motm} />}

      <Meta match={match} />

      {events.length > 0 && (
        <section>
          <SecLabel>Goals</SecLabel>
          <ul className="space-y-2">
            {events.map((e) => (
              <GoalEventRow key={e.id} event={e} />
            ))}
          </ul>
        </section>
      )}

      {perf.length > 0 && (
        <section>
          <SecLabel>Team performance</SecLabel>
          <div className="rounded-2xl border p-4 space-y-3.5" style={{ background: 'var(--surface)', borderColor: 'var(--line-soft)' }}>
            {perf.map((p, i) => (
              <PerfRow key={p.label} label={p.label} value={p.value} bar={p.bar} index={i} />
            ))}
          </div>
        </section>
      )}

      {squad.length > 0 && (
        <section>
          <SecLabel>Squad ({squad.length})</SecLabel>
          <ul className="space-y-2">
            {squad.map((p) => (
              <PlayerRow key={p.player_id} player={p} isMotm={motm?.player_id === p.player_id} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function MotmCard({ player }: { player: MatchPlayerStat }) {
  const tint = ratingColor(player.rating);
  const contribs: string[] = [];
  if (player.goals > 0) contribs.push(`${player.goals} goal${player.goals > 1 ? 's' : ''}`);
  if (player.assists > 0) contribs.push(`${player.assists} assist${player.assists > 1 ? 's' : ''}`);
  if (player.yellow_cards > 0) contribs.push(`${player.yellow_cards} yellow`);
  if (player.red_cards > 0) contribs.push('sent off');
  return (
    <div
      className="relative overflow-hidden rounded-2xl border flex items-center gap-3.5 px-4 py-3.5"
      style={{
        background: `linear-gradient(150deg, color-mix(in srgb, ${tint} 14%, var(--surface-2)), var(--surface))`,
        borderColor: `color-mix(in srgb, ${tint} 30%, var(--line-soft))`,
      }}
    >
      <GlowField tint={tint} />
      <div
        className="relative shrink-0 grid place-items-center rounded-2xl"
        style={{
          width: 52,
          height: 52,
          background: `color-mix(in srgb, ${tint} 18%, transparent)`,
          border: `1.5px solid color-mix(in srgb, ${tint} 45%, transparent)`,
        }}
      >
        <span className="fmx-exp fmx-num text-[19px] font-extrabold" style={{ color: tint }}>
          {player.rating.toFixed(1)}
        </span>
      </div>
      <div className="relative min-w-0 flex-1">
        <div className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-[0.13em]" style={{ color: tint }}>
          <span aria-hidden>★</span> Man of the Match
        </div>
        <p className="text-[15.5px] font-bold truncate mt-0.5" style={{ color: 'var(--ink)' }}>
          {player.name}
        </p>
        {contribs.length > 0 && (
          <p className="text-[11.5px] font-medium truncate" style={{ color: 'var(--ink-3)' }}>
            {contribs.join(' · ')}
          </p>
        )}
      </div>
    </div>
  );
}

function SecLabel({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="mb-2.5 text-[12px] font-bold uppercase tracking-[0.13em]" style={{ color: 'var(--ink-3)' }}>
      {children}
    </h3>
  );
}

function PerfRow({ label, value, bar, index }: { label: string; value: string; bar: number; index: number; key?: React.Key }) {
  return (
    <div>
      <div className="flex items-center justify-between mb-1.5">
        <span className="text-[12.5px] font-semibold" style={{ color: 'var(--ink-2)' }}>{label}</span>
        <span className="fmx-num text-[12.5px] font-bold" style={{ color: 'var(--ink)' }}>{value}</span>
      </div>
      <div className="fmx-bar">
        <i style={{ width: `${Math.max(2, Math.min(100, bar))}%`, ['--bi' as string]: index }} />
      </div>
    </div>
  );
}

function ScoreCard({
  home,
  away,
  homeScore,
  awayScore,
  result,
  match,
}: {
  home: string;
  away: string;
  homeScore: number;
  awayScore: number;
  result: 'W' | 'D' | 'L';
  match: FullMatch;
}) {
  const tint = resultTint(result);
  const label = { W: 'WIN', D: 'DRAW', L: 'LOSS' }[result];
  // Opponent's brand colour drives their name tint, continuing the identity
  // colouring from the matches list. The opponent is whichever side isn't us.
  const accent = clubAccent(match.opponent);
  const opponentSide: 'home' | 'away' = match.venue === 'home' ? 'away' : 'home';
  return (
    <div
      className="relative overflow-hidden rounded-2xl border text-center"
      style={{
        background: `linear-gradient(160deg, color-mix(in srgb, ${tint} 13%, var(--surface-2)), var(--surface))`,
        borderColor: `color-mix(in srgb, ${tint} 28%, var(--line-soft))`,
        padding: '20px 18px',
        ['--club-h' as never]: accent.h,
        ['--club-s' as never]: accent.s,
      }}
    >
      <GlowField tint={tint} />
      <span
        className="relative inline-flex items-center h-[22px] px-2.5 rounded-full text-[11px] font-bold tracking-wide"
        style={{ background: `color-mix(in srgb, ${tint} 16%, transparent)`, color: tint }}
      >
        {label}
      </span>
      <div className="relative flex items-center justify-center gap-4 mt-3.5">
        <div className="flex-1 text-right min-w-0">
          <p
            className={'text-[13px] font-bold truncate' + (opponentSide === 'home' ? ' fmx-club-name' : '')}
            style={opponentSide === 'home' ? undefined : { color: 'var(--ink)' }}
          >
            {home}
          </p>
          <p className="text-[10.5px] font-semibold" style={{ color: 'var(--ink-3)' }}>Home</p>
        </div>
        <div className="fmx-exp fmx-num shrink-0" style={{ fontSize: 44, fontWeight: 800, letterSpacing: '-0.02em', lineHeight: 1, color: 'var(--ink)' }}>
          <CountUp value={homeScore} dur={650} />
          <span style={{ color: 'var(--ink-4)', margin: '0 6px' }}>–</span>
          <CountUp value={awayScore} dur={650} />
        </div>
        <div className="flex-1 text-left min-w-0">
          <p
            className={'text-[13px] font-bold truncate' + (opponentSide === 'away' ? ' fmx-club-name' : '')}
            style={opponentSide === 'away' ? undefined : { color: 'var(--ink)' }}
          >
            {away}
          </p>
          <p className="text-[10.5px] font-semibold" style={{ color: 'var(--ink-3)' }}>Away</p>
        </div>
      </div>
      {match.match_date && (
        <p className="relative mt-3 text-[11px] font-semibold" style={{ color: 'var(--ink-3)' }}>
          {match.competition} · {formatDate(match.match_date)}
        </p>
      )}
    </div>
  );
}

function Meta({ match }: { match: FullMatch }) {
  const items: Array<[string, string]> = (
    [
      ['Venue', match.stadium ?? null],
      ['Opp. manager', match.opponent_manager ?? null],
      ['Opp. formation', match.opponent_formation ?? null],
    ] as Array<[string, string | null]>
  ).filter(([, v]) => !!v) as Array<[string, string]>;

  if (items.length === 0) return null;
  return (
    <div className="grid grid-cols-3 gap-2">
      {items.map(([label, value]) => (
        <div key={label} className="rounded-xl border px-3 py-2 text-center" style={{ background: 'var(--surface)', borderColor: 'var(--line-soft)' }}>
          <div className="text-[9.5px] font-bold uppercase tracking-[0.06em]" style={{ color: 'var(--ink-4)' }}>{label}</div>
          <div className="fmx-num text-[12.5px] font-bold truncate mt-0.5" style={{ color: 'var(--ink)' }}>{value}</div>
        </div>
      ))}
    </div>
  );
}

function GoalEventRow({ event }: { event: GoalEvent; key?: React.Key }) {
  const minuteStyle = event.is_own_goal
    ? { background: 'var(--neg-soft)', color: 'var(--neg)' }
    : { background: 'var(--accent-soft)', color: 'var(--accent)' };
  return (
    <li className="flex items-center gap-3 rounded-xl border px-3 py-2" style={{ background: 'var(--surface)', borderColor: 'var(--line-soft)' }}>
      <span className="fmx-num shrink-0 text-[11px] font-bold w-9 text-center px-1 py-0.5 rounded" style={minuteStyle}>
        {event.minute}&apos;
      </span>
      <div className="flex-1 min-w-0">
        <p className="text-[13px] font-semibold truncate" style={{ color: 'var(--ink)' }}>
          {event.player_name}
          {event.is_penalty && <span className="ml-1" style={{ color: 'var(--warn)' }}>(pen)</span>}
          {event.is_own_goal && <span className="ml-1" style={{ color: 'var(--neg)' }}>(OG)</span>}
        </p>
        {event.assist_player_name && (
          <p className="text-[11px] truncate" style={{ color: 'var(--ink-3)' }}>assist: {event.assist_player_name}</p>
        )}
      </div>
    </li>
  );
}

function PlayerRow({ player, isMotm }: { player: MatchPlayerStat; isMotm?: boolean; key?: React.Key }) {
  const rated = player.rating > 0;
  const tint = ratingColor(player.rating);
  return (
    <li
      className="flex items-center gap-3 rounded-xl border px-3 py-2.5"
      style={{
        background: 'var(--surface)',
        borderColor: isMotm ? `color-mix(in srgb, ${tint} 38%, var(--line-soft))` : 'var(--line-soft)',
      }}
    >
      <div className="flex-1 min-w-0">
        <p className="text-[13.5px] font-semibold truncate" style={{ color: 'var(--ink)' }}>
          {isMotm && <span aria-hidden style={{ color: tint, marginRight: 4 }}>★</span>}
          {player.name}
        </p>
        <p className="text-[11px]" style={{ color: 'var(--ink-3)' }}>
          {player.goals > 0 && <span style={{ color: 'var(--pos)', fontWeight: 700 }}>{player.goals}G </span>}
          {player.assists > 0 && `${player.assists}A `}
          {player.yellow_cards > 0 && <span style={{ color: 'var(--warn)' }}>{'🟨'.repeat(player.yellow_cards)} </span>}
          {player.red_cards > 0 && <span style={{ color: 'var(--neg)' }}>{'🟥'.repeat(player.red_cards)} </span>}
        </p>
      </div>
      <span className="fmx-exp fmx-num text-[15px] font-extrabold" style={{ color: tint }}>
        {rated ? player.rating.toFixed(1) : '–'}
      </span>
    </li>
  );
}

function formatDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  return `${m[3]}/${m[2]}/${m[1].slice(2)}`;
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
  onSaved: () => void;
}) {
  const [opponent, setOpponent] = React.useState(match.opponent);
  const [competition, setCompetition] = React.useState(match.competition);
  const [matchDate, setMatchDate] = React.useState(match.match_date ?? '');
  const [venue, setVenue] = React.useState<'home' | 'away'>(match.venue);
  const [goalsFor, setGoalsFor] = React.useState<string>(String(match.goals_for));
  const [goalsAgainst, setGoalsAgainst] = React.useState<string>(String(match.goals_against));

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

  const [showAdvanced, setShowAdvanced] = React.useState(false);
  const [stadiumOptions, setStadiumOptions] = React.useState<string[]>([]);
  React.useEffect(() => {
    let cancelled = false;
    fetch('/api/stadiums')
      .then((r) => r.json())
      .then((rows: Array<{ name: string }>) => {
        if (!cancelled) setStadiumOptions(rows.map((r) => r.name).filter(Boolean));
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

  const competitionOptions = React.useMemo(() => {
    const set = new Set<string>(ALL_KNOWN_COMPETITIONS);
    if (match.competition) set.add(match.competition);
    return [...set].sort();
  }, [match.competition]);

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
      onSaved();
    } catch (e: any) {
      setError(e.message || 'Failed to save');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      className="p-4 space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        handleSave();
      }}
    >
      {/* ─── Basics ──────────────────────────────────────────────── */}
      <Field label="Opponent">
        <input
          type="text"
          value={opponent}
          onChange={(e) => setOpponent(e.target.value)}
          className="w-full bg-[color:var(--surface-2)] border border-[color:var(--line)] rounded-md px-3 py-2 text-sm text-[color:var(--ink)] focus:outline-none focus:border-[color:var(--accent)]"
          autoFocus
        />
      </Field>

      <Field label="Competition">
        <select
          value={competition}
          onChange={(e) => setCompetition(e.target.value)}
          className="w-full bg-[color:var(--surface-2)] border border-[color:var(--line)] rounded-md px-3 py-2 text-sm text-[color:var(--ink)] focus:outline-none focus:border-[color:var(--accent)]"
        >
          {competitionOptions.map((c) => (
            <option key={c} value={c} className="bg-[color:var(--surface-2)]">
              {c}
            </option>
          ))}
        </select>
      </Field>

      <Field label="Date">
        <input
          type="date"
          value={matchDate ?? ''}
          onChange={(e) => setMatchDate(e.target.value)}
          className="w-full bg-[color:var(--surface-2)] border border-[color:var(--line)] rounded-md px-3 py-2 text-sm text-[color:var(--ink)] focus:outline-none focus:border-[color:var(--accent)]"
        />
      </Field>

      <Field label="Venue">
        <div className="grid grid-cols-2 gap-2">
          <VenueButton
            label="Home"
            active={venue === 'home'}
            onClick={() => setVenue('home')}
          />
          <VenueButton
            label="Away"
            active={venue === 'away'}
            onClick={() => setVenue('away')}
          />
        </div>
      </Field>

      <Field label="Final score">
        <div className="grid grid-cols-2 gap-2">
          <ScoreInput
            sublabel={venue === 'home' ? 'You (H)' : 'You (A)'}
            value={goalsFor}
            onChange={setGoalsFor}
          />
          <ScoreInput
            sublabel="Opponent"
            value={goalsAgainst}
            onChange={setGoalsAgainst}
          />
        </div>
      </Field>

      {/* ─── Match context ───────────────────────────────────────── */}
      <section className="space-y-3">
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

        <div className="grid grid-cols-2 gap-2">
          <Field label="Opponent manager">
            <input
              type="text"
              value={opponentManager}
              onChange={(e) => setOpponentManager(e.target.value)}
              placeholder="e.g. Pep Guardiola"
              className="w-full bg-[color:var(--surface-2)] border border-[color:var(--line)] rounded-md px-3 py-2 text-sm text-[color:var(--ink)] focus:outline-none focus:border-[color:var(--accent)]"
            />
          </Field>

          <Field label="Opponent formation">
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
      </section>

      {/* ─── Advanced metrics (collapsible) ──────────────────────── */}
      <section>
        <button
          type="button"
          onClick={() => setShowAdvanced((v) => !v)}
          aria-expanded={showAdvanced}
          className="flex items-center gap-2 mb-2 w-full text-left group select-none"
        >
          <span className="text-[10px] uppercase tracking-widest text-[color:var(--ink-3)] font-semibold group-hover:text-[color:var(--ink-2)] transition-colors">
            Advanced metrics
          </span>
          <span
            aria-hidden="true"
            className={
              'ml-auto text-[color:var(--ink-3)] text-[10px] transition-transform duration-150 ' +
              (showAdvanced ? 'rotate-180' : '')
            }
          >
            ▾
          </span>
        </button>

        {showAdvanced && (
          <div className="rounded-md border border-[color:var(--line)] bg-[color:var(--surface-2)] p-3 grid grid-cols-2 gap-2">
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
        )}
      </section>

      {/* ─── Goal events ─────────────────────────────────────────── */}
      <section>
        <div className="flex items-baseline justify-between mb-2">
          <span className="text-[10px] uppercase tracking-widest text-[color:var(--ink-3)] font-semibold">
            Goal events ({goalEvents.length})
          </span>
          <button
            type="button"
            onClick={() =>
              setGoalEvents((prev) => [
                ...prev,
                {
                  uid: nextEditUid(),
                  player_name: '',
                  assist_player_name: '',
                  minute: 0,
                  is_penalty: false,
                  is_own_goal: false,
                },
              ])
            }
            className="text-[11px] uppercase tracking-widest font-semibold team-text hover:underline"
          >
            + Add
          </button>
        </div>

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
                onRemove={() =>
                  setGoalEvents((prev) => prev.filter((_, i) => i !== idx))
                }
              />
            ))}
          </ul>
        )}
      </section>

      {/* ─── Player stats ────────────────────────────────────────── */}
      <section>
        <div className="flex items-baseline justify-between mb-2">
          <span className="text-[10px] uppercase tracking-widest text-[color:var(--ink-3)] font-semibold">
            Player stats ({playerStats.length})
          </span>
          <button
            type="button"
            onClick={openAddPlayer}
            className="text-[11px] uppercase tracking-widest font-semibold team-text hover:underline"
          >
            + Add
          </button>
        </div>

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
                onRemove={() =>
                  setPlayerStats((prev) => prev.filter((_, i) => i !== idx))
                }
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
      </section>

      {error && (
        <p className="text-xs text-[color:var(--neg)] bg-rose-500/10 border border-rose-500/30 rounded-md px-3 py-2">
          {error}
        </p>
      )}

      {/* Sticky action bar — always reachable on the long form without
          scrolling to the very bottom. -mx-4/px-4 lets the surface span the
          full sheet width; the top border + surface fill mask scrolled content. */}
      <div
        className="sticky bottom-0 -mx-4 px-4 pt-3 pb-1 flex gap-2"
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
          className="flex-1 px-3 py-2.5 rounded-md team-bg text-sm text-white font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {saving ? 'Saving…' : 'Save'}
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
            value={event.minute || ''}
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
        <select value={newPosition} onChange={(e) => onNewPositionChange(e.target.value)} className={fieldCls}>
          <option value="">Position…</option>
          <option value="Goalkeeper">Goalkeeper</option>
          <option value="Defender">Defender</option>
          <option value="Midfielder">Midfielder</option>
          <option value="Attacker">Attacker</option>
        </select>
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
            step={0.1}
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
      <span className="text-[10px] uppercase tracking-widest text-[color:var(--ink-3)] font-semibold">
        {label}
      </span>
      <div className="mt-1">{children}</div>
    </label>
  );
}

function VenueButton({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={
        'px-3 py-2.5 rounded-md text-sm font-semibold border ' +
        (active
          ? 'team-bg team-border text-white'
          : 'bg-[color:var(--surface-2)] border-[color:var(--line)] text-[color:var(--ink-2)] hover:text-[color:var(--ink)]')
      }
    >
      {label}
    </button>
  );
}

function ScoreInput({
  sublabel,
  value,
  onChange,
}: {
  sublabel: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="bg-[color:var(--surface-2)] border border-[color:var(--line)] rounded-md px-3 py-2">
      <span className="block text-[9px] uppercase tracking-widest text-[color:var(--ink-3)]">
        {sublabel}
      </span>
      <input
        type="number"
        min={0}
        max={20}
        inputMode="numeric"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full bg-transparent text-2xl font-bold text-[color:var(--ink)] tabular-nums focus:outline-none mt-0.5"
      />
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
