/* ──────────────────────────────────────────────────────────────────────────
   LeagueAnalysis — splits the user's season into Top / Middle / Bottom
   zones (based on the LATEST snapshot's positions) and shows per-zone
   aggregates, deltas vs the previous snapshot, zone-change callouts and
   a small PPM evolution table across every uploaded snapshot.

   Pure client-side: derives everything from `snapshots` and `matches`
   that the host already has in React state.

   Aesthetic mirrors `SeasonStandings.tsx` (inline styles, dark card).
   ────────────────────────────────────────────────────────────────────── */

import React, { useEffect, useMemo, useState } from 'react';
import { BarChart3, ArrowUp, ArrowDown, Trophy, TrendingDown } from 'lucide-react';
import { resolvePalette, rgba, readableOn } from '../leagueThemes';

/* ── Public types ──────────────────────────────────────────────────────── */
export type LeagueTableEntryLite = {
  position: number;
  team_name: string;
  points_deduction?: number | null;
};

export type LeagueTableSnapshotLite = {
  id: number;
  matches_played_at_upload: number;
  uploaded_at?: string | null;
  entries: LeagueTableEntryLite[];
};

export type MatchLite = {
  id: number;
  opponent: string;
  competition: string;
  match_date: string | null;
  goals_for: number;
  goals_against: number;
};

export type LeagueAnalysisProps = {
  league: string;
  totalTeams: number;
  totalLeagueMatches: number;
  defaultRules: Record<number, string>;
  /** Optional playoff split (e.g. Ligat Ha'Al top-6 / bottom-8). When
      present, zones honour the split: Top = playoff group, then the
      remaining teams split equally into Middle and Bottom. */
  playoffSplit?: { topSize?: number; bottomSize?: number } | null;
  userTeam: string | null;
  userTeamColor?: string | null;
  snapshots: LeagueTableSnapshotLite[];
  matches: MatchLite[];
  isDark?: boolean;
};

/* ── Constants ─────────────────────────────────────────────────────────── */
const ZONE_COLOR = {
  top: '#F5B301',
  mid: '#3B82C4',
  bot: '#DC2626',
} as const;

const RESULT_COLOR = {
  win: '#34D399',
  draw: '#FBBF24',
  loss: '#F87171',
} as const;

type Zone = 'top' | 'mid' | 'bot';

/* ── Responsive hook (matches SeasonStandings.tsx) ─────────────────────── */
function useIsCompact(threshold = 700): boolean {
  const [compact, setCompact] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < threshold : false,
  );
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => setCompact(window.innerWidth < threshold);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [threshold]);
  return compact;
}

/* ── Helpers ───────────────────────────────────────────────────────────── */
const norm = (s: string | null | undefined) => (s || '').trim().toLowerCase();

export function deriveZoneBounds(
  totalTeams: number,
  defaultRules: Record<number, string>,
  playoffSplit?: { topSize?: number } | null,
): { topEnd: number; bottomStart: number } {
  // If the league has an explicit playoff split (e.g. Ligat Ha'Al's top-6 /
  // bottom-8 trigger), trust it: Top = the playoff group, and the remaining
  // teams split into equal halves for Middle vs Bottom (Bottom gets the
  // smaller / equal half so the "bottom" feel matches user expectation —
  // for a 14-team league this gives Top 1-6, Middle 7-10, Bottom 11-14).
  if (playoffSplit && Number.isFinite(playoffSplit.topSize as any)) {
    const topEnd = Math.max(1, Math.min(totalTeams - 1, Number(playoffSplit.topSize)));
    const nonTop = totalTeams - topEnd;
    const bottomCount = Math.max(1, Math.floor(nonTop / 2));
    const bottomStart = totalTeams - bottomCount + 1;
    return { topEnd, bottomStart: Math.max(bottomStart, topEnd + 1) };
  }
  const topKeywords = [
    'champion',
    'champions league',
    'europa league',
    'conference league',
    'promotion',
  ];
  let topEnd = 0;
  let bottomStart = totalTeams + 1;
  for (const [posStr, label] of Object.entries(defaultRules)) {
    const pos = Number(posStr);
    if (!Number.isFinite(pos)) continue;
    const lower = (label || '').toLowerCase();
    if (topKeywords.some(k => lower.includes(k))) {
      if (pos > topEnd) topEnd = pos;
    }
    if (lower.includes('relegation')) {
      if (pos < bottomStart) bottomStart = pos;
    }
  }
  const cap = Math.min(6, totalTeams);
  if (topEnd <= 0) topEnd = cap;
  topEnd = Math.min(topEnd, cap);
  if (bottomStart > totalTeams) bottomStart = Math.max(totalTeams - 6, topEnd + 1);
  // Widen Bottom so it's at least ~1/4 of the league (or 6 teams) — purely
  // rule-derived bounds often leave a tiny Bottom (e.g. Championship has
  // "Relegation" only on 22-24, giving 3 teams; widening to bottom 6 gives a
  // more useful "vs Bottom" cluster). Top stays rules-driven (capped at 6).
  const minBottomSize = Math.max(Math.ceil(totalTeams / 4), Math.min(6, totalTeams - topEnd));
  const widenedBottomStart = totalTeams - minBottomSize + 1;
  if (widenedBottomStart < bottomStart && widenedBottomStart > topEnd) {
    bottomStart = widenedBottomStart;
  }
  if (bottomStart <= topEnd) bottomStart = topEnd + 1;
  return { topEnd, bottomStart };
}

