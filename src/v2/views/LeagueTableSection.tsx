import * as React from 'react';
import { KpiTile } from '@/src/components/ui/KpiTile';
import { LabelTiny } from '@/src/components/ui/LabelTiny';
import { LEAGUE_FORMATS, UEFA_LEAGUE_PHASE_MATCHES, isCupCompetition } from '@/src/leagues';
import { QUAL, qualKeyFromLabel, qualKeyFromMarker, type QualKey } from '@/src/leagueThemes';
import { ZoomIn, ZoomOut } from 'lucide-react';
import { ClubCrest } from '../components/ClubCrest';
import { BracketTree, type KnockoutBracket } from './KnockoutBracketSheet';

/* ──────────────────────────────────────────────────────────────────────────
   LeagueTableSection — the freshest league snapshot for the active season.

   Default view shows the top 6 plus the bottom 2 with a "· · ·" gap for
   skipped rows. A "Show all" / "Show less" toggle reveals or collapses the
   full table. Team names are buttons when the parent passes an
   onSelectTeam handler.

   When the active competition matches a known LEAGUE_FORMATS entry, each
   position gets a qualification colour (Champion, Champions League,
   Europa League, Conference League, Relegation, etc) drawn from the QUAL
   registry, with a compact legend underneath the table.

   The data already arrives via Dashboard's existing /league-tables fetch —
   this component is purely presentational.
   ────────────────────────────────────────────────────────────────────── */

export type LeagueEntry = {
  /** Present on entries that came from the server. Required for PUT/DELETE. */
  id?: number;
  position: number;
  team_name: string;
  matches_played: number;
  wins: number;
  draws: number;
  losses: number;
  goals_for: number;
  goals_against: number;
  goal_difference: number;
  points: number;
  info_marker?: string | null;
  points_deduction?: number | null;
  deduction_reason?: string | null;
  is_user_team?: number;
};

export type LeagueSnapshot = {
  id: number;
  matches_played_at_upload: number;
  uploaded_at: string;
  label?: string | null;
  entries: LeagueEntry[];
};

export type LeagueTableSectionProps = {
  snapshots: LeagueSnapshot[] | null;
  teamName: string | null;
  /** Active league name — used to look up per-position qualification rules. */
  leagueName?: string | null;
  /** Per-season overrides keyed by position. "None" means hide. */
  qualOverrides?: Record<number, string>;
  /** Recent W/D/L for the user's team, oldest → newest. Limited to ~5 here. */
  userForm?: Array<'W' | 'D' | 'L'>;
  /** Snapshots for OTHER competitions (CL / EL / ECL) in the same season,
   *  keyed by competition name. Drives the competition toggle at the top of
   *  the section — only shown when there's at least one competition with
   *  snapshots. Omit for the pre-toggle behaviour. */
  otherCompetitionSnapshots?: Record<string, LeagueSnapshot[]>;
  /** UEFA competitions the user is actively playing in this season — even
   *  without a snapshot. Powers the "chip appears the moment you upload a
   *  CL qualifier" discoverability: tapping it opens the empty state with
   *  an upload CTA so the user doesn't have to go hunting for the entry
   *  point. Chips driven by snapshots AND participation are merged. */
  participatingCompetitions?: string[];
  /** Domestic cup competitions the user has at least one match in this
   *  season — mapped straight into chips next to the league / UEFA chips.
   *  A cup chip's view is always a BracketTree (no standings). */
  participatingCups?: string[];
  /** Number of main-stage matches played per UEFA competition. The
   *  standings view flips to a BracketTree once this reaches the group
   *  stage length (CL/EL=8, ECL=6). */
  uefaMainStageMatchesPlayed?: Record<string, number>;
  /** Knockout bracket per competition (one bracket per competition per
   *  season). Rendered inline — the KnockoutBracketSheet now serves only
   *  for the UPLOAD flow. */
  bracketsByCompetition?: Record<string, KnockoutBracket>;
  /** Currently-shown competition. null = domestic (the default). */
  activeCompetition?: string | null;
  /** Fired when the user picks a chip in the toggle. The parent owns the
   *  state so Upload can flip it on save. */
  onSelectCompetition?: (competition: string | null) => void;
  onSelectTeam?: (team: string) => void;
  /** Render an "+ Upload" chip in the history picker that triggers this. */
  onUploadSnapshot?: () => void;
  /** Editing affordance on every row when wired. */
  onEditEntry?: (entry: LeagueEntry) => void;
  /** Per-snapshot delete affordance (small ✕ next to each history chip). */
  onDeleteSnapshot?: (snapshotId: number) => void;
  /** Open the knockout-bracket UPLOAD sheet. Used by the "Upload bracket"
   *  button when the inline view is a BracketTree. */
  onOpenKnockoutBracket?: () => void;
  /** Broadcast Home: the whole section as one card with a "League table"
   *  title and the competition chips in its header. */
  framed?: boolean;
};

