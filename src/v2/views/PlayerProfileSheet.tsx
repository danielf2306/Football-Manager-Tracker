import * as React from 'react';
import {
  Sheet,
  SheetTitle,
  SheetDescription,
  SheetCloseButton,
} from '@/src/components/ui/Sheet';
import { KpiTile } from '@/src/components/ui/KpiTile';
import { LabelTiny } from '@/src/components/ui/LabelTiny';
import { ShirtNumber } from '@/src/components/ui/ShirtNumber';
import { useFetch } from '../hooks/useFetch';
import { CountUp, ratingColor } from '../components/motion';
import { EditPlayerSheet, type EditablePlayer } from './EditPlayerSheet';

/* ──────────────────────────────────────────────────────────────────────────
   PlayerProfileSheet — career profile for one player across every season
   of the active save. Sources from /api/players/:name/seasons, plus the
   season-stats payload we already cached so the squad context (position,
   recent rating) renders instantly.
   ────────────────────────────────────────────────────────────────────── */

type SeasonRow = {
  season_id: number;
  season_name: string;
  matches: number;
  goals: number;
  assists: number;
  avg_rating: number | null;
  yellow_cards: number;
  red_cards: number;
};

type MatchRef = {
  date: string | null;
  opponent: string;
  competition: string;
  venue: string;
  score: string;
  ageYears: number | null;
};
type Milestone = {
  type: 'goals' | 'assists' | 'apps';
  value: number;
  label: string;
  date: string | null;
  opponent: string;
};
type Transfer = { season: string | null; type: string; club: string | null; fee: string | null };
type Partner = { name: string; count: number };

type PlayerSeasonsResponse = {
  playerName: string;
  playerId: number;
  position: string | null;
  secondary_positions: string | null;
  retired: number;
  is_youth?: number;
  is_legend?: number;
  legend_entry_id?: number | null;
  team_name?: string | null;
  birth_date: string | null;
  shirt_number: number | null;
  debut?: MatchRef | null;
  lastMatch?: MatchRef | null;
  milestones?: Milestone[];
  transfers?: Transfer[];
  realWorld?: { goals: number; assists: number; apps: number };
  clutch?: { lateGoals: number; penalties: number; goalsInWins: number };
  partnerships?: { assistedBy: Partner[]; scoredFor: Partner[] };
  seasons: SeasonRow[];
};

export type PlayerSummary = {
  name: string;
  position: string | null;
  shirtNumber?: number;
  /** Per-season totals from the currently active season — used as fallback. */
  fallback?: {
    matches_played: number;
    goals: number;
    assists: number;
    avg_rating: number | null;
  };
};

export type PlayerProfileSheetProps = {
  player: PlayerSummary | null;
  /** Active save — required so we only show this save's seasons. */
  saveId: number;
  /** Active season — passed through to the Edit sheet for the
   *  Reset-this-season action. */
  activeSeasonId?: number | null;
  activeSeasonName?: string | null;
  onClose: () => void;
  /** Fires when the user renames / merges / retires / resets via the
   *  Edit sheet. The parent should refetch stats + close any downstream
   *  sheets if the player was merged. */
  onPlayerUpdated?: () => void;
};

