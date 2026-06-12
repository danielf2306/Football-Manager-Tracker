import * as React from 'react';
import { Sheet, SheetTitle, SheetDescription, SheetCloseButton } from '@/src/components/ui/Sheet';
import { LabelTiny } from '@/src/components/ui/LabelTiny';
import { ALL_KNOWN_COMPETITIONS } from '@/src/leagues';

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
  /**
   * Invoked after a successful edit so the parent can invalidate the
   * stats cache (which then propagates fresh data back into this sheet
   * via the `match` prop).
   */
  onMatchUpdated?: () => void;
};

export function MatchDetailSheet({
  match,
  clubName,
  onClose,
  onMatchUpdated,
}: MatchDetailSheetProps) {
  const open = match !== null;
  const [editing, setEditing] = React.useState(false);

  // Reset edit mode any time we open a different match (or close).
  const matchId = match?.id ?? null;
  React.useEffect(() => {
    setEditing(false);
  }, [matchId]);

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
              <button
                type="button"
                onClick={() => setEditing(true)}
                className="text-[11px] uppercase tracking-widest font-semibold text-gray-400 hover:text-white px-2 py-1 rounded-md border border-[#1f2030] hover:border-[#2a2a3a]"
                aria-label="Edit match"
              >
                Edit
              </button>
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

/* ─── Edit Match form ─────────────────────────────────────────────────── */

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
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const competitionOptions = React.useMemo(() => {
    // Show the known list plus the current value if it's not in there yet
    // (e.g. a save with a custom-named cup).
    const set = new Set<string>(ALL_KNOWN_COMPETITIONS);
    if (match.competition) set.add(match.competition);
    return [...set].sort();
  }, [match.competition]);

  const canSave =
    opponent.trim().length > 0 &&
    competition.trim().length > 0 &&
    !saving;

  const handleSave = async () => {
    if (!canSave) return;
    setSaving(true);
    setError(null);
    try {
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
      className="p-4 space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        handleSave();
      }}
    >
      <Field label="Opponent">
        <input
          type="text"
          value={opponent}
          onChange={(e) => setOpponent(e.target.value)}
          className="w-full bg-[#0a0a15] border border-[#1f2030] rounded-md px-3 py-2 text-sm text-white focus:outline-none focus:border-[#2a2a3a]"
          autoFocus
        />
      </Field>

      <Field label="Competition">
        <select
          value={competition}
          onChange={(e) => setCompetition(e.target.value)}
          className="w-full bg-[#0a0a15] border border-[#1f2030] rounded-md px-3 py-2 text-sm text-white focus:outline-none focus:border-[#2a2a3a]"
        >
          {competitionOptions.map((c) => (
            <option key={c} value={c} className="bg-[#0a0a15]">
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
          className="w-full bg-[#0a0a15] border border-[#1f2030] rounded-md px-3 py-2 text-sm text-white focus:outline-none focus:border-[#2a2a3a]"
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

      {error && (
        <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/30 rounded-md px-3 py-2">
          {error}
        </p>
      )}

      <div className="flex gap-2 pt-1">
        <button
          type="button"
          onClick={onCancel}
          className="flex-1 px-3 py-2.5 rounded-md bg-[#0a0a15] border border-[#1f2030] text-sm text-gray-300 hover:text-white hover:border-[#2a2a3a]"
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

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="text-[10px] uppercase tracking-widest text-gray-500 font-semibold">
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
          : 'bg-[#0a0a15] border-[#1f2030] text-gray-400 hover:text-white')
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
    <div className="bg-[#0a0a15] border border-[#1f2030] rounded-md px-3 py-2">
      <span className="block text-[9px] uppercase tracking-widest text-gray-500">
        {sublabel}
      </span>
      <input
        type="number"
        min={0}
        max={20}
        inputMode="numeric"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full bg-transparent text-2xl font-bold text-white tabular-nums focus:outline-none mt-0.5"
      />
    </div>
  );
}
