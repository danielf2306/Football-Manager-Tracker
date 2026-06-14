import * as React from 'react';
import {
  Sheet,
  SheetTitle,
  SheetDescription,
  SheetCloseButton,
} from '@/src/components/ui/Sheet';
import { KpiTile } from '@/src/components/ui/KpiTile';
import { LabelTiny } from '@/src/components/ui/LabelTiny';
import { useFetch } from '../hooks/useFetch';
import type { FullMatch } from './MatchDetailSheet';

type H2HMatch = {
  id: number;
  opponent: string;
  competition: string;
  goals_for: number;
  goals_against: number;
  match_date: string | null;
  venue: 'home' | 'away';
  season_id: number;
  season_name?: string | null;
  opponent_manager?: string | null;
  stadium?: string | null;
};

type H2HResponse = {
  matches?: H2HMatch[];
  record?: {
    wins: number;
    draws: number;
    losses: number;
    goalsFor: number;
    goalsAgainst: number;
    totalMatches: number;
  };
};

/* ──────────────────────────────────────────────────────────────────────────
   TeamProfileSheet — opens when a league-table row's team name is tapped.

   Shows the head-to-head record against that team in the current season
   plus every match against them. No extra fetch — we filter the season's
   matches in memory.
   ────────────────────────────────────────────────────────────────────── */

export type TeamProfileSheetProps = {
  teamName: string | null;
  matches: FullMatch[];
  clubName: string | null;
  onClose: () => void;
  onSelectMatch?: (matchId: number) => void;
};

export function TeamProfileSheet({
  teamName,
  matches,
  clubName,
  onClose,
  onSelectMatch,
}: TeamProfileSheetProps) {
  const open = teamName !== null;
  const vs = React.useMemo(
    () => (teamName ? matches.filter((m) => m.opponent === teamName) : []),
    [matches, teamName],
  );
  const isSelf = !!(clubName && teamName && clubName === teamName);

  // All-time history vs this opponent comes from the team-scoped H2H
  // endpoint. We only fire it when the sheet's actually open and there's
  // a club name to anchor the team_name query on.
  const url =
    open && teamName && clubName && !isSelf
      ? `/api/teams/${encodeURIComponent(clubName)}/opponents/${encodeURIComponent(teamName)}`
      : null;
  const { data: h2h } = useFetch<H2HResponse>(url, {
    persistKey: url ?? undefined,
  });

  return (
    <Sheet
      open={open}
      onClose={onClose}
      desktopWidth={460}
      ariaLabel="Team profile"
      header={
        teamName && (
          <>
            <div className="min-w-0">
              <SheetTitle>{teamName}</SheetTitle>
              <SheetDescription>
                {isSelf ? 'This is your club' : `Head-to-head · ${vs.length} ${vs.length === 1 ? 'match' : 'matches'} this season`}
              </SheetDescription>
            </div>
            <SheetCloseButton>✕</SheetCloseButton>
          </>
        )
      }
    >
      {teamName && (
        <Body
          teamName={teamName}
          matches={vs}
          isSelf={isSelf}
          h2h={h2h ?? null}
          onSelectMatch={onSelectMatch}
        />
      )}
    </Sheet>
  );
}

