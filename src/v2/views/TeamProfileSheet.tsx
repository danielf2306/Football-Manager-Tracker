import * as React from 'react';
import {
  Sheet,
  SheetTitle,
  SheetDescription,
  SheetCloseButton,
} from '@/src/components/ui/Sheet';
import { KpiTile } from '@/src/components/ui/KpiTile';
import { LabelTiny } from '@/src/components/ui/LabelTiny';
import type { FullMatch } from './MatchDetailSheet';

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
  onSelectMatch,
}: {
  teamName: string;
  matches: FullMatch[];
  isSelf: boolean;
  onSelectMatch?: (matchId: number) => void;
}) {
  const summary = React.useMemo(() => summarize(matches), [matches]);

  if (matches.length === 0) {
    return (
      <div className="p-4">
        <KpiTile>
          <p className="text-xs text-gray-500 text-center py-3">
            {isSelf
              ? 'No matches against yourself — pick another club from the table.'
              : `No matches against ${teamName} in this season yet.`}
          </p>
        </KpiTile>
      </div>
    );
  }

  return (
    <div className="p-4 space-y-4">
      {/* H2H summary */}
      <section>
        <LabelTiny className="mb-2">Head-to-head</LabelTiny>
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

      {/* Match list */}
      <section>
        <LabelTiny className="mb-2">Matches</LabelTiny>
        <KpiTile noPadding className="overflow-hidden">
          <ul className="divide-y divide-[#1f2030]">
            {[...matches]
              .sort((a, b) => {
                const ad = a.match_date ?? '';
                const bd = b.match_date ?? '';
                if (ad === bd) return b.id - a.id;
                return bd.localeCompare(ad);
              })
              .map((m) => (
                <MatchRow
                  key={m.id}
                  match={m}
                  onSelect={onSelectMatch ? () => onSelectMatch(m.id) : undefined}
                />
              ))}
          </ul>
        </KpiTile>
      </section>
    </div>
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
      ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
      : result === 'D'
        ? 'bg-gray-500/10 text-gray-300 border-gray-500/30'
        : 'bg-rose-500/15 text-rose-400 border-rose-500/30';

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
        <p className="text-sm text-white tabular-nums">
          {match.goals_for} – {match.goals_against}
          <span className="text-gray-500 ml-2 text-[11px]">
            {match.venue === 'home' ? '· H' : '· A'}
          </span>
        </p>
        <p className="text-[10px] text-gray-500 truncate">
          {match.match_date ? formatDate(match.match_date) : 'No date'}
          {match.competition ? ` · ${match.competition}` : ''}
        </p>
      </div>

      {onSelect && (
        <span className="text-gray-600 text-sm shrink-0">›</span>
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
      ? 'text-emerald-400'
      : tone === 'loss'
        ? 'text-rose-400'
        : tone === 'draw'
          ? 'text-gray-200'
          : 'text-white';
  return (
    <KpiTile className="text-center !p-2">
      <p className="text-[9px] uppercase tracking-widest text-gray-500">{label}</p>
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
