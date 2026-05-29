/* ──────────────────────────────────────────────────────────────────────────
   SeasonStandings — league-table render with per-league colour palette.

   Adapted from the reference design component; stripped of season navigator
   and sample data (the parent owns season selection and supplies rows). When
   `onRowClick` is provided the parent handles row-detail UI; otherwise the
   internal `TeamRowModal` opens.

   Palette resolution: see `src/leagueThemes.ts`.
   ────────────────────────────────────────────────────────────────────── */

import React, { useEffect, useMemo, useState } from 'react';
import { Trophy, ArrowUp, ArrowDown, Minus, X } from 'lucide-react';
import {
  QUAL,
  rgba,
  readableOn,
  resolvePalette,
  type QualKey,
} from '../leagueThemes';

export type StandingsRow = {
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
  qual: QualKey | null;
  isUser?: boolean;
  form?: Array<'W' | 'D' | 'L'>;
  trend?: 'up' | 'down' | 'flat';
  points_deduction?: number;
  deduction_reason?: string | null;
};

export type SeasonStandingsProps = {
  leagueName: string;
  clubName?: string | null;
  clubColor?: string | null;
  rows: StandingsRow[];
  isDark?: boolean;
  onRowClick?: (row: StandingsRow) => void;
};

/* ── Responsive (compact <700px) hook ──────────────────────────────────── */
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

/* ── Form pip ─────────────────────────────────────────────────────────── */
type Indicators = ReturnType<typeof resolvePalette>['indicators'];

type FormPipProps = { r: 'W' | 'D' | 'L'; indicators: Indicators };
const FormPip: React.FC<FormPipProps> = ({ r, indicators }) => {
  const color =
    r === 'W' ? indicators.form_win : r === 'D' ? indicators.form_draw : indicators.form_loss;
  return (
    <span
      title={r === 'W' ? 'Win' : r === 'D' ? 'Draw' : 'Loss'}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: 16,
        height: 16,
        marginRight: 2,
        borderRadius: 4,
        background: color,
        color: readableOn(color),
        fontSize: 9,
        fontWeight: 700,
        lineHeight: '16px',
      }}
    >
      {r}
    </span>
  );
};

/* ── Trend icon ───────────────────────────────────────────────────────── */
type TrendIconProps = { t: 'up' | 'down' | 'flat'; indicators: Indicators };
const TrendIcon: React.FC<TrendIconProps> = ({ t, indicators }) => {
  if (t === 'up') return <ArrowUp size={14} color={indicators.trend_up} />;
  if (t === 'down') return <ArrowDown size={14} color={indicators.trend_down} />;
  return <Minus size={14} color={indicators.trend_flat} />;
};

