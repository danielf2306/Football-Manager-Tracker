import * as React from 'react';
import type { RecentMatch } from '../lib/profileData';

/* ──────────────────────────────────────────────────────────────────────────
   ProfileBits — presentational atoms for the Player Profile dashboard: the
   gradient shirt badge, stat tiles, section/card headers, and the recent-match,
   season, transfer and milestone lists. All data-driven (no hardcoded player).
   ────────────────────────────────────────────────────────────────────── */

/** Stat accent colours from the design handoff. */
export const PC = { gold: '#e0a013', acc: '#3b6ff5', pos: '#1f9d6b', pink: '#d36a9a' } as const;

/** Rating → colour band (matches the reference's ratingCol). */
export const ratingCol = (r: number): string => (r >= 8 ? PC.pos : r >= 7.3 ? PC.acc : r >= 6.8 ? PC.gold : PC.pink);

export function ProfileShirtBadge({
  shirt,
  size = 54,
  radius = 14,
  fontSize = 22,
}: {
  shirt: number | string | null | undefined;
  size?: number;
  radius?: number;
  fontSize?: number;
}) {
  return (
    <div
      className="fmx-exp fmx-num grid place-items-center shrink-0"
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        fontSize,
        fontWeight: 800,
        background: 'linear-gradient(150deg,var(--accent),var(--accent-deep,#2a52d4))',
        color: '#fff',
      }}
    >
      {shirt != null && shirt !== '' ? shirt : '–'}
    </div>
  );
}

export function Card({ children, pad = 14, className, style }: { children: React.ReactNode; pad?: number; className?: string; style?: React.CSSProperties }) {
  return (
    <div className={'rounded-2xl border ' + (className ?? '')} style={{ background: 'var(--surface)', borderColor: 'var(--line-soft)', padding: pad, ...style }}>
      {children}
    </div>
  );
}

export function SecHead({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between" style={{ margin: '22px 2px 11px' }}>
      <span style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: '0.13em', textTransform: 'uppercase', color: 'var(--ink-3)' }}>{children}</span>
      {right}
    </div>
  );
}