export function LeagueTableSection({
  snapshots,
  teamName,
  leagueName,
  qualOverrides,
  userForm,
  otherCompetitionSnapshots,
  participatingCompetitions,
  participatingCups,
  uefaMainStageMatchesPlayed,
  bracketsByCompetition,
  activeCompetition = null,
  onSelectCompetition,
  onSelectTeam,
  onUploadSnapshot,
  onEditEntry,
  onDeleteSnapshot,
  onOpenKnockoutBracket,
  framed,
}: LeagueTableSectionProps) {
  const [showAll, setShowAll] = React.useState(false);
  // The snapshot the user has selected to view. null = follow the latest
  // automatically (so freshly uploaded snapshots show up without a click).
  const [selectedSnapshotId, setSelectedSnapshotId] = React.useState<number | null>(null);
  // When the user picks the "Bracket" chip in the matchday picker for a
  // UEFA competition, this flips to true and the standings grid is
  // replaced by a BracketTree. Cups are always in bracket view, no need
  // to track separately for them.
  const [uefaBracketSelected, setUefaBracketSelected] = React.useState(false);
  // Zoomed-out bracket: the whole tree fits the card's width.
  const [bracketFit, setBracketFit] = React.useState(false);

  // Build the toggle's chip list — domestic first, then any UEFA
  // competition the user is participating in OR has already uploaded a
  // snapshot for, then any domestic cup the user has played in. The
  // participation signal (a CL/EL/ECL match in the season) makes the
  // chip appear BEFORE the first table upload so the user has an entry
  // point to upload from. Preserve the registry order (CL → EL → ECL)
  // so chips render in the same sequence regardless of upload / match
  // order. Cups come at the end.
  const COMP_ORDER = ['Champions League', 'Europa League', 'Conference League'];
  const competitionChips = React.useMemo(() => {
    const chips: Array<{ key: string | null; label: string; isCup?: boolean }> = [
      { key: null, label: leagueName ?? 'League' },
    ];
    const participation = new Set(participatingCompetitions ?? []);
    for (const comp of COMP_ORDER) {
      const hasSnapshot = (otherCompetitionSnapshots?.[comp]?.length ?? 0) > 0;
      const isPlaying = participation.has(comp);
      if (hasSnapshot || isPlaying) {
        const shortLabel = comp === 'Champions League' ? 'CL' : comp === 'Europa League' ? 'EL' : 'ECL';
        chips.push({ key: comp, label: shortLabel });
      }
    }
    // Cups come after UEFA — the one the user plays in most often tends
    // to be the domestic league, with cups as supporting competitions.
    // A cup with in-game data (its group tables or its tree) shows too,
    // before our first match in it.
    const cups = new Set(participatingCups ?? []);
    for (const comp of [...Object.keys(otherCompetitionSnapshots ?? {}), ...Object.keys(bracketsByCompetition ?? {})]) {
      if (isCupCompetition(comp)) cups.add(comp);
    }
    for (const cup of cups) {
      chips.push({ key: cup, label: shortCupLabel(cup), isCup: true });
    }
    return chips;
  }, [leagueName, otherCompetitionSnapshots, participatingCompetitions, participatingCups, bracketsByCompetition]);

  // When the active chip is a cup, the only sensible view is the bracket.
  const inCupMode = activeCompetition != null && isCupCompetition(activeCompetition);

  // Pick which snapshot set drives the rest of the component. When the
  // active chip is a UEFA competition, swap in its snapshots and clear any
  // domestic-selected snapshot id (its id doesn't exist in the UEFA set).
  const activeSnapshots = React.useMemo(() => {
    if (activeCompetition) {
      return otherCompetitionSnapshots?.[activeCompetition] ?? [];
    }
    return snapshots ?? [];
  }, [activeCompetition, otherCompetitionSnapshots, snapshots]);

  // Reset the per-snapshot selection whenever the toggle flips — a user
  // viewing matchday-14 of the domestic league shouldn't carry that
  // selection over to a UEFA click where the id is foreign.
  React.useEffect(() => {
    setSelectedSnapshotId(null);
    setShowAll(false);
    setUefaBracketSelected(false);
  }, [activeCompetition]);

  // Chronologically sorted history — oldest → newest. Drives both the picker
  // and the trend calculation.
  const sortedSnapshots = React.useMemo(() => {
    return [...activeSnapshots].sort((a, b) => {
      if (a.matches_played_at_upload !== b.matches_played_at_upload) {
        return a.matches_played_at_upload - b.matches_played_at_upload;
      }
      return a.uploaded_at.localeCompare(b.uploaded_at);
    });
  }, [activeSnapshots]);

  const latest = sortedSnapshots.length > 0 ? sortedSnapshots[sortedSnapshots.length - 1] : null;
  const active =
    (selectedSnapshotId != null
      ? sortedSnapshots.find((s) => s.id === selectedSnapshotId)
      : null) ?? latest;

  // Snapshot just before the active one — used to compute the per-team trend
  // arrow next to the team name (up if they climbed, down if they slipped).
  const previousPositions = React.useMemo(
    () => buildPreviousPositions(sortedSnapshots, active),
    [sortedSnapshots, active],
  );

  // Position → qualification colour. Domestic view uses the league's
  // defaultRules; UEFA view substitutes the Swiss-model bands (1-8 →
  // Round of 16, 9-24 → Playoff, 25-36 → Out) so the domestic playoff
  // markers (CLQ / ELQ / COQ) don't bleed into a 36-team CL / EL / ECL
  // table where they make no sense. Empty map if the league isn't
  // recognised; rows just render unstyled.
  const qualByPosition = React.useMemo(() => {
    if (activeCompetition) {
      const out: Record<number, QualKey> = {};
      for (let p = 1; p <= 8; p++) out[p] = 'uefa_r16';
      for (let p = 9; p <= 24; p++) out[p] = 'uefa_playoff';
      for (let p = 25; p <= 36; p++) out[p] = 'uefa_out';
      return out;
    }
    return buildQualByPosition(leagueName ?? null, qualOverrides ?? null);
  }, [activeCompetition, leagueName, qualOverrides]);

  // Per-row override map — a team can have its own info_marker set via the
  // Edit row sheet (e.g. flagging a club as champion before the position-
  // default reflects it, or moving Europa qualification down to a club that
  // won the cup). Falls back to the position default when unset.
  const qualByEntryId = React.useMemo(() => {
    const out: Record<number, QualKey> = {};
    if (!active) return out;
    for (const e of active.entries) {
      const k = qualKeyFromMarker(e.info_marker);
      if (k && e.id != null) out[e.id] = k;
    }
    return out;
  }, [active]);

  // Qualifications actually in use among the league's rules (for the legend).
  // Must stay above the early return — React requires the same hook order on
  // every render, otherwise the component throws error #310 the first time
  // the snapshot arrives.
  const legendKeys = React.useMemo(
    () => Array.from(
      new Set<QualKey>([
        ...(Object.values(qualByPosition) as QualKey[]),
        ...(Object.values(qualByEntryId) as QualKey[]),
      ]),
    ),
    [qualByPosition, qualByEntryId],
  );

  // No standings uploaded yet → show an upload prompt instead of hiding the
  // Toggle chip strip — rendered above both the empty state and the full
  // table so the user can flip between domestic / CL / EL / ECL even when
  // the currently-selected competition hasn't got a snapshot yet.
  const toggleChips = competitionChips.length > 1 && onSelectCompetition ? (
    <div
      style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8, alignItems: 'center' }}
    >
      <div role="tablist" aria-label="Competition table" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {competitionChips.map((c) => {
          const selected = (activeCompetition ?? null) === c.key;
          return (
            <button
              key={c.label}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => onSelectCompetition(c.key)}
              style={{
                padding: '4px 10px',
                borderRadius: 999,
                fontSize: 10.5,
                fontWeight: 800,
                letterSpacing: '0.04em',
                textTransform: 'uppercase',
                cursor: 'pointer',
                border: selected
                  ? '1px solid var(--team, var(--accent, #2563eb))'
                  : '1px solid var(--line)',
                background: selected
                  ? 'color-mix(in srgb, var(--team, var(--accent, #2563eb)) 18%, var(--surface))'
                  : 'var(--surface-2)',
                color: selected ? 'var(--team, var(--accent, #2563eb))' : 'var(--ink-3)',
              }}
            >
              {c.label}
            </button>
          );
        })}
      </div>
    </div>
  ) : null;
  const head = framed ? (
    <div className="lt-head">
      <span className="lt-title">League table</span>
      {toggleChips}
    </div>
  ) : toggleChips;

  // Cup competitions: no standings exist, straight to the BracketTree.
  if (inCupMode) {
    const cupBracket = bracketsByCompetition?.[activeCompetition!] ?? null;
    return (
      <section className={framed ? 'lt-card' : 'mt-3 md:mt-4'}>
        {head}
        <CupGroupTables
          snapshots={otherCompetitionSnapshots?.[activeCompetition!] ?? []}
          teamName={teamName}
          onSelectTeam={onSelectTeam}
        />
        {(cupBracket?.ties.length ?? 0) > 0 && (
          <div className="flex items-center gap-1.5 mb-2">
            <WholeBracketChip on={bracketFit} onToggle={() => setBracketFit((v) => !v)} />
          </div>
        )}
        <CupOrUefaBracketView
          competition={activeCompetition!}
          bracket={cupBracket}
          userTeamName={teamName}
          onUpload={onOpenKnockoutBracket}
          fit={bracketFit}
          variant="cup"
        />
      </section>
    );
  }

  // UEFA competition where the user has reached (or passed) the group stage
  // length AND picked the "Bracket" chip in the matchday picker below.
  const uefaGroupStageLength = activeCompetition
    ? UEFA_LEAGUE_PHASE_MATCHES[activeCompetition]
    : undefined;
  const uefaMatchesPlayed = activeCompetition
    ? uefaMainStageMatchesPlayed?.[activeCompetition] ?? 0
    : 0;
  const uefaBracketUnlocked = uefaGroupStageLength != null && uefaMatchesPlayed >= uefaGroupStageLength;
  const showBracket = uefaBracketUnlocked && uefaBracketSelected;

  // whole section (otherwise there's no entry point to add the first table).
  if (!active || active.entries.length === 0) {
    if (!onUploadSnapshot) return null;
    const emptyTitle = activeCompetition
      ? `No ${activeCompetition} table yet`
      : 'No league table yet';
    return (
      <section className={framed ? 'lt-card' : 'mt-3 md:mt-4'}>
        {head}
        <LabelTiny>Standings</LabelTiny>
        <KpiTile className="mt-2 flex flex-col items-center text-center gap-2 py-6">
          <span className="text-2xl" aria-hidden="true">📊</span>
          <p className="text-sm font-semibold text-[color:var(--ink)]">{emptyTitle}</p>
          <p className="text-[11px] text-[color:var(--ink-3)] max-w-[260px]">
            Upload a screenshot of the standings and we’ll read the whole table automatically.
          </p>
          <button
            type="button"
            onClick={onUploadSnapshot}
            className="mt-1 px-3.5 py-2 rounded-md team-bg text-white text-sm font-semibold hover:opacity-90"
          >
            ⬆ Upload {activeCompetition ? `${activeCompetition} table` : 'league table'}
          </button>
        </KpiTile>
      </section>
    );
  }

  const isViewingLatest = latest != null && active.id === latest.id;

  const userIndex = active.entries.findIndex(
    (e) => e.is_user_team === 1 || (teamName && e.team_name === teamName),
  );

  // UEFA tables (CL / EL / ECL) show the top 10 only — the Swiss model's
  // bottom tail is 25-36 (eliminated) and the user cares about the
  // qualification race above the cut, not the departing clubs. The
  // domestic view keeps the top-6 + bottom-2 split so a relegation
  // battle stays visible.
  const defaultWindow = activeCompetition
    ? buildTopOnlyWindow(active.entries, 10)
    : buildTopBottomWindow(active.entries);
  const defaultRowCount = defaultWindow.filter((v) => v.kind === 'row').length;
  const canExpand = active.entries.length > defaultRowCount;
  const visible = showAll
    ? active.entries.map((entry, idx) => ({ kind: 'row' as const, entry, idx }))
    : defaultWindow;

  return (
    <section className={framed ? 'lt-card' : 'mt-3 md:mt-4'}>
      {head}
      <div className="flex items-baseline justify-between mb-2">
        <LabelTiny>
          {showBracket
            ? `${activeCompetition} · Bracket`
            : <>Standings · MD {active.matches_played_at_upload}
                {!isViewingLatest && <span className="text-[color:var(--ink-3)] normal-case"> · history</span>}
              </>}
        </LabelTiny>
        {!showBracket && canExpand && showAll && (
          // "Close all" lives where the old "Show all" used to sit —
          // the user asked for the opening handle to live INSIDE the
          // table (see the gap-row button below), and this to be the
          // one-tap way back to the compact view.
          <button
            type="button"
            onClick={() => setShowAll(false)}
            className="text-[10px] uppercase tracking-widest font-semibold text-[color:var(--ink-2)] hover:text-[color:var(--ink)]"
          >
            Close all
          </button>
        )}
      </div>

      {/* Snapshot history picker — chips for every uploaded standings, plus
          an "+ Upload" chip when a callback is wired. Latest snapshot is
          auto-highlighted; clicking another rewinds the table to that
          matchday. */}
      {(sortedSnapshots.length > 1 || onUploadSnapshot) && (
        <div className="flex items-center gap-1.5 overflow-x-auto -mx-3 px-3 md:mx-0 md:px-0 mb-2">
          {sortedSnapshots.length > 1 &&
            sortedSnapshots.map((s) => {
              const isActive = s.id === active.id;
              return (
                <div
                  key={s.id}
                  className={
                    'shrink-0 inline-flex items-stretch rounded-md text-[10px] font-semibold uppercase tracking-wider border ' +
                    (isActive
                      ? 'team-bg-soft team-text team-border'
                      : 'bg-[color:var(--surface-2)] text-[color:var(--ink-2)] border-[color:var(--line-soft)] hover:text-[color:var(--ink)] hover:border-[color:var(--line)]')
                  }
                  title={s.label ?? `Matchday ${s.matches_played_at_upload}`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedSnapshotId(s.id);
                      setUefaBracketSelected(false);
                    }}
                    className="px-2 py-1"
                  >
                    MD {s.matches_played_at_upload}
                  </button>
                  {onDeleteSnapshot && (
                    <button
                      type="button"
                      onClick={() => onDeleteSnapshot(s.id)}
                      aria-label={`Delete MD ${s.matches_played_at_upload} snapshot`}
                      className="px-1.5 border-l border-inherit text-[color:var(--ink-3)] hover:text-[color:var(--neg)]"
                    >
                      ✕
                    </button>
                  )}
                </div>
              );
            })}
          {/* Bracket chip appears after the group stage, in the same strip
              as the MD chips — the user picks it like the "next matchday"
              and the view below swaps from standings to the BracketTree. */}
          {uefaBracketUnlocked && (
            <button
              type="button"
              onClick={() => {
                setUefaBracketSelected(true);
                setSelectedSnapshotId(null);
              }}
              title="Knockout bracket"
              className={
                'shrink-0 px-2 py-1 rounded-md text-[10px] font-semibold uppercase tracking-wider border inline-flex items-center gap-1 ' +
                (showBracket
                  ? 'team-bg-soft team-text team-border'
                  : 'bg-[color:var(--surface-2)] text-[color:var(--ink-2)] border-[color:var(--line-soft)] hover:text-[color:var(--ink)] hover:border-[color:var(--line)]')
              }
            >
              <span aria-hidden>🏆</span>
              Bracket
            </button>
          )}
          {showBracket && (bracketsByCompetition?.[activeCompetition!]?.ties.length ?? 0) > 0 && (
            <WholeBracketChip on={bracketFit} onToggle={() => setBracketFit((v) => !v)} />
          )}
          {onUploadSnapshot && !showBracket && (
            <button
              type="button"
              onClick={onUploadSnapshot}
              className="shrink-0 px-2 py-1 rounded-md text-[10px] font-semibold uppercase tracking-wider border border-dashed border-[color:var(--line)] text-[color:var(--ink-2)] hover:text-[color:var(--ink)] hover:border-[color:var(--line)]"
              title="Upload a new league table screenshot"
            >
              + Upload
            </button>
          )}
          {showBracket && onOpenKnockoutBracket && (
            <button
              type="button"
              onClick={onOpenKnockoutBracket}
              className="shrink-0 px-2 py-1 rounded-md text-[10px] font-semibold uppercase tracking-wider border border-dashed border-[color:var(--line)] text-[color:var(--ink-2)] hover:text-[color:var(--ink)] hover:border-[color:var(--line)]"
              title="Upload a bracket screenshot"
            >
              + Upload bracket
            </button>
          )}
        </div>
      )}

      {/* When the user picked the Bracket chip, replace the standings
          table (and its history header) with the BracketTree. */}
      {showBracket && (
        <CupOrUefaBracketView
          competition={activeCompetition!}
          bracket={bracketsByCompetition?.[activeCompetition!] ?? null}
          userTeamName={teamName}
          onUpload={onOpenKnockoutBracket}
          hideUploadCta
          fit={bracketFit}
        />
      )}
      {showBracket && null}

      {!showBracket && (
      <KpiTile noPadding className="overflow-hidden">
        {/* Desktop header */}
        <div className="hidden md:grid grid-cols-[28px_1fr_36px_30px_30px_30px_44px_44px_42px_44px] gap-2 px-3 py-2 text-[10px] uppercase tracking-wider text-[color:var(--ink-3)] border-b border-[color:var(--line-soft)]">
          <span className="text-right">#</span>
          <span>Team</span>
          <span className="text-right">MP</span>
          <span className="text-right">W</span>
          <span className="text-right">D</span>
          <span className="text-right">L</span>
          <span className="text-right">GF</span>
          <span className="text-right">GA</span>
          <span className="text-right">GD</span>
          <span className="text-right">Pts</span>
        </div>

        <ul className="divide-y divide-[color:var(--line-soft)]">
          {visible.map((item, i) =>
            item.kind === 'gap' ? (
              // The old "· · ·" divider now doubles as the "Show all"
              // affordance — the user asked for the reveal button to
              // live between position 6 and the bottom entries so it
              // reads as an inline continuation of the table.
              <li
                key={`gap-${i}`}
                className="text-center py-1 select-none"
              >
                <button
                  type="button"
                  onClick={() => setShowAll(true)}
                  className="w-full py-1.5 text-[10px] uppercase tracking-widest font-semibold text-[color:var(--ink-3)] hover:text-[color:var(--ink)] hover:bg-[color:var(--surface-2)] transition-colors"
                >
                  Show all ({active.entries.length})
                </button>
              </li>
            ) : (
              <TableRow
                key={item.entry.position}
                entry={item.entry}
                isUser={item.idx === userIndex}
                qualKey={
                  (item.entry.id != null ? qualByEntryId[item.entry.id] : null)
                  ?? qualByPosition[item.entry.position]
                  ?? null
                }
                trend={trendFor(
                  previousPositions[item.entry.team_name],
                  item.entry.position,
                )}
                form={
                  item.idx === userIndex && isViewingLatest
                    ? userForm ?? null
                    : null
                }
                onSelect={onSelectTeam}
                onEdit={onEditEntry}
              />
            ),
          )}
        </ul>
      </KpiTile>
      )}

      {/* The bottom "Show less" control is retired — "Close all" lives in
          the header and thumb-reach after scrolling isn't a concern once
          the expanded table already ends with the user's row on-screen. */}

      {!showBracket && legendKeys.length > 0 && (
        <ul className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-2">
          {legendKeys.map((k) => (
            <li key={k} className="flex items-center gap-1.5 text-[10px] text-[color:var(--ink-2)]">
              <span
                aria-hidden="true"
                className="inline-block w-2 h-2 rounded-sm"
                style={{ backgroundColor: QUAL[k].color }}
              />
              {QUAL[k].label}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Short letter codes matching the "Inf" column FM prints next to each
 *  team — C for champion, P for promoted, R for relegated, plus a couple
 *  of two-letter codes when the qualification is finer-grained. */
const QUAL_LETTER: Record<QualKey, string> = {
  champion: 'C',
  promotion: 'P',
  promotion_playoff: 'PO',
  cl_group: 'CL',
  cl_qualifier: 'CLQ',
  el_group: 'EL',
  el_qualifier: 'ELQ',
  ecl_group: 'CO',
  ecl_qualifier: 'COQ',
  relegation_playoff: 'RO',
  relegation: 'R',
  uefa_r16: 'R16',
  uefa_playoff: 'PO',
  uefa_out: 'OUT',
};

function TableRow({
  entry,
  isUser,
  qualKey,
  trend,
  form,
  onSelect,
  onEdit,
}: {
  entry: LeagueEntry;
  isUser: boolean;
  qualKey: QualKey | null;
  trend: 'up' | 'down' | 'flat' | null;
  form: Array<'W' | 'D' | 'L'> | null;
  onSelect?: (team: string) => void;
  onEdit?: (entry: LeagueEntry) => void;
  key?: React.Key;
}) {
  const gd = entry.goal_difference;
  const gdClass =
    gd > 0 ? 'text-[color:var(--pos)]' : gd < 0 ? 'text-[color:var(--neg)]' : 'text-[color:var(--ink-3)]';
  const qualColor = qualKey ? QUAL[qualKey].color : null;
  const qualLabel = qualKey ? QUAL[qualKey].label : null;
  const qualLetter = qualKey ? QUAL_LETTER[qualKey] : null;

  return (
    <li
      title={qualLabel ?? undefined}
      style={
        qualColor
          ? { boxShadow: `inset 3px 0 0 0 ${qualColor}` }
          : undefined
      }
      className={
        'grid grid-cols-[28px_1fr_auto] md:grid-cols-[28px_1fr_36px_30px_30px_30px_44px_44px_42px_44px] gap-2 px-3 py-2 items-center ' +
        (isUser ? 'team-bg-soft' : '')
      }
    >
      <span
        className={
          'text-right text-xs tabular-nums ' +
          (isUser ? 'team-text font-bold' : 'text-[color:var(--ink-2)]')
        }
      >
        {entry.position}
      </span>

      <div className="min-w-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <TrendIcon trend={trend} />
          <ClubCrest name={entry.team_name} size={18} radius={4} fontSize={9} />
          {onSelect ? (
            <button
              type="button"
              onClick={() => onSelect(entry.team_name)}
              className={
                'text-sm truncate text-left hover:underline focus:outline-none focus-visible:underline min-w-0 ' +
                (isUser ? 'team-text font-bold' : 'text-[color:var(--ink)]')
              }
            >
              {entry.team_name}
            </button>
          ) : (
            <p
              className={
                'text-sm truncate ' + (isUser ? 'team-text font-bold' : 'text-[color:var(--ink)]')
              }
            >
              {entry.team_name}
            </p>
          )}
          {qualLetter && qualColor && (
            <span
              title={qualLabel ?? undefined}
              aria-label={qualLabel ?? undefined}
              className="fmx-num shrink-0 inline-flex items-center justify-center text-[9.5px] font-extrabold leading-none"
              style={{
                color: qualColor,
                background: `color-mix(in srgb, ${qualColor} 18%, transparent)`,
                border: `1px solid color-mix(in srgb, ${qualColor} 45%, transparent)`,
                padding: '2px 5px',
                borderRadius: 4,
                letterSpacing: '0.04em',
              }}
            >
              {qualLetter}
            </span>
          )}
          {form && form.length > 0 && <FormPips form={form} />}
          {onEdit && entry.id != null && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onEdit(entry);
              }}
              aria-label={`Edit ${entry.team_name}`}
              title="Edit row"
              className="ml-auto md:ml-1 text-[color:var(--ink-3)] hover:text-[color:var(--ink)] text-xs shrink-0"
            >
              ✎
            </button>
          )}
        </div>
        <p className="text-[10px] text-[color:var(--ink-3)] md:hidden truncate">
          {entry.matches_played} MP · {entry.wins}W {entry.draws}D {entry.losses}L · GD{' '}
          <span className={gdClass}>
            {gd > 0 ? '+' : ''}
            {gd}
          </span>
        </p>
      </div>

      {/* Mobile points pill */}
      <span
        className={
          'md:hidden text-sm font-bold tabular-nums ' +
          (isUser ? 'team-text' : 'text-[color:var(--ink)]')
        }
      >
        {entry.points}
      </span>

      {/* Desktop columns */}
      <span className="hidden md:block text-right text-xs tabular-nums text-[color:var(--ink-2)]">
        {entry.matches_played}
      </span>
      <span className="hidden md:block text-right text-xs tabular-nums text-[color:var(--ink-2)]">
        {entry.wins}
      </span>
      <span className="hidden md:block text-right text-xs tabular-nums text-[color:var(--ink-2)]">
        {entry.draws}
      </span>
      <span className="hidden md:block text-right text-xs tabular-nums text-[color:var(--ink-2)]">
        {entry.losses}
      </span>
      <span className="hidden md:block text-right text-xs tabular-nums text-[color:var(--ink-2)]">
        {entry.goals_for}
      </span>
      <span className="hidden md:block text-right text-xs tabular-nums text-[color:var(--ink-2)]">
        {entry.goals_against}
      </span>
      <span
        className={
          'hidden md:block text-right text-xs tabular-nums font-semibold ' + gdClass
        }
      >
        {gd > 0 ? '+' : ''}
        {gd}
      </span>
      <span
        className={
          'hidden md:block text-right text-sm font-bold tabular-nums ' +
          (isUser ? 'team-text' : 'text-[color:var(--ink)]')
        }
      >
        {entry.points}
      </span>
    </li>
  );
}

/* ─── Selection helpers ───────────────────────────────────────────────── */


type WindowItem =
  | { kind: 'row'; entry: LeagueEntry; idx: number }
  | { kind: 'gap' };

function TrendIcon({ trend }: { trend: 'up' | 'down' | 'flat' | null }) {
  if (trend === null) return null;
  if (trend === 'up') {
    return (
      <span
        aria-label="Position improved"
        className="shrink-0 text-[color:var(--pos)] text-[10px] leading-none"
      >
        ▲
      </span>
    );
  }
  if (trend === 'down') {
    return (
      <span
        aria-label="Position dropped"
        className="shrink-0 text-[color:var(--neg)] text-[10px] leading-none"
      >
        ▼
      </span>
    );
  }
  return (
    <span
      aria-label="Position unchanged"
      className="shrink-0 text-[color:var(--ink-4)] text-[10px] leading-none"
    >
      −
    </span>
  );
}

function FormPips({ form }: { form: Array<'W' | 'D' | 'L'> }) {
  const last5 = form.slice(-5);
  return (
    <span className="hidden md:flex items-center gap-0.5 ml-auto shrink-0">
      {last5.map((r, i) => (
        <span
          key={i}
          aria-label={r === 'W' ? 'Win' : r === 'D' ? 'Draw' : 'Loss'}
          className={
            'inline-flex items-center justify-center w-3.5 h-3.5 rounded-sm text-[8px] font-bold ' +
            (r === 'W'
              ? 'bg-emerald-500/30 text-emerald-300'
              : r === 'D'
                ? 'bg-gray-500/30 text-[color:var(--ink-2)]'
                : 'bg-rose-500/30 text-rose-300')
          }
        >
          {r}
        </span>
      ))}
    </span>
  );
}

/**
 * Compare a team's previous position to its current position. up if they
 * climbed (lower number now), down if they slipped, flat if equal, null if
 * we don't have a previous snapshot for them.
 */
function trendFor(
  prevPosition: number | undefined,
  currentPosition: number,
): 'up' | 'down' | 'flat' | null {
  if (prevPosition == null) return null;
  if (prevPosition > currentPosition) return 'up';
  if (prevPosition < currentPosition) return 'down';
  return 'flat';
}

/**
 * Find the snapshot just before the latest one (chronological order), and
 * return a team_name → position lookup. Empty when there's no prior snapshot.
 */
function buildPreviousPositions(
  snapshots: LeagueSnapshot[],
  latest: LeagueSnapshot | null,
): Record<string, number> {
  if (!latest || snapshots.length < 2) return {};
  const sorted = [...snapshots].sort((a, b) => {
    if (a.matches_played_at_upload !== b.matches_played_at_upload) {
      return a.matches_played_at_upload - b.matches_played_at_upload;
    }
    return a.uploaded_at.localeCompare(b.uploaded_at);
  });
  const idx = sorted.findIndex((s) => s.id === latest.id);
  const prev = idx > 0 ? sorted[idx - 1] : null;
  if (!prev) return {};
  const map: Record<string, number> = {};
  for (const e of prev.entries) {
    if (e.team_name) map[e.team_name] = e.position;
  }
  return map;
}

/** Short label for a cup chip (3-5 chars) so they fit in the strip
 *  next to the single-letter league / 2-letter UEFA chips. */
function shortCupLabel(cup: string): string {
  // Hebrew cups the app ships with — keep the key word.
  if (/גביע המדינה/.test(cup)) return 'State';
  if (/גביע הטוטו/.test(cup)) return 'Toto';
  if (/גביע הליגה/.test(cup)) return 'League Cup';
  // Common English ones.
  if (/FA Cup/i.test(cup)) return 'FA';
  if (/EFL|League Cup|Carabao/i.test(cup)) return 'EFL';
  if (/DFB-Pokal/i.test(cup)) return 'DFB';
  if (/Copa del Rey/i.test(cup)) return 'Copa';
  if (/Coppa Italia/i.test(cup)) return 'Coppa';
  if (/Coupe de France/i.test(cup)) return 'Coupe';
  // Fallback: first word, uppercased, max 6 chars.
  return cup.split(/\s+/)[0].slice(0, 6);
}

/**
 * A cup's group stage (the Toto Cup), read in-game: the latest table of
 * each group — snapshots labelled "Group A", "Group B" … — in the league
 * table's rows, above the knockout tree. Nothing when the cup has none.
 */
function CupGroupTables({
  snapshots,
  teamName,
  onSelectTeam,
}: {
  snapshots: LeagueSnapshot[];
  teamName: string | null;
  onSelectTeam?: (team: string) => void;
}) {
  const groups = React.useMemo(() => {
    const latest = new Map<string, LeagueSnapshot>();
    for (const s of snapshots) {
      const label = s.label?.trim();
      if (!label || !/^group\b/i.test(label)) continue;
      const cur = latest.get(label);
      if (!cur || s.matches_played_at_upload > cur.matches_played_at_upload || (s.matches_played_at_upload === cur.matches_played_at_upload && s.id > cur.id)) latest.set(label, s);
    }
    return [...latest.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [snapshots]);
  if (groups.length === 0) return null;
  return (
    <div className="space-y-3 mb-3">
      {groups.map(([label, snap]) => (
        <div key={label}>
          <LabelTiny className="mb-1.5 block">{label}</LabelTiny>
          <KpiTile noPadding className="overflow-hidden">
            <div className="hidden md:grid grid-cols-[28px_1fr_36px_30px_30px_30px_44px_44px_42px_44px] gap-2 px-3 py-2 text-[10px] uppercase tracking-wider text-[color:var(--ink-3)] border-b border-[color:var(--line-soft)]">
              <span className="text-right">#</span>
              <span>Team</span>
              <span className="text-right">MP</span>
              <span className="text-right">W</span>
              <span className="text-right">D</span>
              <span className="text-right">L</span>
              <span className="text-right">GF</span>
              <span className="text-right">GA</span>
              <span className="text-right">GD</span>
              <span className="text-right">Pts</span>
            </div>
            <ul className="divide-y divide-[color:var(--line-soft)]">
              {snap.entries.map((e) => (
                <TableRow
                  key={e.position}
                  entry={e}
                  isUser={e.is_user_team === 1 || (!!teamName && e.team_name === teamName)}
                  qualKey={null}
                  trend={null}
                  form={null}
                  onSelect={onSelectTeam}
                />
              ))}
            </ul>
          </KpiTile>
        </div>
      ))}
    </div>
  );
}

/** Zooms a bracket out to the card's width and back (BracketTree `fit`). */
function WholeBracketChip({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={on}
      title={on ? 'Back to full size' : 'Zoom out to see the whole bracket'}
      className={
        'shrink-0 px-2 py-1 rounded-md text-[10px] font-semibold uppercase tracking-wider border inline-flex items-center gap-1 ' +
        (on
          ? 'team-bg-soft team-text team-border'
          : 'bg-[color:var(--surface-2)] text-[color:var(--ink-2)] border-[color:var(--line-soft)] hover:text-[color:var(--ink)] hover:border-[color:var(--line)]')
      }
    >
      {on ? <ZoomIn size={11} aria-hidden /> : <ZoomOut size={11} aria-hidden />}
      {on ? 'Full size' : 'Whole bracket'}
    </button>
  );
}

/** Shared bracket pane used both for cup chips (always) and for the UEFA
 *  "Bracket" chip post group stage. Either shows the BracketTree if the
 *  user has uploaded one, or an empty state with an upload CTA. */
function CupOrUefaBracketView({
  competition,
  bracket,
  userTeamName,
  onUpload,
  hideUploadCta = false,
  fit = false,
  variant = 'uefa',
}: {
  competition: string;
  bracket: KnockoutBracket | null;
  userTeamName: string | null;
  onUpload: (() => void) | undefined;
  hideUploadCta?: boolean;
  fit?: boolean;
  variant?: 'uefa' | 'cup';
}) {
  if (bracket && bracket.ties.length > 0) {
    return (
      <KpiTile noPadding className="overflow-hidden">
        <div className="p-2">
          <BracketTree ties={bracket.ties} userTeamName={userTeamName} fit={fit} variant={variant} />
        </div>
      </KpiTile>
    );
  }
  if (hideUploadCta || !onUpload) {
    return (
      <KpiTile className="flex items-center justify-center py-6 text-[11px] text-[color:var(--ink-3)]">
        No {competition} bracket uploaded yet.
      </KpiTile>
    );
  }
  return (
    <KpiTile className="mt-2 flex flex-col items-center text-center gap-2 py-6">
      <span className="text-2xl" aria-hidden>🏆</span>
      <p className="text-sm font-semibold text-[color:var(--ink)]">No {competition} bracket yet</p>
      <p className="text-[11px] text-[color:var(--ink-3)] max-w-[260px]">
        Upload a screenshot of the knockout tree and we'll read it automatically.
      </p>
      <button
        type="button"
        onClick={onUpload}
        className="mt-1 px-3.5 py-2 rounded-md team-bg text-white text-sm font-semibold hover:opacity-90"
      >
        ⬆ Upload bracket
      </button>
    </KpiTile>
  );
}

/**
 * Map position → qualification key for the active league, using the
 * defaultRules from LEAGUE_FORMATS. Returns an empty object when the league
 * isn't recognised (heuristic detection from competition strings).
 */
function buildQualByPosition(
  leagueName: string | null,
  overrides: Record<number, string> | null,
): Record<number, QualKey> {
  const out: Record<number, QualKey> = {};
  if (leagueName) {
    const fmt = LEAGUE_FORMATS[leagueName];
    if (fmt) {
      for (const [posStr, label] of Object.entries(fmt.defaultRules)) {
        const key = qualKeyFromLabel(label);
        if (key) out[Number(posStr)] = key;
      }
    }
  }
  if (overrides) {
    for (const [posStr, label] of Object.entries(overrides)) {
      const pos = Number(posStr);
      if (!label || label === 'None') {
        delete out[pos];
        continue;
      }
      const key = qualKeyFromLabel(label);
      if (key) out[pos] = key;
      else delete out[pos];
    }
  }
  return out;
}

/**
 * Top N only — used for UEFA tables where the Swiss model's bottom tail
 * is just eliminated clubs the user doesn't care about. A trailing `gap`
 * item renders as the "Show all (N)" button so the user can still reveal
 * the full table on demand (positions 11-36). The gap is omitted when
 * the table has no more rows below (<= n entries).
 */
function buildTopOnlyWindow(entries: LeagueEntry[], n: number): WindowItem[] {
  const take = Math.min(n, entries.length);
  const items: WindowItem[] = [];
  for (let i = 0; i < take; i++) {
    items.push({ kind: 'row', entry: entries[i], idx: i });
  }
  if (take < entries.length) items.push({ kind: 'gap' });
  return items;
}

/**
 * Top 6 + bottom 2 with a "· · ·" gap between, collapsing into a single
 * contiguous list when the table is small enough that the two windows
 * would otherwise overlap.
 */
function buildTopBottomWindow(entries: LeagueEntry[]): WindowItem[] {
  const N = entries.length;
  const indices = new Set<number>();
  for (let i = 0; i < Math.min(6, N); i++) indices.add(i);
  for (let i = Math.max(0, N - 2); i < N; i++) indices.add(i);

  const sorted = [...indices].sort((a, b) => a - b);
  const items: WindowItem[] = [];
  let prev = -1;
  for (const idx of sorted) {
    if (prev >= 0 && idx > prev + 1) items.push({ kind: 'gap' });
    items.push({ kind: 'row', entry: entries[idx], idx });
    prev = idx;
  }
  return items;
}
