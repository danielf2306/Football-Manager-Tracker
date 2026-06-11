import * as React from 'react';
import { Sheet, SheetTitle, SheetDescription, SheetCloseButton } from '@/src/components/ui/Sheet';
import { LabelTiny } from '@/src/components/ui/LabelTiny';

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
  total_shots?: number;
  shots_on_target?: number;
  corners?: number;
  fouls?: number;
  pass_accuracy?: number;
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
};

export function MatchDetailSheet({ match, clubName, onClose }: MatchDetailSheetProps) {
  const open = match !== null;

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
              <SheetTitle>Match details</SheetTitle>
              <SheetDescription>
                {match.competition}
                {match.match_date && ` · ${formatDate(match.match_date)}`}
              </SheetDescription>
            </div>
            <SheetCloseButton>✕</SheetCloseButton>
          </>
        )
      }
    >
      {match && <MatchDetailBody match={match} clubName={clubName} />}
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

  const topPerformers = React.useMemo(() => {
    return (match.player_stats ?? [])
      .slice()
      .sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0))
      .slice(0, 5);
  }, [match.player_stats]);

  return (
    <div className="p-4 space-y-5">
      {/* Scoreline */}
      <ScoreCard
        home={home}
        away={away}
        homeScore={homeScore}
        awayScore={awayScore}
        result={result}
      />

      {/* Match metadata */}
      <Meta match={match} />

      {/* Goal events */}
      {events.length > 0 && (
        <section>
          <LabelTiny className="mb-2">Goals</LabelTiny>
          <ul className="space-y-1.5">
            {events.map((e) => (
              <GoalEventRow key={e.id} event={e} />
            ))}
          </ul>
        </section>
      )}

      {/* Team stats */}
      {(match.possession || match.xg || match.total_shots) && (
        <section>
          <LabelTiny className="mb-2">Team performance</LabelTiny>
          <div className="grid grid-cols-2 gap-2">
            {match.possession != null && <StatRow label="Possession" value={`${match.possession}%`} />}
            {match.xg != null && <StatRow label="xG" value={match.xg.toFixed(2)} />}
            {match.total_shots != null && (
              <StatRow
                label="Shots (on target)"
                value={`${match.total_shots} (${match.shots_on_target ?? 0})`}
              />
            )}
            {match.oppda != null && <StatRow label="OPPDA" value={match.oppda.toFixed(1)} />}
            {match.corners != null && <StatRow label="Corners" value={match.corners} />}
            {match.fouls != null && <StatRow label="Fouls" value={match.fouls} />}
            {match.pass_accuracy != null && (
              <StatRow label="Pass accuracy" value={`${match.pass_accuracy}%`} />
            )}
          </div>
        </section>
      )}

      {/* Top performers */}
      {topPerformers.length > 0 && (
        <section>
          <LabelTiny className="mb-2">Top performers</LabelTiny>
          <ul className="space-y-1.5">
            {topPerformers.map((p) => (
              <PlayerRow key={p.player_id} player={p} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function ScoreCard({
  home,
  away,
  homeScore,
  awayScore,
  result,
}: {
  home: string;
  away: string;
  homeScore: number;
  awayScore: number;
  result: 'W' | 'D' | 'L';
}) {
  const tints = {
    W: 'from-emerald-500/15 to-transparent border-emerald-500/30',
    D: 'from-gray-500/10 to-transparent border-gray-500/30',
    L: 'from-rose-500/15 to-transparent border-rose-500/30',
  } as const;
  const labels = { W: 'Win', D: 'Draw', L: 'Loss' } as const;
  const text = {
    W: 'text-emerald-400',
    D: 'text-gray-400',
    L: 'text-rose-400',
  } as const;

  return (
    <div className={`bg-gradient-to-br border rounded-2xl p-4 ${tints[result]}`}>
      <div className="flex items-center justify-between gap-3">
        <div className="flex-1 min-w-0 text-right">
          <p className="text-sm font-semibold text-white truncate">{home}</p>
          <p className="text-[10px] text-gray-500">Home</p>
        </div>
        <div className="flex items-center gap-3 tabular-nums">
          <span className="text-3xl font-bold text-white">{homeScore}</span>
          <span className="text-gray-600">–</span>
          <span className="text-3xl font-bold text-white">{awayScore}</span>
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-white truncate">{away}</p>
          <p className="text-[10px] text-gray-500">Away</p>
        </div>
      </div>
      <div className="mt-3 pt-3 border-t border-white/5 text-center">
        <span className={`text-xs font-bold uppercase tracking-widest ${text[result]}`}>
          {labels[result]}
        </span>
      </div>
    </div>
  );
}

function Meta({ match }: { match: FullMatch }) {
  const items: Array<[string, string | number | null | undefined]> = [
    ['Venue', match.stadium ?? null],
    ['Opp. manager', match.opponent_manager ?? null],
    ['Opp. formation', match.opponent_formation ?? null],
  ].filter(([, v]) => !!v) as Array<[string, string]>;

  if (items.length === 0) return null;
  return (
    <section>
      <LabelTiny className="mb-2">Context</LabelTiny>
      <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[12px]">
        {items.map(([label, value]) => (
          <React.Fragment key={label}>
            <dt className="text-gray-500">{label}</dt>
            <dd className="text-white truncate">{value}</dd>
          </React.Fragment>
        ))}
      </dl>
    </section>
  );
}

function GoalEventRow({ event }: { event: GoalEvent; key?: React.Key }) {
  return (
    <li className="flex items-center gap-3 p-2 rounded-lg bg-[#0a0a15] border border-[#1f2030]">
      <span
        className={
          'shrink-0 text-[11px] font-bold w-9 text-center px-1 py-0.5 rounded tabular-nums ' +
          (event.is_own_goal
            ? 'bg-rose-500/10 text-rose-400'
            : 'team-bg-soft team-text')
        }
      >
        {event.minute}&apos;
      </span>
      <div className="flex-1 min-w-0">
        <p className="text-xs text-white truncate">
          {event.player_name}
          {event.is_penalty && <span className="text-amber-400 ml-1">(pen)</span>}
          {event.is_own_goal && <span className="text-rose-400 ml-1">(OG)</span>}
        </p>
        {event.assist_player_name && (
          <p className="text-[10px] text-gray-500 truncate">
            assist: {event.assist_player_name}
          </p>
        )}
      </div>
    </li>
  );
}

function PlayerRow({ player }: { player: MatchPlayerStat; key?: React.Key }) {
  return (
    <li className="flex items-center gap-3 p-2 rounded-lg bg-[#0a0a15] border border-[#1f2030]">
      <div className="flex-1 min-w-0">
        <p className="text-xs text-white truncate">{player.name}</p>
        <p className="text-[10px] text-gray-500">
          {player.goals > 0 && `${player.goals}G `}
          {player.assists > 0 && `${player.assists}A `}
          {player.yellow_cards > 0 && (
            <span className="text-amber-400">{'🟨'.repeat(player.yellow_cards)} </span>
          )}
          {player.red_cards > 0 && (
            <span className="text-rose-400">{'🟥'.repeat(player.red_cards)} </span>
          )}
        </p>
      </div>
      <span
        className={
          'text-sm font-bold tabular-nums ' +
          (player.rating >= 8
            ? 'team-text'
            : player.rating >= 7
              ? 'text-white'
              : 'text-gray-500')
        }
      >
        {player.rating.toFixed(1)}
      </span>
    </li>
  );
}

function StatRow({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="px-3 py-2 rounded-lg bg-[#0a0a15] border border-[#1f2030]">
      <p className="text-[10px] text-gray-500 uppercase tracking-wider">{label}</p>
      <p className="text-sm font-bold text-white tabular-nums mt-0.5">{value}</p>
    </div>
  );
}

function formatDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  return `${m[3]}/${m[2]}/${m[1].slice(2)}`;
}