/* ── Internal team-detail modal ───────────────────────────────────────── */
function TeamRowModal({
  row,
  resolved,
  isDark,
  onClose,
}: {
  row: StandingsRow;
  resolved: ReturnType<typeof resolvePalette>;
  isDark: boolean;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const { palette } = resolved;
  const bg = isDark ? '#0F1014' : '#FFFFFF';
  const textMain = isDark ? palette.text_main_dark : palette.text_main_light;
  const textMuted = isDark ? palette.text_muted_dark : palette.text_muted_light;
  const border = palette.border;
  const headerBg = isDark ? palette.header_bg_dark : palette.header_bg_light;
  const headerText = readableOn(headerBg);
  const qualState = row.qual ? QUAL[row.qual] : null;

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.55)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 9999,
        padding: 16,
      }}
    >
      <div
        onClick={e => e.stopPropagation()}
        style={{
          background: bg,
          color: textMain,
          width: 'min(440px, 100%)',
          borderRadius: 14,
          border: `1px solid ${border}`,
          boxShadow: '0 24px 60px rgba(0,0,0,0.5)',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            background: headerBg,
            color: headerText,
            padding: '14px 18px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            borderBottom: `1px solid ${border}`,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ fontSize: 12, opacity: 0.75 }}>#{row.position}</span>
            <span style={{ fontSize: 16, fontWeight: 700 }}>{row.team_name}</span>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            style={{
              background: 'transparent',
              border: 'none',
              color: headerText,
              cursor: 'pointer',
              padding: 4,
              display: 'flex',
            }}
          >
            <X size={16} />
          </button>
        </div>
        <div style={{ padding: 18 }}>
          {qualState && (
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                padding: '4px 10px',
                borderRadius: 999,
                background: rgba(qualState.color, 0.18),
                color: qualState.color,
                fontSize: 11,
                fontWeight: 600,
                marginBottom: 12,
              }}
            >
              {qualState.icon === 'trophy' && <Trophy size={12} />}
              {qualState.label}
            </div>
          )}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(3, 1fr)',
              gap: 10,
            }}
          >
            {[
              { k: 'Played', v: row.matches_played },
              { k: 'Points', v: row.points },
              { k: 'GD', v: row.goal_difference > 0 ? `+${row.goal_difference}` : row.goal_difference },
              { k: 'Wins', v: row.wins },
              { k: 'Draws', v: row.draws },
              { k: 'Losses', v: row.losses },
              { k: 'Goals For', v: row.goals_for },
              { k: 'Goals Against', v: row.goals_against },
              { k: 'Form', v: row.form && row.form.length > 0 ? row.form.join(' ') : '—' },
            ].map(stat => (
              <div
                key={stat.k}
                style={{
                  background: isDark ? palette.row_alt_dark : palette.row_alt_light,
                  border: `1px solid ${border}`,
                  borderRadius: 8,
                  padding: '8px 10px',
                }}
              >
                <div style={{ fontSize: 10, color: textMuted, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                  {stat.k}
                </div>
                <div style={{ fontSize: 14, fontWeight: 700, color: textMain }}>{stat.v}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ── Main component ───────────────────────────────────────────────────── */
export default function SeasonStandings({
  leagueName,
  clubName,
  clubColor,
  rows,
  isDark = true,
  onRowClick,
}: SeasonStandingsProps) {
  const compact = useIsCompact();
  const resolved = useMemo(() => resolvePalette(leagueName, clubColor), [leagueName, clubColor]);
  const { palette, indicators, source } = resolved;
  const [openRow, setOpenRow] = useState<StandingsRow | null>(null);

  const headerBg = isDark ? palette.header_bg_dark : palette.header_bg_light;
  const headerText = readableOn(headerBg);
  const textMain = isDark ? palette.text_main_dark : palette.text_main_light;
  const textMuted = isDark ? palette.text_muted_dark : palette.text_muted_light;
  const rowAlt = isDark ? palette.row_alt_dark : palette.row_alt_light;
  const border = palette.border;
  const userRowBg = rgba(palette.primary, 0.18);
  const containerBg = isDark ? '#0F1014' : '#FFFFFF';

  // Filter the legend to qualification keys actually present in the rows.
  const presentQuals = useMemo(() => {
    const seen = new Set<QualKey>();
    rows.forEach(r => {
      if (r.qual) seen.add(r.qual);
    });
    // Preserve canonical ordering from the QUAL registry
    return (Object.keys(QUAL) as QualKey[]).filter(k => seen.has(k));
  }, [rows]);

  const handleRowClick = (row: StandingsRow) => {
    if (onRowClick) {
      onRowClick(row);
    } else {
      setOpenRow(row);
    }
  };

  const cellPadH = compact ? 4 : 8;
  const cellPadV = 8;

  return (
    <div
      style={{
        background: containerBg,
        color: textMain,
        border: `1px solid ${border}`,
        borderRadius: 12,
        overflow: 'hidden',
      }}
    >
      {/* Header */}
      <div
        style={{
          background: headerBg,
          color: headerText,
          padding: compact ? '10px 12px' : '14px 18px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Trophy size={compact ? 16 : 18} color={palette.secondary} />
          <div>
            <div style={{ fontSize: compact ? 13 : 15, fontWeight: 700, lineHeight: 1.1 }}>
              {leagueName}
            </div>
            <div style={{ fontSize: 10, opacity: 0.75, marginTop: 2 }}>
              {clubName ? `${clubName} · ` : ''}Standings
              {source === 'club' ? ' (club colours)' : ''}
            </div>
          </div>
        </div>
      </div>

      {/* Table */}
      <div style={{ overflowX: 'auto' }}>
        <table
          style={{
            width: '100%',
            borderCollapse: 'collapse',
            fontSize: compact ? 11 : 12,
          }}
        >
          <thead>
            <tr
              style={{
                background: rgba(palette.primary, isDark ? 0.18 : 0.08),
                color: textMuted,
                textTransform: 'uppercase',
                fontSize: 10,
                letterSpacing: 0.6,
              }}
            >
              <th style={{ textAlign: 'left', padding: `${cellPadV}px ${cellPadH}px`, paddingLeft: 12 }}>Pos</th>
              <th style={{ textAlign: 'left', padding: `${cellPadV}px ${cellPadH}px` }}>Club</th>
              <th style={{ textAlign: 'center', padding: `${cellPadV}px ${cellPadH}px` }}>P</th>
              {!compact && <th style={{ textAlign: 'center', padding: `${cellPadV}px ${cellPadH}px` }}>W</th>}
              {!compact && <th style={{ textAlign: 'center', padding: `${cellPadV}px ${cellPadH}px` }}>D</th>}
              {!compact && <th style={{ textAlign: 'center', padding: `${cellPadV}px ${cellPadH}px` }}>L</th>}
              {compact && <th style={{ textAlign: 'center', padding: `${cellPadV}px ${cellPadH}px` }}>W-D-L</th>}
              {!compact && <th style={{ textAlign: 'center', padding: `${cellPadV}px ${cellPadH}px` }}>GF</th>}
              {compact && <th style={{ textAlign: 'center', padding: `${cellPadV}px ${cellPadH}px` }}>F:A</th>}
              <th style={{ textAlign: 'center', padding: `${cellPadV}px ${cellPadH}px` }}>GD</th>
              {!compact && <th style={{ textAlign: 'center', padding: `${cellPadV}px ${cellPadH}px` }}>Form</th>}
              <th style={{ textAlign: 'right', padding: `${cellPadV}px ${cellPadH}px`, paddingRight: 12 }}>Pts</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, idx) => {
              const qualState = row.qual ? QUAL[row.qual] : null;
              const stripeColor = qualState?.color ?? 'transparent';
              const isUser = !!row.isUser;
              const baseBg = idx % 2 === 0 ? 'transparent' : rowAlt;
              const rowBg = isUser ? userRowBg : baseBg;
              const gdColor =
                row.goal_difference > 0
                  ? indicators.gd_positive
                  : row.goal_difference < 0
                  ? indicators.gd_negative
                  : textMuted;
              const trendKey: 'up' | 'down' | 'flat' = row.trend ?? 'flat';

              return (
                <tr
                  key={`${row.position}-${row.team_name}`}
                  onClick={() => handleRowClick(row)}
                  style={{
                    background: rowBg,
                    borderTop: `1px solid ${border}`,
                    cursor: 'pointer',
                    borderLeft: isUser ? `2px solid ${palette.primary}` : '2px solid transparent',
                    color: textMain,
                  }}
                >
                  <td
                    style={{
                      padding: `${cellPadV}px ${cellPadH}px`,
                      paddingLeft: 12,
                      position: 'relative',
                      fontWeight: 700,
                    }}
                  >
                    <span
                      title={qualState?.label}
                      style={{
                        position: 'absolute',
                        left: 0,
                        top: 4,
                        bottom: 4,
                        width: 3,
                        background: stripeColor,
                        borderRadius: 2,
                      }}
                    />
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      {row.position}
                      {qualState?.icon === 'trophy' && (
                        <Trophy size={11} color={qualState.color} aria-label={qualState.label} />
                      )}
                    </span>
                  </td>
                  <td style={{ padding: `${cellPadV}px ${cellPadH}px`, fontWeight: isUser ? 700 : 500 }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <TrendIcon t={trendKey} indicators={indicators} />
                      <span>{row.team_name}</span>
                    </span>
                  </td>
                  <td style={{ padding: `${cellPadV}px ${cellPadH}px`, textAlign: 'center', color: textMuted }}>
                    {row.matches_played}
                  </td>
                  {!compact && (
                    <td style={{ padding: `${cellPadV}px ${cellPadH}px`, textAlign: 'center', color: textMuted }}>
                      {row.wins}
                    </td>
                  )}
                  {!compact && (
                    <td style={{ padding: `${cellPadV}px ${cellPadH}px`, textAlign: 'center', color: textMuted }}>
                      {row.draws}
                    </td>
                  )}
                  {!compact && (
                    <td style={{ padding: `${cellPadV}px ${cellPadH}px`, textAlign: 'center', color: textMuted }}>
                      {row.losses}
                    </td>
                  )}
                  {compact && (
                    <td style={{ padding: `${cellPadV}px ${cellPadH}px`, textAlign: 'center', color: textMuted, fontSize: 11, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                      {row.wins}-{row.draws}-{row.losses}
                    </td>
                  )}
                  {!compact && (
                    <td style={{ padding: `${cellPadV}px ${cellPadH}px`, textAlign: 'center', color: textMuted }}>
                      {row.goals_for}
                    </td>
                  )}
                  {compact && (
                    <td style={{ padding: `${cellPadV}px ${cellPadH}px`, textAlign: 'center', color: textMuted, fontSize: 11, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                      {row.goals_for}:{row.goals_against}
                    </td>
                  )}
                  <td
                    style={{
                      padding: `${cellPadV}px ${cellPadH}px`,
                      textAlign: 'center',
                      color: gdColor,
                      fontWeight: 600,
                    }}
                  >
                    {row.goal_difference > 0 ? `+${row.goal_difference}` : row.goal_difference}
                  </td>
                  {!compact && (
                    <td style={{ padding: `${cellPadV}px ${cellPadH}px`, textAlign: 'center' }}>
                      {row.form && row.form.length > 0 ? (
                        <span style={{ display: 'inline-flex' }}>
                          {row.form.map((r, i) => (
                            <FormPip key={i} r={r} indicators={indicators} />
                          ))}
                        </span>
                      ) : null}
                    </td>
                  )}
                  <td
                    style={{
                      padding: `${cellPadV}px ${cellPadH}px`,
                      paddingRight: 12,
                      textAlign: 'right',
                      fontWeight: 800,
                      color: textMain,
                    }}
                  >
                    {row.points}
                    {row.points_deduction && row.points_deduction > 0 ? (
                      <span
                        title={row.deduction_reason || 'Points deducted'}
                        style={{
                          marginLeft: 4,
                          fontSize: 10,
                          fontWeight: 700,
                          color: indicators.gd_negative,
                          cursor: row.deduction_reason ? 'help' : 'default',
                          verticalAlign: 'super',
                        }}
                      >
                        (-{row.points_deduction})
                      </span>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Legend */}
      {presentQuals.length > 0 && (
        <div
          style={{
            padding: '10px 14px',
            borderTop: `1px solid ${border}`,
            display: 'flex',
            flexWrap: 'wrap',
            gap: 10,
            background: isDark ? rgba(palette.primary, 0.08) : rgba(palette.primary, 0.04),
          }}
        >
          {presentQuals.map(k => {
            const q = QUAL[k];
            return (
              <span
                key={k}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  fontSize: 10,
                  color: textMuted,
                }}
              >
                <span
                  style={{
                    display: 'inline-block',
                    width: 10,
                    height: 10,
                    borderRadius: 3,
                    background: q.color,
                  }}
                />
                {q.label}
              </span>
            );
          })}
        </div>
      )}

      {/* Internal modal (only when no onRowClick handler) */}
      {!onRowClick && openRow && (
        <TeamRowModal row={openRow} resolved={resolved} isDark={isDark} onClose={() => setOpenRow(null)} />
      )}
    </div>
  );
}