function classifyByPosition(pos: number, topEnd: number, bottomStart: number): Zone {
  if (pos <= topEnd) return 'top';
  if (pos >= bottomStart) return 'bot';
  return 'mid';
}

function fmtSigned(n: number, digits = 0): string {
  if (n === 0) return digits > 0 ? n.toFixed(digits) : '0';
  const v = digits > 0 ? n.toFixed(digits) : String(Math.round(n));
  return n > 0 ? `+${v}` : v;
}

/* ── Per-zone aggregate type ───────────────────────────────────────────── */
type ZoneAgg = {
  matchesPlayed: number;
  wins: number;
  draws: number;
  losses: number;
  gf: number;
  ga: number;
  pts: number; // earned (no deduction)
};

const EMPTY_AGG = (): ZoneAgg => ({
  matchesPlayed: 0,
  wins: 0,
  draws: 0,
  losses: 0,
  gf: 0,
  ga: 0,
  pts: 0,
});

type H2HRow = {
  teamName: string;
  zone: Zone;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  gf: number;
  ga: number;
  upcoming: boolean;
  moved?: 'up' | 'down';
};

type SnapshotComputation = {
  agg: { top: ZoneAgg; mid: ZoneAgg; bot: ZoneAgg };
  h2h: { top: H2HRow[]; mid: H2HRow[]; bot: H2HRow[] };
  overall: ZoneAgg;
  matchdayUsed: number;
};

function ppmFromAgg(agg: ZoneAgg): number {
  return agg.matchesPlayed > 0 ? agg.pts / agg.matchesPlayed : 0;
}

/* ── Delta badge ───────────────────────────────────────────────────────── */
const DeltaBadge: React.FC<{
  value: number;
  digits?: number;
  invertColor?: boolean; // for things where down is good (e.g. GA)
}> = ({ value, digits = 0, invertColor = false }) => {
  const isPos = value > 0;
  const isNeg = value < 0;
  const good = invertColor ? isNeg : isPos;
  const bad = invertColor ? isPos : isNeg;
  const color = good ? RESULT_COLOR.win : bad ? RESULT_COLOR.loss : '#94A3B8';
  const bg = rgba(color, 0.16);
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 2,
        padding: '1px 6px',
        borderRadius: 6,
        background: bg,
        color,
        fontSize: 10,
        fontWeight: 700,
        fontVariantNumeric: 'tabular-nums',
        lineHeight: 1.4,
      }}
    >
      {fmtSigned(value, digits)}
    </span>
  );
};

/* ── PPM Bar (with optional dashed marker for previous value) ──────────── */
const PpmBar: React.FC<{
  value: number;
  prevValue?: number | null;
  color: string;
  isDark: boolean;
  max?: number;
}> = ({ value, prevValue, color, isDark, max }) => {
  // Dynamic scale — defaults to 3.0 (theoretical max PPM) only when no scale is
  // passed; the parent normally derives the max across every bar in the section
  // so the longest bar reads ~100% and every other bar is proportional to it.
  const effectiveMax = max && Number.isFinite(max) && max > 0.05 ? max : 3;
  const pct = Math.max(0, Math.min(1, value / effectiveMax));
  const prevPct =
    prevValue != null && Number.isFinite(prevValue)
      ? Math.max(0, Math.min(1, prevValue / effectiveMax))
      : null;
  const trackBg = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)';
  return (
    <div
      style={{
        position: 'relative',
        height: 6,
        background: trackBg,
        borderRadius: 3,
        flex: 1,
        minWidth: 60,
      }}
    >
      <div
        style={{
          position: 'absolute',
          inset: 0,
          width: `${pct * 100}%`,
          background: color,
          borderRadius: 3,
        }}
      />
      {prevPct != null && (
        <div
          title="Previous snapshot"
          style={{
            position: 'absolute',
            top: -2,
            bottom: -2,
            left: `calc(${prevPct * 100}% - 1px)`,
            width: 2,
            borderLeft: `2px dashed ${isDark ? '#E5E7EB' : '#1F2937'}`,
          }}
        />
      )}
    </div>
  );
};