export function CardLabel({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between" style={{ marginBottom: 10 }}>
      <span style={{ fontSize: 9.5, fontWeight: 800, letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--ink-3)' }}>{children}</span>
      {right}
    </div>
  );
}

export function StatBig({ label, value, color, sub }: { label: string; value: React.ReactNode; color?: string; sub?: string }) {
  return (
    <div className="text-center">
      <div className="fmx-exp fmx-num" style={{ fontSize: 26, fontWeight: 800, color: color || 'var(--ink)', lineHeight: 1 }}>{value}</div>
      <div style={{ fontSize: 9.5, fontWeight: 800, letterSpacing: '0.07em', textTransform: 'uppercase', color: 'var(--ink-3)', marginTop: 6 }}>{label}</div>
      {sub && <div className="fmx-num" style={{ fontSize: 10, color: 'var(--ink-4)', fontWeight: 600, marginTop: 2 }}>{sub}</div>}
    </div>
  );
}

export type StatItem = { label: string; value: React.ReactNode; color?: string };

export function StatHeroRow({ items }: { items: StatItem[] }) {
  return (
    <div className="grid" style={{ gridTemplateColumns: `repeat(${items.length},1fr)` }}>
      {items.map((s, i) => (
        <div key={s.label} style={{ borderLeft: i ? '1px solid var(--line-soft)' : 'none' }}>
          <StatBig label={s.label} value={s.value} color={s.color} />
        </div>
      ))}
    </div>
  );
}

function formatMatchDate(iso: string | null): string | null {
  if (!iso) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return null;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

export function RecentList({
  matches,
  onOpenMatch,
}: {
  matches: RecentMatch[];
  /** Fired when the user taps a row or the rating chip. Both zones point
   *  at the same MatchDetailSheet; the parent decides how to open it.
   *  Cross-save callers get the match's save_id in the second arg so
   *  they can jump into the right save before mounting the sheet. */
  onOpenMatch?: (matchId: number, saveId?: number | null) => void;
}) {
  return (
    <Card pad={0}>
      {matches.map((m, i) => {
        const resBg = m.result === 'W' ? 'var(--pos-soft)' : m.result === 'L' ? 'var(--neg-soft)' : 'var(--surface-3)';
        const resCol = m.result === 'W' ? 'var(--pos)' : m.result === 'L' ? 'var(--neg)' : 'var(--ink-2)';
        const dateLabel = formatMatchDate(m.match_date);
        const clickable = !!onOpenMatch;
        const openMatch = () => { if (onOpenMatch) onOpenMatch(m.match_id, m.save_id ?? null); };
        return (
          <div
            key={m.match_id ?? i}
            role={clickable ? 'button' : undefined}
            tabIndex={clickable ? 0 : undefined}
            onClick={clickable ? openMatch : undefined}
            onKeyDown={clickable ? (e) => { if (e.key === 'Enter') openMatch(); } : undefined}
            className={'flex items-center ' + (clickable ? 'fmx-press cursor-pointer touch-manipulation' : '')}
            style={{ gap: 11, padding: '11px 14px', borderTop: i ? '1px solid var(--line-soft)' : 'none' }}
          >
            <span className="grid place-items-center shrink-0" style={{ width: 26, height: 26, borderRadius: 8, fontSize: 11, fontWeight: 800, background: resBg, color: resCol }}>
              {m.result ?? '–'}
            </span>
            <div className="flex-1 min-w-0">
              <div className="truncate" style={{ fontWeight: 700, fontSize: 13 }}>
                {m.ha && <span style={{ color: 'var(--ink-4)', fontWeight: 700, fontSize: 10.5 }}>{m.ha} </span>}
                {m.opponent}
              </div>
              <div className="fmx-num" style={{ fontSize: 10.5, color: 'var(--ink-3)', fontWeight: 600 }}>
                {dateLabel ? <span style={{ color: 'var(--ink-4)' }}>{dateLabel}</span> : null}
                {dateLabel && (m.score || m.goals || m.assists) ? ' · ' : ''}
                {m.score ?? ''}{(m.goals || m.assists) ? (m.score ? ' · ' : '') : ''}{m.goals ? `${m.goals}G` : ''}{m.goals && m.assists ? ' ' : ''}{m.assists ? `${m.assists}A` : ''}
                {m.save_name && (
                  <span style={{ color: 'var(--ink-4)' }}>{' · '}{m.save_name}</span>
                )}
              </div>
            </div>
            {m.rating != null && (
              <span
                role={clickable ? 'button' : undefined}
                tabIndex={clickable ? 0 : undefined}
                onClick={clickable ? (e) => { e.stopPropagation(); openMatch(); } : undefined}
                onKeyDown={clickable ? (e) => { if (e.key === 'Enter') { e.stopPropagation(); openMatch(); } } : undefined}
                className={'fmx-exp fmx-num text-center ' + (clickable ? 'fmx-press cursor-pointer' : '')}
                style={{ minWidth: 42, padding: '4px 7px', borderRadius: 8, fontSize: 13, fontWeight: 800, background: `color-mix(in srgb, ${ratingCol(m.rating)} 15%, transparent)`, color: ratingCol(m.rating) }}
              >
                {m.rating.toFixed(1)}
              </span>
            )}
          </div>
        );
      })}
    </Card>
  );
}

export type SeasonRowItem = {
  name: string;
  apps: number;
  goals: number;
  assists: number;
  rating: number | null;
  /** Cross-save mode only: the save the row belongs to. */
  save?: { name: string; team: string | null } | null;
};

export function SeasonTable({ seasons }: { seasons: SeasonRowItem[] }) {
  const cols = '1.4fr 0.7fr 0.7fr 0.7fr 0.9fr';
  return (
    <Card pad={0}>
      <div className="grid" style={{ gridTemplateColumns: cols, padding: '9px 15px', borderBottom: '1px solid var(--line-soft)' }}>
        {['SEASON', 'APP', 'G', 'A', 'RTG'].map((h, i) => (
          <span key={h} style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: '0.05em', color: 'var(--ink-4)', textAlign: i >= 1 ? 'center' : 'left' }}>{h}</span>
        ))}
      </div>
      {seasons.map((s, i) => (
        <div key={s.name + i} className="grid fmx-num items-center" style={{ gridTemplateColumns: cols, padding: '11px 15px', fontSize: 13, fontWeight: 600, borderTop: i ? '1px solid var(--line-soft)' : 'none' }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.name}</div>
            {s.save && (
              <div style={{ fontSize: 10, color: 'var(--ink-3)', fontWeight: 700, marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {s.save.name}{s.save.team ? ` · ${s.save.team}` : ''}
              </div>
            )}
          </div>
          <span className="text-center" style={{ color: 'var(--ink-2)' }}>{s.apps}</span>
          <span className="text-center" style={{ color: PC.gold, fontWeight: 700 }}>{s.goals}</span>
          <span className="text-center" style={{ color: PC.acc, fontWeight: 700 }}>{s.assists}</span>
          <span className="fmx-exp text-center" style={{ fontWeight: 800, color: s.rating != null ? ratingCol(s.rating) : 'var(--ink-4)' }}>
            {s.rating != null ? s.rating.toFixed(2) : '–'}
          </span>
        </div>
      ))}
    </Card>
  );
}

export type CompetitionRowItem = {
  competition: string;
  apps: number;
  goals: number;
  assists: number;
  rating: number | null;
};

/** Per-competition rollup for a player profile — mirrors SeasonTable but
 *  keyed by competition and (optionally) tappable to jump into that
 *  competition's detail page. */
export function CompetitionTable({
  rows,
  onSelectCompetition,
}: {
  rows: CompetitionRowItem[];
  onSelectCompetition?: (competition: string) => void;
}) {
  const cols = '1.4fr 0.7fr 0.7fr 0.7fr 0.9fr';
  return (
    <Card pad={0}>
      <div className="grid" style={{ gridTemplateColumns: cols, padding: '9px 15px', borderBottom: '1px solid var(--line-soft)' }}>
        {['COMPETITION', 'APP', 'G', 'A', 'RTG'].map((h, i) => (
          <span key={h} style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: '0.05em', color: 'var(--ink-4)', textAlign: i >= 1 ? 'center' : 'left' }}>{h}</span>
        ))}
      </div>
      {rows.map((r, i) => {
        const tap = onSelectCompetition && r.competition !== 'Uncategorised'
          ? () => onSelectCompetition(r.competition)
          : undefined;
        const Tag: any = tap ? 'button' : 'div';
        return (
          <Tag
            key={r.competition + i}
            type={tap ? 'button' : undefined}
            onClick={tap}
            className="grid fmx-num items-center w-full"
            style={{
              gridTemplateColumns: cols,
              padding: '11px 15px',
              fontSize: 13,
              fontWeight: 600,
              borderTop: i ? '1px solid var(--line-soft)' : 'none',
              background: 'none',
              border: 'none',
              color: 'inherit',
              textAlign: 'left',
              cursor: tap ? 'pointer' : 'default',
              font: 'inherit',
              minWidth: 0,
            }}
          >
            <span style={{ fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {r.competition}
            </span>
            <span className="text-center" style={{ color: 'var(--ink-2)' }}>{r.apps}</span>
            <span className="text-center" style={{ color: PC.gold, fontWeight: 700 }}>{r.goals}</span>
            <span className="text-center" style={{ color: PC.acc, fontWeight: 700 }}>{r.assists}</span>
            <span className="fmx-exp text-center" style={{ fontWeight: 800, color: r.rating != null ? ratingCol(r.rating) : 'var(--ink-4)' }}>
              {r.rating != null ? r.rating.toFixed(2) : '–'}
            </span>
          </Tag>
        );
      })}
    </Card>
  );
}

export type TransferItem = {
  season: string | null;
  type: string;
  club: string | null;
  fee: string | null;
  /** Cross-save mode only — labelled at the bottom of the row so the
   *  transfer's provenance is obvious. */
  save_name?: string | null;
};
const ARRIVAL = new Set(['Bought', 'Free', 'Loan', 'Youth', 'Returned']);

export function ProfileTransfers({ transfers }: { transfers: TransferItem[] }) {
  return (
    <Card pad={0}>
      {transfers.map((t, i) => {
        const arrival = ARRIVAL.has(t.type);
        return (
          <div key={i} className="flex flex-col" style={{ padding: '11px 14px', borderTop: i ? '1px solid var(--line-soft)' : 'none', gap: 4 }}>
            <div className="flex items-center" style={{ gap: 10 }}>
              <span style={{ fontSize: 9, fontWeight: 800, letterSpacing: '0.05em', textTransform: 'uppercase', padding: '3px 7px', borderRadius: 6, flex: 'none', background: arrival ? 'var(--pos-soft)' : 'var(--neg-soft)', color: arrival ? 'var(--pos)' : 'var(--neg)' }}>
                {t.type}
              </span>
              <span className="flex-1 min-w-0 truncate" style={{ fontSize: 13, fontWeight: 700, color: 'var(--ink-2)' }}>{t.club || '—'}</span>
              {t.fee && <span className="fmx-num" style={{ fontSize: 12, color: 'var(--ink-3)', fontWeight: 700 }}>{t.fee}</span>}
              {t.season && <span className="fmx-num text-right" style={{ fontSize: 11, color: 'var(--ink-4)', fontWeight: 600, width: 48 }}>{t.season}</span>}
            </div>
            {t.save_name && (
              <div style={{ fontSize: 10, color: 'var(--ink-3)', fontWeight: 700, paddingLeft: 44 }}>
                In save · {t.save_name}
              </div>
            )}
          </div>
        );
      })}
    </Card>
  );
}

export type MilestoneItem = { title: string; sub: string | null; icon: React.ReactNode };

export function ProfileMilestones({ items }: { items: MilestoneItem[] }) {
  return (
    <Card pad={0}>
      {items.map((mi, i) => (
        <div key={i} className="flex items-center" style={{ gap: 13, padding: '12px 15px', borderTop: i ? '1px solid var(--line-soft)' : 'none' }}>
          <div className="grid place-items-center shrink-0" style={{ width: 32, height: 32, borderRadius: 10, background: 'var(--accent-soft)', color: 'var(--accent-strong, var(--accent))' }}>{mi.icon}</div>
          <div className="flex-1 min-w-0">
            <div style={{ fontWeight: 700, fontSize: 13.5 }}>{mi.title}</div>
            {mi.sub && <div className="fmx-num" style={{ fontSize: 11, color: 'var(--ink-3)', fontWeight: 600 }}>{mi.sub}</div>}
          </div>
        </div>
      ))}
    </Card>
  );
}