function Body({
  teamName,
  matches,
  isSelf,
  h2h,
  onSelectMatch,
}: {
  teamName: string;
  matches: FullMatch[];
  isSelf: boolean;
  h2h: H2HResponse | null;
  onSelectMatch?: (matchId: number) => void;
}) {
  const summary = React.useMemo(() => summarize(matches), [matches]);
  const allTime = h2h?.record ?? null;
  const allTimeMatches = h2h?.matches ?? [];

  if (matches.length === 0 && allTimeMatches.length === 0) {
    return (
      <div className="p-4">
        <KpiTile>
          <p className="text-xs text-[color:var(--ink-3)] text-center py-3">
            {isSelf
              ? 'No matches against yourself — pick another club from the table.'
              : `No matches against ${teamName} recorded yet.`}
          </p>
        </KpiTile>
      </div>
    );
  }

  // Derive stadium splits + manager splits from the all-time match list
  // when we have it; falls back to the season list when not.
  const projectedMatches: Array<{
    id?: number;
    venue: 'home' | 'away' | 'neutral';
    goals_for: number;
    goals_against: number;
    stadium?: string | null;
    opponent_manager?: string | null;
    competition: string;
    season_name?: string | null;
    season_id?: number;
    match_date: string | null;
  }> = allTimeMatches.length > 0 ? allTimeMatches : matches;

  const stadiumSplits = aggregate(
    projectedMatches,
    (m) => m.stadium ?? null,
  );
  const managerSplits = aggregate(
    projectedMatches,
    (m) => m.opponent_manager ?? null,
  );

  // Form pips — last 5 of the freshest source available.
  const lastFive = [...projectedMatches]
    .sort((a, b) => (b.match_date ?? '').localeCompare(a.match_date ?? ''))
    .slice(0, 5)
    .map((m) =>
      m.goals_for > m.goals_against
        ? 'W'
        : m.goals_for === m.goals_against
          ? 'D'
          : 'L',
    );

  return (
    <div className="p-4 space-y-4">
      {/* This season summary */}
      <section>
        <LabelTiny className="mb-2">This season</LabelTiny>
        <div className="grid grid-cols-4 gap-2">
          <SummaryTile label="W" value={summary.wins} tone="win" />
          <SummaryTile label="D" value={summary.draws} tone="draw" />
          <SummaryTile label="L" value={summary.losses} tone="loss" />
          <SummaryTile
            label="GF–GA"
            value={`${summary.goals_for}–${summary.goals_against}`}
          />
        </div>
      </section>

      {/* All-time H2H — only when we have data from a different season */}
      {allTime && allTime.totalMatches > matches.length && (
        <section>
          <LabelTiny className="mb-2">
            All-time · {allTime.totalMatches} matches
          </LabelTiny>
          <div className="grid grid-cols-4 gap-2">
            <SummaryTile label="W" value={allTime.wins} tone="win" />
            <SummaryTile label="D" value={allTime.draws} tone="draw" />
            <SummaryTile label="L" value={allTime.losses} tone="loss" />
            <SummaryTile
              label="GF–GA"
              value={`${allTime.goalsFor}–${allTime.goalsAgainst}`}
            />
          </div>
        </section>
      )}

      {lastFive.length > 0 && (
        <section>
          <LabelTiny className="mb-2">Form · last {lastFive.length}</LabelTiny>
          <div className="flex gap-1.5">
            {lastFive.reverse().map((r, i) => (
              <span
                key={i}
                className={
                  'inline-flex items-center justify-center w-7 h-7 rounded-md text-[11px] font-bold border ' +
                  (r === 'W'
                    ? 'bg-emerald-500/15 text-[color:var(--pos)] border-emerald-500/40'
                    : r === 'D'
                      ? 'bg-gray-500/15 text-[color:var(--ink-2)] border-gray-500/40'
                      : 'bg-rose-500/15 text-[color:var(--neg)] border-rose-500/40')
                }
              >
                {r}
              </span>
            ))}
          </div>
        </section>
      )}

      {stadiumSplits.length > 0 && (
        <section>
          <LabelTiny className="mb-2">Stadium splits</LabelTiny>
          <KpiTile noPadding className="overflow-hidden">
            <ul className="divide-y divide-[#1f2030]">
              {stadiumSplits.map((s) => (
                <SplitRow key={s.label} row={s} />
              ))}
            </ul>
          </KpiTile>
        </section>
      )}

      {managerSplits.length > 0 && (
        <section>
          <LabelTiny className="mb-2">Manager splits</LabelTiny>
          <KpiTile noPadding className="overflow-hidden">
            <ul className="divide-y divide-[#1f2030]">
              {managerSplits.map((s) => (
                <SplitRow key={s.label} row={s} />
              ))}
            </ul>
          </KpiTile>
        </section>
      )}

      <section>
        <LabelTiny className="mb-2">
          Matches · {projectedMatches.length}
        </LabelTiny>
        <KpiTile noPadding className="overflow-hidden">
          <ul className="divide-y divide-[#1f2030]">
            {[...projectedMatches]
              .sort((a, b) => {
                const ad = a.match_date ?? '';
                const bd = b.match_date ?? '';
                if (ad === bd) return (b.id ?? 0) - (a.id ?? 0);
                return bd.localeCompare(ad);
              })
              .slice(0, 50)
              .map((m) => (
                <MatchRow
                  key={m.id ?? `${m.match_date}-${m.competition}-${m.goals_for}`}
                  match={m as FullMatch}
                  onSelect={onSelectMatch && m.id != null ? () => onSelectMatch(m.id!) : undefined}
                />
              ))}
          </ul>
          {projectedMatches.length > 50 && (
            <p className="px-3 py-2.5 border-t border-[#1f2030] text-[10px] uppercase tracking-widest font-semibold text-[color:var(--ink-3)] text-center">
              + {projectedMatches.length - 50} earlier
            </p>
          )}
        </KpiTile>
      </section>
    </div>
  );
}

function aggregate(
  matches: Array<{ venue?: string; goals_for: number; goals_against: number }>,
  bucketKey: (m: any) => string | null,
): Array<{ label: string; played: number; wins: number; draws: number; losses: number; gf: number; ga: number; winRate: number }> {
  const map = new Map<string, { label: string; played: number; wins: number; draws: number; losses: number; gf: number; ga: number }>();
  for (const m of matches) {
    const key = bucketKey(m);
    if (!key) continue;
    const slot = map.get(key) ?? {
      label: key,
      played: 0,
      wins: 0,
      draws: 0,
      losses: 0,
      gf: 0,
      ga: 0,
    };
    slot.played += 1;
    if (m.goals_for > m.goals_against) slot.wins += 1;
    else if (m.goals_for === m.goals_against) slot.draws += 1;
    else slot.losses += 1;
    slot.gf += m.goals_for;
    slot.ga += m.goals_against;
    map.set(key, slot);
  }
  return Array.from(map.values())
    .map((s) => ({
      ...s,
      winRate: s.played > 0 ? (s.wins / s.played) * 100 : 0,
    }))
    .sort((a, b) => b.played - a.played);
}