/* ── Main component ───────────────────────────────────────────────────── */
export default function LeagueAnalysis({
  league,
  totalTeams,
  totalLeagueMatches,
  defaultRules,
  playoffSplit,
  userTeam,
  userTeamColor,
  snapshots,
  matches,
  isDark = true,
}: LeagueAnalysisProps) {
  const compact = useIsCompact();
  const resolved = useMemo(() => resolvePalette(league, userTeamColor), [league, userTeamColor]);
  const { palette } = resolved;
  const textMain = isDark ? palette.text_main_dark : palette.text_main_light;
  const textMuted = isDark ? palette.text_muted_dark : palette.text_muted_light;
  const border = palette.border;
  const cardBg = isDark ? '#0F1014' : '#FFFFFF';
  const subCardBg = isDark ? palette.row_alt_dark : palette.row_alt_light;

  /* Sort snapshots ascending (caller may have done so; resort defensively).
     We compute hooks unconditionally to satisfy React's rules-of-hooks;
     the empty-state early return comes AFTER all hook calls. */
  const sortedSnapshots = useMemo(
    () =>
      [...(snapshots || [])].sort(
        (a, b) =>
          (Number(a.matches_played_at_upload) || 0) -
            (Number(b.matches_played_at_upload) || 0) ||
          new Date(a.uploaded_at || 0).getTime() - new Date(b.uploaded_at || 0).getTime(),
      ),
    [snapshots],
  );

  const hasSnapshots = sortedSnapshots.length > 0;
  const latestSnapshot: LeagueTableSnapshotLite = hasSnapshots
    ? sortedSnapshots[sortedSnapshots.length - 1]
    : { id: -1, matches_played_at_upload: 0, uploaded_at: null, entries: [] };

  /* Zone bounds (driven by defaultRules + totalTeams). */
  const { topEnd, bottomStart } = useMemo(
    () => deriveZoneBounds(totalTeams, defaultRules, playoffSplit),
    [totalTeams, defaultRules, playoffSplit],
  );

  /* Build the latest-snapshot team→zone map (ALWAYS based on latest positions). */
  const latestTeamZone = useMemo(() => {
    const map = new Map<string, { zone: Zone; position: number; teamName: string }>();
    (latestSnapshot.entries || []).forEach(e => {
      if (!e.team_name) return;
      const zone = classifyByPosition(e.position, topEnd, bottomStart);
      map.set(norm(e.team_name), { zone, position: e.position, teamName: e.team_name });
    });
    return map;
  }, [latestSnapshot, topEnd, bottomStart]);

  /* Build zone lists from latest snapshot (excluding user). */
  const zoneTeams = useMemo(() => {
    const out: { top: string[]; mid: string[]; bot: string[] } = { top: [], mid: [], bot: [] };
    (latestSnapshot.entries || [])
      .slice()
      .sort((a, b) => a.position - b.position)
      .forEach(e => {
        if (!e.team_name) return;
        if (userTeam && norm(e.team_name) === norm(userTeam)) return;
        const zone = classifyByPosition(e.position, topEnd, bottomStart);
        out[zone].push(e.team_name);
      });
    return out;
  }, [latestSnapshot, topEnd, bottomStart, userTeam]);

  /* Pre-sort the league matches once (asc by match_date, then id). */
  const leagueMatchesSorted = useMemo(() => {
    return [...matches].sort((a, b) => {
      const da = a.match_date ? new Date(a.match_date).getTime() : Number.MAX_SAFE_INTEGER;
      const db = b.match_date ? new Date(b.match_date).getTime() : Number.MAX_SAFE_INTEGER;
      if (da !== db) return da - db;
      return a.id - b.id;
    });
  }, [matches]);

  /* Compute aggregates for ANY snapshot S. */
  const computeForSnapshot = useMemo(() => {
    return (snap: LeagueTableSnapshotLite): SnapshotComputation => {
      const matchdayUsed = Number(snap.matches_played_at_upload) || 0;
      const slice = leagueMatchesSorted.slice(0, matchdayUsed);

      const agg = { top: EMPTY_AGG(), mid: EMPTY_AGG(), bot: EMPTY_AGG() };
      const overall = EMPTY_AGG();

      // Per-opponent H2H accumulator
      const perOpp = new Map<string, ZoneAgg>();
      slice.forEach(m => {
        overall.matchesPlayed += 1;
        overall.gf += m.goals_for;
        overall.ga += m.goals_against;
        const isWin = m.goals_for > m.goals_against;
        const isDraw = m.goals_for === m.goals_against;
        const points = isWin ? 3 : isDraw ? 1 : 0;
        if (isWin) overall.wins += 1;
        else if (isDraw) overall.draws += 1;
        else overall.losses += 1;
        overall.pts += points;

        const oppInfo = latestTeamZone.get(norm(m.opponent));
        if (!oppInfo) return; // opponent not in latest snapshot, skip zone classification
        const zone = oppInfo.zone;
        const z = agg[zone];
        z.matchesPlayed += 1;
        z.gf += m.goals_for;
        z.ga += m.goals_against;
        if (isWin) z.wins += 1;
        else if (isDraw) z.draws += 1;
        else z.losses += 1;
        z.pts += points;

        const oppKey = norm(oppInfo.teamName);
        const cur = perOpp.get(oppKey) || EMPTY_AGG();
        cur.matchesPlayed += 1;
        cur.gf += m.goals_for;
        cur.ga += m.goals_against;
        if (isWin) cur.wins += 1;
        else if (isDraw) cur.draws += 1;
        else cur.losses += 1;
        cur.pts += points;
        perOpp.set(oppKey, cur);
      });

      const buildH2H = (teams: string[]): H2HRow[] => {
        return teams.map(t => {
          const stat = perOpp.get(norm(t));
          const info = latestTeamZone.get(norm(t));
          return {
            teamName: t,
            zone: info?.zone ?? 'mid',
            played: stat?.matchesPlayed ?? 0,
            wins: stat?.wins ?? 0,
            draws: stat?.draws ?? 0,
            losses: stat?.losses ?? 0,
            gf: stat?.gf ?? 0,
            ga: stat?.ga ?? 0,
            upcoming: !stat,
          };
        });
      };

      return {
        agg,
        h2h: {
          top: buildH2H(zoneTeams.top),
          mid: buildH2H(zoneTeams.mid),
          bot: buildH2H(zoneTeams.bot),
        },
        overall,
        matchdayUsed,
      };
    };
  }, [leagueMatchesSorted, latestTeamZone, zoneTeams]);

  /* Selected snapshot pill state — defaults to latest. */
  const [selectedId, setSelectedId] = useState<number>(latestSnapshot.id);
  useEffect(() => {
    // If snapshots set changes and the selection is gone, reset to latest.
    if (!sortedSnapshots.some(s => s.id === selectedId)) {
      setSelectedId(latestSnapshot.id);
    }
  }, [sortedSnapshots, selectedId, latestSnapshot.id]);

  const selectedSnapshot =
    sortedSnapshots.find(s => s.id === selectedId) || latestSnapshot;
  const selectedIdx = sortedSnapshots.findIndex(s => s.id === selectedSnapshot.id);
  const prevSnapshot = selectedIdx > 0 ? sortedSnapshots[selectedIdx - 1] : null;

  /* Computations for selected + previous. */
  const cur = useMemo(() => computeForSnapshot(selectedSnapshot), [computeForSnapshot, selectedSnapshot]);
  const prev = useMemo(
    () => (prevSnapshot ? computeForSnapshot(prevSnapshot) : null),
    [computeForSnapshot, prevSnapshot],
  );

  /* Movements between prev and selected (zone changes). */
  const zoneChanges = useMemo(() => {
    if (!prevSnapshot) return [] as Array<{
      teamName: string;
      from: Zone;
      to: Zone;
      direction: 'up' | 'down';
    }>;
    const prevPosMap = new Map<string, number>();
    (prevSnapshot.entries || []).forEach(e => {
      if (e.team_name) prevPosMap.set(norm(e.team_name), e.position);
    });
    const out: Array<{
      teamName: string;
      from: Zone;
      to: Zone;
      direction: 'up' | 'down';
    }> = [];
    (selectedSnapshot.entries || []).forEach(e => {
      if (!e.team_name) return;
      const prevPos = prevPosMap.get(norm(e.team_name));
      if (prevPos == null) return;
      const toZone = classifyByPosition(e.position, topEnd, bottomStart);
      const fromZone = classifyByPosition(prevPos, topEnd, bottomStart);
      if (toZone === fromZone) return;
      // up: smaller position number = up
      const direction: 'up' | 'down' = e.position < prevPos ? 'up' : 'down';
      out.push({ teamName: e.team_name, from: fromZone, to: toZone, direction });
    });
    return out;
  }, [prevSnapshot, selectedSnapshot, topEnd, bottomStart]);

  /* Add `moved` flag to H2H rows for the NEW zone. */
  const decoratedH2H = useMemo(() => {
    const byZone: Record<Zone, Map<string, 'up' | 'down'>> = {
      top: new Map(),
      mid: new Map(),
      bot: new Map(),
    };
    zoneChanges.forEach(zc => {
      byZone[zc.to].set(norm(zc.teamName), zc.direction);
    });
    const decorate = (rows: H2HRow[]): H2HRow[] =>
      rows.map(r => {
        const flag = byZone[r.zone].get(norm(r.teamName));
        return flag ? { ...r, moved: flag } : r;
      });
    return {
      top: decorate(cur.h2h.top),
      mid: decorate(cur.h2h.mid),
      bot: decorate(cur.h2h.bot),
    };
  }, [cur.h2h, zoneChanges]);

  /* Evolution: PPM per zone for every snapshot. */
  const evolution = useMemo(
    () =>
      sortedSnapshots.map(s => {
        const c = computeForSnapshot(s);
        return {
          id: s.id,
          matchday: c.matchdayUsed,
          ppmTop: ppmFromAgg(c.agg.top),
          ppmMid: ppmFromAgg(c.agg.mid),
          ppmBot: ppmFromAgg(c.agg.bot),
          ppmOverall: ppmFromAgg(c.overall),
          uploaded_at: s.uploaded_at || null,
        };
      }),
    [sortedSnapshots, computeForSnapshot],
  );

  /* Club KPI (overall, from selected snapshot) + user deduction (latest). */
  const userLatestEntry = useMemo(() => {
    if (!userTeam) return null;
    return (
      (latestSnapshot.entries || []).find(
        e => norm(e.team_name) === norm(userTeam),
      ) || null
    );
  }, [latestSnapshot, userTeam]);
  const deduction = Number(userLatestEntry?.points_deduction || 0);
  const displayedPts = cur.overall.pts - deduction;

  /* Empty state — placed AFTER all hook calls to satisfy rules-of-hooks. */
  if (!hasSnapshots) {
    return (
      <div
        style={{
          background: cardBg,
          color: textMain,
          border: `1px solid ${border}`,
          borderRadius: 12,
          padding: 20,
          textAlign: 'center',
          fontSize: 12,
        }}
      >
        <BarChart3 size={20} color={textMuted} style={{ margin: '0 auto 8px' }} />
        <div style={{ color: textMuted }}>
          Upload a league table snapshot to see the analysis.
        </div>
      </div>
    );
  }

  /* ── Render helpers ──────────────────────────────────────────────────── */
  const renderKpi = (
    label: string,
    value: React.ReactNode,
    delta?: number | null,
    digits = 0,
    invertColor = false,
  ) => (
    <div
      style={{
        background: subCardBg,
        border: `1px solid ${border}`,
        borderRadius: 8,
        padding: '8px 10px',
        minWidth: 88,
        flex: 1,
      }}
    >
      <div
        style={{
          fontSize: 10,
          color: textMuted,
          textTransform: 'uppercase',
          letterSpacing: 0.5,
        }}
      >
        {label}
      </div>
      <div
        style={{
          fontSize: 16,
          fontWeight: 700,
          color: textMain,
          fontVariantNumeric: 'tabular-nums',
          display: 'flex',
          alignItems: 'baseline',
          gap: 6,
          flexWrap: 'wrap',
        }}
      >
        <span>{value}</span>
        {prev && delta != null && (
          <DeltaBadge value={delta} digits={digits} invertColor={invertColor} />
        )}
      </div>
    </div>
  );

  const overallPpm = ppmFromAgg(cur.overall);
  const prevOverallPpm = prev ? ppmFromAgg(prev.overall) : null;
  const ppmRows: Array<{ label: string; cur: number; prev: number | null; color: string }> = [
    {
      label: 'Overall',
      cur: overallPpm,
      prev: prevOverallPpm,
      color: palette.primary,
    },
    {
      label: 'vs Top',
      cur: ppmFromAgg(cur.agg.top),
      prev: prev ? ppmFromAgg(prev.agg.top) : null,
      color: ZONE_COLOR.top,
    },
    {
      label: 'vs Middle',
      cur: ppmFromAgg(cur.agg.mid),
      prev: prev ? ppmFromAgg(prev.agg.mid) : null,
      color: ZONE_COLOR.mid,
    },
    {
      label: 'vs Bottom',
      cur: ppmFromAgg(cur.agg.bot),
      prev: prev ? ppmFromAgg(prev.agg.bot) : null,
      color: ZONE_COLOR.bot,
      // NOTE: sectionMaxPpm computed just below uses the values above + evolution
      // entries so every PpmBar in this section shares a single dynamic scale.
    },
  ];

  // Single shared scale for every PPM bar in the section — the longest bar
  // becomes ~100% and the rest are proportional, so visual comparison between
  // zones (and between snapshots in the Evolution table) is direct.
  const sectionMaxPpm = (() => {
    const vals: number[] = [];
    for (const r of ppmRows) {
      if (Number.isFinite(r.cur)) vals.push(r.cur);
      if (r.prev != null && Number.isFinite(r.prev)) vals.push(r.prev);
    }
    for (const ev of evolution) {
      if (Number.isFinite(ev.ppmTop)) vals.push(ev.ppmTop);
      if (Number.isFinite(ev.ppmMid)) vals.push(ev.ppmMid);
      if (Number.isFinite(ev.ppmBot)) vals.push(ev.ppmBot);
      if (Number.isFinite(ev.ppmOverall)) vals.push(ev.ppmOverall);
    }
    const m = vals.length > 0 ? Math.max(...vals) : 0;
    // Floor at 0.5 so a near-zero PPM season doesn't produce a near-infinite
    // scale; cap at 3 because PPM can never exceed 3.0 in reality.
    return Math.max(0.5, Math.min(3, m));
  })();

  type ZoneCard = {
    key: Zone;
    title: string;
    positionRange: string;
    color: string;
    icon: React.ReactNode;
    agg: ZoneAgg;
    h2h: H2HRow[];
    teamCount: number;
  };
  const zoneCards: ZoneCard[] = [
    {
      key: 'top',
      title: 'Top',
      positionRange: `1–${topEnd}`,
      color: ZONE_COLOR.top,
      icon: <Trophy size={12} />,
      agg: cur.agg.top,
      h2h: decoratedH2H.top,
      teamCount: zoneTeams.top.length,
    },
    {
      key: 'mid',
      title: 'Middle',
      positionRange: `${topEnd + 1}–${bottomStart - 1}`,
      color: ZONE_COLOR.mid,
      icon: <BarChart3 size={12} />,
      agg: cur.agg.mid,
      h2h: decoratedH2H.mid,
      teamCount: zoneTeams.mid.length,
    },
    {
      key: 'bot',
      title: 'Bottom',
      positionRange: `${bottomStart}–${totalTeams}`,
      color: ZONE_COLOR.bot,
      icon: <TrendingDown size={12} />,
      agg: cur.agg.bot,
      h2h: decoratedH2H.bot,
      teamCount: zoneTeams.bot.length,
    },
  ];

  const renderZoneChangesFor = (zone: Zone) => {
    const list = zoneChanges.filter(zc => zc.to === zone);
    if (list.length === 0) return null;
    const fromLabel: Record<Zone, string> = { top: 'Top', mid: 'Middle', bot: 'Bottom' };
    return (
      <div
        style={{
          marginTop: 8,
          padding: '6px 8px',
          background: isDark ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.03)',
          border: `1px solid ${border}`,
          borderRadius: 6,
        }}
      >
        <div
          style={{
            fontSize: 9,
            color: textMuted,
            textTransform: 'uppercase',
            letterSpacing: 0.5,
            marginBottom: 4,
          }}
        >
          Zone changes since {prevSnapshot?.matches_played_at_upload}M
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          {list.map(zc => (
            <div
              key={zc.teamName}
              style={{
                fontSize: 11,
                color: textMain,
                display: 'flex',
                alignItems: 'center',
                gap: 4,
              }}
            >
              {zc.direction === 'up' ? (
                <ArrowUp size={11} color={RESULT_COLOR.win} />
              ) : (
                <ArrowDown size={11} color={RESULT_COLOR.loss} />
              )}
              <span style={{ fontWeight: 600 }}>{zc.teamName}</span>
              <span style={{ color: textMuted, fontSize: 10 }}>
                from {fromLabel[zc.from]}
              </span>
            </div>
          ))}
        </div>
      </div>
    );
  };

  const renderZoneCard = (zc: ZoneCard) => {
    const ppm = ppmFromAgg(zc.agg);
    const wdl = `${zc.agg.wins}-${zc.agg.draws}-${zc.agg.losses}`;
    const gd = zc.agg.gf - zc.agg.ga;
    return (
      <div
        key={zc.key}
        style={{
          background: subCardBg,
          border: `1px solid ${border}`,
          borderLeft: `3px solid ${zc.color}`,
          borderRadius: 10,
          padding: 12,
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
        }}
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 6,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ color: zc.color, display: 'inline-flex' }}>{zc.icon}</span>
            <span style={{ fontSize: 13, fontWeight: 800, color: textMain }}>
              {zc.title}
            </span>
            <span style={{ fontSize: 10, color: textMuted }}>({zc.positionRange})</span>
          </div>
          <div style={{ fontSize: 10, color: textMuted, fontVariantNumeric: 'tabular-nums' }}>
            {zc.teamCount} clubs · {zc.agg.matchesPlayed} played
          </div>
        </div>
        {/* Stats grid */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(4, 1fr)',
            gap: 6,
          }}
        >
          {[
            { k: 'W-D-L', v: wdl },
            { k: 'GF:GA', v: `${zc.agg.gf}:${zc.agg.ga}` },
            { k: 'GD', v: gd > 0 ? `+${gd}` : `${gd}` },
            { k: 'Pts', v: zc.agg.pts },
          ].map(s => (
            <div
              key={s.k}
              style={{
                background: isDark ? 'rgba(0,0,0,0.25)' : 'rgba(0,0,0,0.04)',
                borderRadius: 6,
                padding: '4px 6px',
                textAlign: 'center',
              }}
            >
              <div
                style={{
                  fontSize: 9,
                  color: textMuted,
                  textTransform: 'uppercase',
                  letterSpacing: 0.5,
                }}
              >
                {s.k}
              </div>
              <div
                style={{
                  fontSize: 12,
                  fontWeight: 700,
                  color: textMain,
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {s.v}
              </div>
            </div>
          ))}
        </div>
        {/* PPM vs overall */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            fontSize: 11,
            color: textMuted,
          }}
        >
          <span style={{ minWidth: 28 }}>PPM</span>
          <PpmBar value={ppm} color={zc.color} isDark={isDark} max={sectionMaxPpm} />
          <span
            style={{ fontWeight: 700, color: textMain, fontVariantNumeric: 'tabular-nums' }}
          >
            {ppm.toFixed(2)}
          </span>
          <span style={{ fontSize: 9, color: textMuted }}>
            (vs overall {overallPpm.toFixed(2)})
          </span>
        </div>
        {/* Zone changes callout */}
        {renderZoneChangesFor(zc.key)}
        {/* H2H */}
        {zc.h2h.length > 0 && (
          <div style={{ marginTop: 4 }}>
            <div
              style={{
                fontSize: 9,
                color: textMuted,
                textTransform: 'uppercase',
                letterSpacing: 0.5,
                marginBottom: 4,
              }}
            >
              Head-to-head
            </div>
            <table
              style={{
                width: '100%',
                borderCollapse: 'collapse',
                fontSize: 11,
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              <tbody>
                {zc.h2h.map(r => (
                  <tr key={r.teamName} style={{ borderTop: `1px solid ${border}` }}>
                    <td
                      style={{
                        padding: '4px 4px',
                        color: textMain,
                        fontWeight: 500,
                        maxWidth: 160,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                      title={r.teamName}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        {r.moved === 'up' && (
                          <ArrowUp size={10} color={RESULT_COLOR.win} />
                        )}
                        {r.moved === 'down' && (
                          <ArrowDown size={10} color={RESULT_COLOR.loss} />
                        )}
                        {r.teamName}
                        {r.moved && (
                          <span
                            style={{
                              fontSize: 8,
                              padding: '0 4px',
                              borderRadius: 3,
                              background: rgba(zc.color, 0.18),
                              color: zc.color,
                              fontWeight: 700,
                              textTransform: 'uppercase',
                              letterSpacing: 0.5,
                            }}
                          >
                            New
                          </span>
                        )}
                      </span>
                    </td>
                    <td style={{ padding: '4px 4px', textAlign: 'right', color: textMuted }}>
                      {r.upcoming ? (
                        <span style={{ fontSize: 10, fontStyle: 'italic' }}>upcoming</span>
                      ) : (
                        <>
                          <span style={{ color: RESULT_COLOR.win }}>{r.wins}</span>
                          {'-'}
                          <span style={{ color: RESULT_COLOR.draw }}>{r.draws}</span>
                          {'-'}
                          <span style={{ color: RESULT_COLOR.loss }}>{r.losses}</span>
                          <span style={{ color: textMuted, marginLeft: 6 }}>
                            {r.gf}:{r.ga}
                          </span>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  };

  /* ── Render ──────────────────────────────────────────────────────────── */
  return (
    <div
      style={{
        background: cardBg,
        color: textMain,
        border: `1px solid ${border}`,
        borderRadius: 12,
        overflow: 'hidden',
      }}
    >
      {/* Header */}
      <div
        style={{
          padding: compact ? '10px 12px' : '14px 18px',
          borderBottom: `1px solid ${border}`,
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <BarChart3 size={compact ? 16 : 18} color={palette.secondary} />
            <div>
              <div style={{ fontSize: compact ? 13 : 15, fontWeight: 700, lineHeight: 1.1 }}>
                League Analysis
              </div>
              <div style={{ fontSize: 10, color: textMuted, marginTop: 2 }}>
                {league} · Zones defined by matchday {latestSnapshot.matches_played_at_upload}
              </div>
            </div>
          </div>
          {sortedSnapshots.length > 1 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
              {sortedSnapshots.map(s => {
                const active = s.id === selectedSnapshot.id;
                return (
                  <button
                    key={s.id}
                    onClick={() => setSelectedId(s.id)}
                    style={{
                      padding: '3px 9px',
                      borderRadius: 999,
                      fontSize: 10,
                      fontWeight: 700,
                      cursor: 'pointer',
                      border: `1px solid ${active ? palette.primary : border}`,
                      background: active ? rgba(palette.primary, 0.22) : 'transparent',
                      color: active ? (readableOn(palette.primary) === '#FFFFFF' ? palette.secondary : palette.primary) : textMuted,
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    {s.matches_played_at_upload}M
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Club KPI strip */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 8,
          }}
        >
          {renderKpi(
            'W-D-L',
            `${cur.overall.wins}-${cur.overall.draws}-${cur.overall.losses}`,
            prev
              ? cur.overall.wins +
                cur.overall.draws +
                cur.overall.losses -
                (prev.overall.wins + prev.overall.draws + prev.overall.losses)
              : null,
          )}
          {renderKpi(
            'GF:GA',
            `${cur.overall.gf}:${cur.overall.ga}`,
            prev ? cur.overall.gf - cur.overall.ga - (prev.overall.gf - prev.overall.ga) : null,
          )}
          {renderKpi(
            'GD',
            fmtSigned(cur.overall.gf - cur.overall.ga),
            prev
              ? cur.overall.gf -
                cur.overall.ga -
                (prev.overall.gf - prev.overall.ga)
              : null,
          )}
          {renderKpi(
            'Pts',
            displayedPts,
            prev ? cur.overall.pts - prev.overall.pts : null,
          )}
          {deduction > 0 &&
            renderKpi(
              'Deduction',
              <span style={{ color: RESULT_COLOR.loss }}>-{deduction}</span>,
            )}
          {renderKpi(
            'PPM',
            overallPpm.toFixed(2),
            prev ? overallPpm - ppmFromAgg(prev.overall) : null,
            2,
          )}
        </div>

        {/* PPM strip */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 4,
            background: subCardBg,
            border: `1px solid ${border}`,
            borderRadius: 8,
            padding: '8px 10px',
            marginTop: 4,
          }}
        >
          {ppmRows.map(r => (
            <div
              key={r.label}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                fontSize: 11,
                color: textMuted,
              }}
            >
              <span style={{ minWidth: 64, color: textMain, fontWeight: 600 }}>{r.label}</span>
              <PpmBar value={r.cur} prevValue={r.prev} color={r.color} isDark={isDark} max={sectionMaxPpm} />
              <span
                style={{
                  minWidth: 36,
                  textAlign: 'right',
                  color: textMain,
                  fontWeight: 700,
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {r.cur.toFixed(2)}
              </span>
              {r.prev != null && (
                <DeltaBadge value={r.cur - r.prev} digits={2} />
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Zone cards */}
      <div
        style={{
          padding: compact ? 10 : 14,
          display: 'grid',
          gridTemplateColumns: compact ? '1fr' : 'repeat(3, 1fr)',
          gap: compact ? 8 : 12,
        }}
      >
        {zoneCards.map(renderZoneCard)}
      </div>

      {/* Evolution / Trend across snapshots */}
      {evolution.length > 0 && (
        <div
          style={{
            padding: compact ? '10px 12px 14px' : '6px 18px 18px',
          }}
        >
          <div
            style={{
              fontSize: 10,
              color: textMuted,
              textTransform: 'uppercase',
              letterSpacing: 0.6,
              marginBottom: 2,
            }}
          >
            Trend across snapshots
          </div>
          <div
            style={{
              fontSize: 10.5,
              color: textMuted,
              marginBottom: 8,
              lineHeight: 1.4,
            }}
          >
            Points-per-match against each zone in every league-table upload — one row per snapshot, latest highlighted.
          </div>
          <div
            style={{
              border: `1px solid ${border}`,
              borderRadius: 8,
              overflow: 'hidden',
              background: subCardBg,
            }}
          >
            {compact ? (
              /* Mobile: stacked per-matchday cards so every bar gets full row width. */
              <div>
                {evolution.map((ev, idx) => {
                  const isLatest = ev.id === latestSnapshot.id;
                  const zoneRows: Array<{ label: string; val: number; color: string }> = [
                    { label: 'vs Top',    val: ev.ppmTop, color: ZONE_COLOR.top },
                    { label: 'vs Middle', val: ev.ppmMid, color: ZONE_COLOR.mid },
                    { label: 'vs Bottom', val: ev.ppmBot, color: ZONE_COLOR.bot },
                  ];
                  return (
                    <div
                      key={ev.id}
                      style={{
                        padding: '8px 10px',
                        background: isLatest
                          ? rgba(palette.primary, isDark ? 0.16 : 0.08)
                          : 'transparent',
                        borderTop: idx === 0 ? 'none' : `1px solid ${border}`,
                      }}
                    >
                      <div
                        style={{
                          fontSize: 11,
                          fontWeight: 800,
                          color: textMain,
                          marginBottom: 6,
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                        }}
                      >
                        Matchday {ev.matchday}
                        {isLatest && (
                          <span
                            style={{
                              fontSize: 9,
                              fontWeight: 700,
                              padding: '1px 6px',
                              borderRadius: 4,
                              background: rgba(palette.primary, 0.25),
                              color: palette.text_main_dark,
                              letterSpacing: 0.5,
                            }}
                          >
                            LATEST
                          </span>
                        )}
                      </div>
                      {zoneRows.map(zr => (
                        <div
                          key={zr.label}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 8,
                            marginBottom: 4,
                            fontSize: 11,
                          }}
                        >
                          <span style={{ minWidth: 64, color: textMuted, fontWeight: 600 }}>{zr.label}</span>
                          <PpmBar value={zr.val} color={zr.color} isDark={isDark} max={sectionMaxPpm} />
                          <span
                            style={{
                              minWidth: 34,
                              textAlign: 'right',
                              color: textMain,
                              fontWeight: 700,
                              fontVariantNumeric: 'tabular-nums',
                            }}
                          >
                            {zr.val.toFixed(2)}
                          </span>
                        </div>
                      ))}
                    </div>
                  );
                })}
              </div>
            ) : (
              /* Desktop: 4-column table. */
              <table
                style={{
                  width: '100%',
                  borderCollapse: 'collapse',
                  fontSize: 11,
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                <thead>
                  <tr style={{ color: textMuted, fontSize: 9, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                    <th style={{ textAlign: 'left', padding: '6px 8px' }}>MD</th>
                    <th style={{ textAlign: 'left', padding: '6px 8px' }}>vs Top</th>
                    <th style={{ textAlign: 'left', padding: '6px 8px' }}>vs Middle</th>
                    <th style={{ textAlign: 'left', padding: '6px 8px' }}>vs Bottom</th>
                  </tr>
                </thead>
                <tbody>
                  {evolution.map(ev => {
                    const isLatest = ev.id === latestSnapshot.id;
                    return (
                      <tr
                        key={ev.id}
                        style={{
                          background: isLatest
                            ? rgba(palette.primary, isDark ? 0.16 : 0.08)
                            : 'transparent',
                          borderTop: `1px solid ${border}`,
                        }}
                      >
                        <td style={{ padding: '6px 8px', color: textMain, fontWeight: 700 }}>
                          {ev.matchday}M
                        </td>
                        {(['ppmTop', 'ppmMid', 'ppmBot'] as const).map((k, idx) => {
                          const colors = [ZONE_COLOR.top, ZONE_COLOR.mid, ZONE_COLOR.bot];
                          const val = ev[k];
                          return (
                            <td key={k} style={{ padding: '6px 8px' }}>
                              <div
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: 6,
                                }}
                              >
                                <PpmBar value={val} color={colors[idx]} isDark={isDark} max={sectionMaxPpm} />
                                <span
                                  style={{
                                    minWidth: 30,
                                    textAlign: 'right',
                                    color: textMain,
                                    fontWeight: 600,
                                  }}
                                >
                                  {val.toFixed(2)}
                                </span>
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
          {totalLeagueMatches > 0 && (
            <div style={{ fontSize: 9, color: textMuted, marginTop: 4 }}>
              Season length: {totalLeagueMatches} matches
            </div>
          )}
        </div>
      )}

    </div>
  );
}