export function PlayerProfileSheet({
  player,
  saveId,
  activeSeasonId = null,
  activeSeasonName = null,
  onClose,
  onPlayerUpdated,
}: PlayerProfileSheetProps) {
  const open = player !== null;
  const url = player
    ? `/api/players/${encodeURIComponent(player.name)}/seasons?saveId=${saveId}`
    : null;
  const { data, loading, refetch } = useFetch<PlayerSeasonsResponse>(url);
  const [editOpen, setEditOpen] = React.useState(false);
  const [legendBusy, setLegendBusy] = React.useState(false);

  // Mark / unmark this player as a club legend — a hall_of_fame 'legend'
  // entry on the save's team. Mirrors V9's "Mark as Legend" toggle.
  const toggleLegend = async () => {
    if (!data || !data.team_name || legendBusy) return;
    setLegendBusy(true);
    try {
      if (data.is_legend && data.legend_entry_id != null) {
        await fetch(`/api/hall-of-fame/${data.legend_entry_id}`, { method: 'DELETE' });
      } else {
        await fetch(`/api/hall-of-fame/${encodeURIComponent(data.team_name)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            category: 'legend',
            playerName: data.playerName,
            value: 'Club Legend',
            numericValue: 0,
            detail: null,
            shirtNumber: data.shirt_number ?? null,
            isFromFm: false,
          }),
        });
      }
      await refetch();
      onPlayerUpdated?.();
    } finally {
      setLegendBusy(false);
    }
  };

  // Build the EditablePlayer payload from the fetch — falls back to null
  // until we know the player id, position, etc.
  const editable: EditablePlayer | null =
    data && player
      ? {
          id: data.playerId,
          name: data.playerName,
          position: data.position,
          secondary_positions: data.secondary_positions,
          retired: data.retired,
          is_youth: data.is_youth ?? 0,
          birth_date: data.birth_date,
          shirt_number: data.shirt_number,
          realWorld: data.realWorld ?? { goals: 0, assists: 0, apps: 0 },
          is_legend: data.is_legend ?? 0,
          legend_entry_id: data.legend_entry_id ?? null,
        }
      : null;

  return (
    <>
      <Sheet
        open={open}
        onClose={onClose}
        desktopWidth={480}
        ariaLabel="Player profile"
        header={
          player && (
            <>
              <div className="flex items-center gap-3 min-w-0">
                {(() => {
                  // Career-Summary search hands us name-only stubs; the
                  // fetched data.* has the canonical position + shirt
                  // number once /api/players/:name/seasons returns. Prefer
                  // the prop when it carries the value so the header
                  // doesn't flicker, but fall through to the fetched copy
                  // so "Position unknown" never appears for a player who
                  // actually has one on file.
                  const resolvedShirt =
                    player.shirtNumber ??
                    (data?.shirt_number != null ? data.shirt_number : undefined);
                  const resolvedPosition = player.position ?? data?.position ?? null;
                  return (
                    <>
                      {resolvedShirt != null ? (
                        <ShirtNumber number={resolvedShirt} size="md" tone="team" />
                      ) : (
                        <span className="shrink-0 w-[26px] h-[26px] rounded-md bg-[#1f2030] text-[10px] text-[color:var(--ink-2)] font-bold flex items-center justify-center">
                          {resolvedPosition ?? '–'}
                        </span>
                      )}
                      <div className="min-w-0">
                        <SheetTitle>{player.name}</SheetTitle>
                        <SheetDescription>
                          {resolvedPosition ?? 'Position unknown'}
                        </SheetDescription>
                      </div>
                    </>
                  );
                })()}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {data?.team_name && (
                  <button
                    type="button"
                    onClick={toggleLegend}
                    disabled={legendBusy}
                    className={
                      'text-[11px] uppercase tracking-widest font-semibold px-2 py-1 rounded-md border disabled:opacity-50 ' +
                      (data.is_legend
                        ? 'team-text team-border team-bg-soft'
                        : 'text-[color:var(--ink-2)] hover:text-[color:var(--ink)] border-[#1f2030] hover:border-[#2a2a3a]')
                    }
                    aria-label={data.is_legend ? 'Unmark club legend' : 'Mark as club legend'}
                    title={data.is_legend ? 'Marked as club legend — tap to remove' : 'Mark as club legend'}
                  >
                    {data.is_legend ? '⭐ Legend' : '☆ Legend'}
                  </button>
                )}
                {editable && (
                  <button
                    type="button"
                    onClick={() => setEditOpen(true)}
                    className="text-[11px] uppercase tracking-widest font-semibold text-[color:var(--ink-2)] hover:text-[color:var(--ink)] px-2 py-1 rounded-md border border-[#1f2030] hover:border-[#2a2a3a]"
                    aria-label="Edit player"
                  >
                    Edit
                  </button>
                )}
                <SheetCloseButton>✕</SheetCloseButton>
              </div>
            </>
          )
        }
      >
        {player && (
          <Body
            player={player}
            data={data}
            seasons={data?.seasons ?? null}
            retired={data?.retired === 1}
            loading={loading && !data}
          />
        )}
      </Sheet>

      <EditPlayerSheet
        open={editOpen && editable !== null}
        player={editable}
        saveId={saveId}
        teamName={data?.team_name ?? null}
        activeSeasonId={activeSeasonId}
        activeSeasonName={activeSeasonName}
        onClose={() => setEditOpen(false)}
        onUpdated={(result) => {
          refetch();
          onPlayerUpdated?.();
          // If the player merged, the underlying row in the parent's stats
          // list disappears — close the profile sheet so it doesn't sit on
          // a stale name.
          if (result.merged) onClose();
        }}
      />
    </>
  );
}

function Body({
  player,
  data,
  seasons,
  retired,
  loading,
}: {
  player: PlayerSummary;
  data: PlayerSeasonsResponse | null;
  seasons: SeasonRow[] | null;
  retired: boolean;
  loading: boolean;
}) {
  // Career totals — derived from per-season rows. Falls back to the
  // active-season figures while the fetch is in flight so the panel
  // never reads as empty.
  const totals = React.useMemo(() => {
    if (seasons && seasons.length > 0) {
      let m = 0;
      let g = 0;
      let a = 0;
      let r = 0;
      let rN = 0;
      let yc = 0;
      let rc = 0;
      for (const s of seasons) {
        m += s.matches;
        g += s.goals;
        a += s.assists;
        if (s.avg_rating != null && s.matches > 0) {
          r += s.avg_rating * s.matches;
          rN += s.matches;
        }
        yc += s.yellow_cards;
        rc += s.red_cards;
      }
      return {
        matches: m,
        goals: g,
        assists: a,
        avg_rating: rN > 0 ? r / rN : null,
        yellow_cards: yc,
        red_cards: rc,
        seasons: seasons.length,
      };
    }
    if (player.fallback) {
      return {
        matches: player.fallback.matches_played,
        goals: player.fallback.goals,
        assists: player.fallback.assists,
        avg_rating: player.fallback.avg_rating,
        yellow_cards: 0,
        red_cards: 0,
        seasons: 1,
      };
    }
    return null;
  }, [seasons, player.fallback]);

  const bestSeason = React.useMemo(() => {
    if (!seasons || seasons.length === 0) return null;
    return [...seasons].sort(
      (a, b) => b.goals + b.assists - (a.goals + a.assists)
    )[0];
  }, [seasons]);

  return (
    <div className="p-4 space-y-4">
      {/* Meta chips — youth, secondary positions, age, real-world totals */}
      {(() => {
        const secondaries = (data?.secondary_positions || '')
          .split(',')
          .map((x) => x.trim())
          .filter(Boolean);
        const rw = data?.realWorld;
        const hasRw = rw && (rw.goals > 0 || rw.assists > 0 || rw.apps > 0);
        const age = data?.lastMatch?.ageYears ?? null;
        if (!retired && !data?.is_youth && !data?.is_legend && secondaries.length === 0 && !hasRw && age == null)
          return null;
        return (
          <div className="flex flex-wrap gap-1.5">
            {data?.is_legend ? (
              <Chip className="bg-amber-500/10 border-amber-500/40 text-amber-300">⭐ Club legend</Chip>
            ) : null}
            {retired && (
              <Chip className="bg-amber-500/10 border-amber-500/30 text-amber-300">⏹ Retired</Chip>
            )}
            {data?.is_youth ? (
              <Chip className="bg-sky-500/10 border-sky-500/30 text-sky-300">Youth product</Chip>
            ) : null}
            {secondaries.map((sp) => (
              <React.Fragment key={sp}>
                <Chip className="bg-[#12121c] border-[#1f2030] text-[color:var(--ink-2)]">{sp}</Chip>
              </React.Fragment>
            ))}
            {age != null && (
              <Chip className="bg-[#12121c] border-[#1f2030] text-[color:var(--ink-2)]">Age {age}</Chip>
            )}
            {hasRw && (
              <Chip className="bg-emerald-500/10 border-emerald-500/30 text-emerald-300">
                ★ RW {rw!.goals}G {rw!.assists}A {rw!.apps} Apps
              </Chip>
            )}
          </div>
        );
      })()}

      {/* Real-world record — the central manually-added totals. Shown for
          legends / manual entries who may have no tracked-save seasons. */}
      {(() => {
        const rw = data?.realWorld;
        if (!rw || (rw.goals === 0 && rw.assists === 0 && rw.apps === 0)) return null;
        return (
          <section>
            <LabelTiny className="mb-2">Real-world record</LabelTiny>
            <div className="grid grid-cols-3 gap-2">
              <CareerTile label="Goals" value={rw.goals} tone="team" />
              <CareerTile label="Assists" value={rw.assists} tone="team" />
              <CareerTile label="Apps" value={rw.apps} />
            </div>
            <p className="text-[10px] text-[color:var(--ink-3)] mt-2">
              Manually-added totals. FM stats from tracked saves are added on top.
            </p>
          </section>
        );
      })()}

      {/* Career hero strip */}
      {totals && (
        <section>
          <LabelTiny className="mb-2">
            Career · {totals.seasons} {totals.seasons === 1 ? 'season' : 'seasons'}
          </LabelTiny>
          <div className="grid grid-cols-4 gap-2">
            <CareerTile label="Apps" value={totals.matches} />
            <CareerTile label="Goals" value={totals.goals} tone="team" />
            <CareerTile label="Assists" value={totals.assists} tone="team" />
            <CareerTile
              label="Avg rating"
              value={totals.avg_rating != null ? totals.avg_rating.toFixed(2) : '–'}
              valueColor={ratingColor(totals.avg_rating)}
            />
          </div>
          {(totals.yellow_cards > 0 || totals.red_cards > 0) && (
            <p className="text-[10px] text-[color:var(--ink-3)] mt-2">
              Discipline:
              {totals.yellow_cards > 0 && (
                <span className="text-[color:var(--gold)] ml-1">
                  {totals.yellow_cards}🟨
                </span>
              )}
              {totals.red_cards > 0 && (
                <span className="text-[color:var(--neg)] ml-1">{totals.red_cards}🟥</span>
              )}
            </p>
          )}
        </section>
      )}

      {/* Best season callout */}
      {bestSeason && (bestSeason.goals + bestSeason.assists > 0) && (
        <section>
          <LabelTiny className="mb-2">Best season</LabelTiny>
          <KpiTile className="team-bg-soft team-border">
            <div className="flex items-center justify-between">
              <div className="min-w-0">
                <p className="text-sm font-bold text-[color:var(--ink)] truncate">
                  {bestSeason.season_name}
                </p>
                <p className="text-[10px] text-[color:var(--ink-2)] mt-0.5">
                  {bestSeason.matches} apps
                  {bestSeason.avg_rating != null &&
                    ` · ${bestSeason.avg_rating.toFixed(2)} avg`}
                </p>
              </div>
              <p className="text-base font-bold team-text tabular-nums shrink-0 ml-3">
                {bestSeason.goals}G {bestSeason.assists}A
              </p>
            </div>
          </KpiTile>
        </section>
      )}

      {/* Debut & last match */}
      {(data?.debut || data?.lastMatch) && (
        <section>
          <LabelTiny className="mb-2">Debut & last match</LabelTiny>
          <div className="grid grid-cols-2 gap-2">
            {([['Debut', data?.debut], ['Last match', data?.lastMatch]] as const).map(
              ([label, m]) =>
                m ? (
                  <KpiTile key={label} className="!p-2.5">
                    <p className="text-[9px] uppercase tracking-widest text-[color:var(--ink-3)]">{label}</p>
                    <p className="text-sm font-semibold text-[color:var(--ink)] truncate mt-0.5">
                      vs {m.opponent}
                    </p>
                    <p className="text-[10px] text-[color:var(--ink-3)] mt-0.5">
                      {m.date || '—'}
                      {m.ageYears != null ? ` · age ${m.ageYears}` : ''}
                    </p>
                    <p className="text-[10px] text-[color:var(--ink-4)]">
                      {m.competition} · {m.score}
                    </p>
                  </KpiTile>
                ) : (
                  <div key={label} />
                )
            )}
          </div>
        </section>
      )}

      {/* Clutch */}
      {data?.clutch &&
        (data.clutch.lateGoals > 0 ||
          data.clutch.penalties > 0 ||
          data.clutch.goalsInWins > 0) && (
          <section>
            <LabelTiny className="mb-2">Clutch</LabelTiny>
            <div className="grid grid-cols-3 gap-2">
              <CareerTile label="Late goals" value={data.clutch.lateGoals} tone="team" />
              <CareerTile label="Goals in wins" value={data.clutch.goalsInWins} tone="team" />
              <CareerTile label="Penalties" value={data.clutch.penalties} />
            </div>
          </section>
        )}

      {/* Partnerships */}
      {data?.partnerships &&
        (data.partnerships.assistedBy.length > 0 ||
          data.partnerships.scoredFor.length > 0) && (
          <section>
            <LabelTiny className="mb-2">Partnerships</LabelTiny>
            <div className="grid grid-cols-2 gap-2">
              {([
                ['Set up by', data.partnerships.assistedBy],
                ['Assists for', data.partnerships.scoredFor],
              ] as const).map(([label, list]) =>
                list.length > 0 ? (
                  <KpiTile key={label} noPadding className="overflow-hidden">
                    <p className="text-[9px] uppercase tracking-widest text-[color:var(--ink-3)] px-2.5 pt-2">
                      {label}
                    </p>
                    <ul className="divide-y divide-[#1f2030] mt-1">
                      {list.map((p) => (
                        <li
                          key={p.name}
                          className="flex items-center justify-between px-2.5 py-1.5"
                        >
                          <span className="text-xs text-[color:var(--ink-2)] truncate">{p.name}</span>
                          <span className="text-xs font-bold team-text tabular-nums ml-2">
                            {p.count}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </KpiTile>
                ) : (
                  <div key={label} />
                )
              )}
            </div>
          </section>
        )}

      {/* Career milestones */}
      {data?.milestones && data.milestones.length > 0 && (
        <section>
          <LabelTiny className="mb-2">Career milestones</LabelTiny>
          <div className="flex flex-wrap gap-1.5">
            {data.milestones.map((ms, i) => (
              <div
                key={i}
                className="px-2.5 py-1.5 rounded-md border border-[#1f2030] bg-[#12121c]"
              >
                <span className="text-xs font-bold team-text">{ms.label}</span>
                {(ms.date || ms.opponent) && (
                  <span className="text-[9px] text-[color:var(--ink-3)] ml-1.5">
                    {ms.date || ''}
                    {ms.opponent ? ` vs ${ms.opponent}` : ''}
                  </span>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Season-by-season */}
      <section>
        <LabelTiny className="mb-2">Season by season</LabelTiny>
        {loading ? (
          <KpiTile noPadding className="overflow-hidden">
            <ul className="divide-y divide-[#1f2030]">
              {[0, 1, 2].map((i) => (
                <li
                  key={i}
                  className="flex items-center justify-between px-3 py-2.5 animate-pulse"
                >
                  <div className="h-3 w-28 rounded bg-[#1f2030]" />
                  <div className="h-3 w-16 rounded bg-[#1f2030]" />
                </li>
              ))}
            </ul>
          </KpiTile>
        ) : !seasons || seasons.length === 0 ? (
          <KpiTile>
            <p className="text-xs text-[color:var(--ink-3)] text-center py-3">
              {player.fallback
                ? 'Active season only — no historic stats yet.'
                : data?.realWorld &&
                    (data.realWorld.goals > 0 || data.realWorld.assists > 0 || data.realWorld.apps > 0)
                  ? 'Manually added — no manager-save matches.'
                  : 'No career stats yet.'}
            </p>
          </KpiTile>
        ) : (
          <KpiTile noPadding className="overflow-hidden">
            {/* Desktop header */}
            <div className="hidden md:grid grid-cols-[1fr_50px_50px_50px_60px] gap-2 px-3 py-2 text-[10px] uppercase tracking-wider text-[color:var(--ink-3)] border-b border-[#1f2030]">
              <span>Season</span>
              <span className="text-right">Apps</span>
              <span className="text-right">G</span>
              <span className="text-right">A</span>
              <span className="text-right">Rating</span>
            </div>
            <ul className="divide-y divide-[#1f2030]">
              {[...seasons]
                .sort((a, b) => a.season_name.localeCompare(b.season_name))
                .map((s) => (
                  <SeasonRowItem key={s.season_id} row={s} />
                ))}
            </ul>
          </KpiTile>
        )}
      </section>

      {/* Transfer ledger */}
      {data?.transfers && data.transfers.length > 0 && (
        <section>
          <LabelTiny className="mb-2">Transfers</LabelTiny>
          <KpiTile noPadding className="overflow-hidden">
            <ul className="divide-y divide-[#1f2030]">
              {data.transfers.map((t, i) => {
                const arrival = ['Bought', 'Free', 'Loan', 'Youth', 'Returned'].includes(t.type);
                return (
                  <li key={i} className="flex items-center justify-between px-3 py-2 gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={
                          'text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded shrink-0 ' +
                          (arrival
                            ? 'bg-emerald-500/15 text-[color:var(--pos)]'
                            : 'bg-rose-500/15 text-[color:var(--neg)]')
                        }
                      >
                        {t.type}
                      </span>
                      <span className="text-xs text-[color:var(--ink-2)] truncate">{t.club || '—'}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {t.fee && <span className="text-[11px] text-[color:var(--ink-2)]">{t.fee}</span>}
                      {t.season && <span className="text-[10px] text-[color:var(--ink-4)]">{t.season}</span>}
                    </div>
                  </li>
                );
              })}
            </ul>
          </KpiTile>
        </section>
      )}
    </div>
  );
}

function Chip({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return (
    <span
      className={
        'inline-flex items-center text-[10px] font-semibold px-2 py-1 rounded-md border ' +
        className
      }
    >
      {children}
    </span>
  );
}

function CareerTile({
  label,
  value,
  tone = 'default',
  valueColor,
}: {
  label: string;
  value: React.ReactNode;
  tone?: 'default' | 'team';
  /** Explicit value colour — overrides `tone` (e.g. rating green/grey/red). */
  valueColor?: string;
}) {
  return (
    <div
      className="rounded-2xl border text-center"
      style={{ background: 'var(--surface)', borderColor: 'var(--line-soft)', padding: 10, fontFamily: 'var(--font-sans)' }}
    >
      <p className="text-[9px] font-bold uppercase tracking-[0.1em]" style={{ color: 'var(--ink-3)' }}>{label}</p>
      <p className="fmx-exp fmx-num mt-1" style={{ fontSize: 20, fontWeight: 800, color: valueColor ?? (tone === 'team' ? 'var(--accent)' : 'var(--ink)') }}>
        {typeof value === 'number' ? <CountUp value={value} dur={800} /> : value}
      </p>
    </div>
  );
}

function SeasonRowItem({ row }: { row: SeasonRow; key?: React.Key }) {
  // ≥7 green, 6–6.99 grey, ≤5.99 red (mirrors ratingColor() in motion.tsx).
  const ratingClass =
    row.avg_rating == null
      ? 'text-[color:var(--ink-4)]'
      : row.avg_rating >= 7
        ? 'text-[color:var(--pos)]'
        : row.avg_rating >= 6
          ? 'text-[color:var(--ink-2)]'
          : 'text-[color:var(--neg)]';

  return (
    <li className="grid grid-cols-[1fr_auto] md:grid-cols-[1fr_50px_50px_50px_60px] gap-2 px-3 py-2.5 items-center">
      <div className="min-w-0">
        <p className="text-sm text-[color:var(--ink)] truncate">{row.season_name}</p>
        <p className="text-[10px] text-[color:var(--ink-3)] truncate md:hidden">
          {row.matches} apps · {row.goals}G · {row.assists}A
        </p>
      </div>
      <span
        className={`md:hidden text-sm font-bold tabular-nums ${ratingClass}`}
      >
        {row.avg_rating != null ? row.avg_rating.toFixed(2) : '–'}
      </span>

      {/* Desktop columns */}
      <span className="hidden md:block text-right text-sm tabular-nums text-[color:var(--ink)]">
        {row.matches}
      </span>
      <span
        className={
          'hidden md:block text-right text-sm tabular-nums ' +
          (row.goals > 0 ? 'team-text font-semibold' : 'text-[color:var(--ink-3)]')
        }
      >
        {row.goals}
      </span>
      <span
        className={
          'hidden md:block text-right text-sm tabular-nums ' +
          (row.assists > 0 ? 'text-[color:var(--ink)] font-semibold' : 'text-[color:var(--ink-3)]')
        }
      >
        {row.assists}
      </span>
      <span
        className={`hidden md:block text-right text-sm font-bold tabular-nums ${ratingClass}`}
      >
        {row.avg_rating != null ? row.avg_rating.toFixed(2) : '–'}
      </span>
    </li>
  );
}