function SplitRow({
  row,
}: {
  row: { label: string; played: number; wins: number; draws: number; losses: number; gf: number; ga: number; winRate: number };
  key?: React.Key;
}) {
  return (
    <li className="flex items-baseline justify-between gap-3 px-3 py-2.5">
      <div className="min-w-0">
        <p className="text-sm text-[color:var(--ink)] font-semibold truncate">{row.label}</p>
        <p className="text-[10px] text-[color:var(--ink-3)] tabular-nums">
          {row.played}P · <span className="team-text">{row.wins}W</span>{' '}
          {row.draws}D <span className="text-[color:var(--neg)]">{row.losses}L</span> · {row.gf}–{row.ga}
        </p>
      </div>
      <span className="text-sm font-bold tabular-nums team-text shrink-0">
        {row.winRate.toFixed(0)}%
      </span>
    </li>
  );
}

function MatchRow({
  match,
  onSelect,
}: {
  match: FullMatch;
  onSelect?: () => void;
  key?: React.Key;
}) {
  const result =
    match.goals_for > match.goals_against
      ? 'W'
      : match.goals_for === match.goals_against
        ? 'D'
        : 'L';
  const resultClass =
    result === 'W'
      ? 'bg-emerald-500/15 text-[color:var(--pos)] border-emerald-500/30'
      : result === 'D'
        ? 'bg-gray-500/10 text-[color:var(--ink-2)] border-gray-500/30'
        : 'bg-rose-500/15 text-[color:var(--neg)] border-rose-500/30';

  return (
    <li
      role={onSelect ? 'button' : undefined}
      tabIndex={onSelect ? 0 : undefined}
      onClick={onSelect}
      onKeyDown={
        onSelect ? (e) => (e.key === 'Enter' ? onSelect() : undefined) : undefined
      }
      className={
        'grid grid-cols-[32px_1fr_auto] gap-3 px-3 py-2.5 items-center hover:bg-white/[0.02] ' +
        (onSelect ? 'cursor-pointer touch-manipulation active:bg-white/[0.06] transition-colors' : '')
      }
    >
      <span
        className={`inline-flex items-center justify-center w-7 h-7 rounded-md border text-[10px] font-bold ${resultClass}`}
      >
        {result}
      </span>

      <div className="min-w-0">
        <p className="text-sm text-[color:var(--ink)] tabular-nums">
          {match.goals_for} – {match.goals_against}
          <span className="text-[color:var(--ink-3)] ml-2 text-[11px]">
            {match.venue === 'home' ? '· H' : '· A'}
          </span>
        </p>
        <p className="text-[10px] text-[color:var(--ink-3)] truncate">
          {match.match_date ? formatDate(match.match_date) : 'No date'}
          {match.competition ? ` · ${match.competition}` : ''}
        </p>
      </div>

      {onSelect && (
        <span className="text-[color:var(--ink-4)] text-sm shrink-0">›</span>
      )}
    </li>
  );
}

function SummaryTile({
  label,
  value,
  tone = 'default',
}: {
  label: string;
  value: React.ReactNode;
  tone?: 'default' | 'win' | 'draw' | 'loss';
}) {
  const valueClass =
    tone === 'win'
      ? 'text-[color:var(--pos)]'
      : tone === 'loss'
        ? 'text-[color:var(--neg)]'
        : tone === 'draw'
          ? 'text-gray-200'
          : 'text-[color:var(--ink)]';
  return (
    <KpiTile className="text-center !p-2">
      <p className="text-[9px] uppercase tracking-widest text-[color:var(--ink-3)]">{label}</p>
      <p className={`text-lg font-bold tabular-nums mt-0.5 ${valueClass}`}>{value}</p>
    </KpiTile>
  );
}

type H2HSummary = {
  wins: number;
  draws: number;
  losses: number;
  goals_for: number;
  goals_against: number;
};

function summarize(matches: FullMatch[]): H2HSummary {
  const s: H2HSummary = {
    wins: 0,
    draws: 0,
    losses: 0,
    goals_for: 0,
    goals_against: 0,
  };
  for (const m of matches) {
    s.goals_for += m.goals_for;
    s.goals_against += m.goals_against;
    if (m.goals_for > m.goals_against) s.wins++;
    else if (m.goals_for === m.goals_against) s.draws++;
    else s.losses++;
  }
  return s;
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}
