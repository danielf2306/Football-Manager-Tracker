import * as React from 'react';
import { Sheet } from '@/src/components/ui/Sheet';
import { useOpenStadium } from '../hooks/PlayerNav';
import { useFetch } from '../hooks/useFetch';
import type { FullMatch } from './MatchDetailSheet';
import { clubBrandColors } from '../lib/clubColor';
import {
  getOverrideFor,
  upsertOverride,
  removeOverride,
  useOverrideVersion,
} from '../lib/clubColorOverrides';
import { parseColorInput, readableForeground } from '../lib/colorNames';
import { useToast } from '../hooks/ToastProvider';
import { RivalToggleButton } from '../components/RivalToggleButton';
import { ClubCrest } from '../components/ClubCrest';
import { WdlBar } from '../components/WdlBar';
import { RealWorldPanel, type RealWorld, type Rec } from '../components/RealWorldPanel';
import { StadiumSuggestInput } from '../components/StadiumSuggestInput';
import {
  getClubShortNameOverride,
  getClubLogoOverride,
  getClubDisplayNameOverride,
  upsertShortName,
  removeShortName,
  upsertLogo,
  removeLogo,
  upsertDisplayName,
  removeDisplayName,
  useMetaVersion,
  clubDisplayName,
} from '../lib/clubMetaOverrides';
import { POSITIONS } from './EditPlayerSheet';
import { playerDisplayName } from '../lib/playerDisplay';
import { downscaleImage } from '../lib/imageDownscale';
import { usePreferences } from '../hooks/PreferencesProvider';
import { Palette, Type, AlignLeft, Shield, Home, Building2, Users, PenLine, ChevronDown, ChevronRight } from 'lucide-react';
import '../styles/sheets.css';
import '../styles/home.css';

/* ──────────────────────────────────────────────────────────────────────────
   TeamProfileSheet — head-to-head vs one opponent, in the Broadcast blue
   record-hero layout: aggregate W/D/L + GF–GA KPIs, recent form, stadium /
   manager splits, and every meeting. Same props + the same H2H fetch.
   ────────────────────────────────────────────────────────────────────── */

type H2HMatch = {
  id: number;
  opponent: string;
  competition: string;
  goals_for: number;
  goals_against: number;
  match_date: string | null;
  venue: 'home' | 'away' | 'neutral';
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

export type TeamProfileSheetProps = {
  teamName: string | null;
  matches: FullMatch[];
  clubName: string | null;
  saveId?: number;
  onClose: () => void;
  onSelectMatch?: (matchId: number) => void;
};

export function TeamProfileSheet({
  teamName,
  matches,
  clubName,
  saveId,
  onClose,
  onSelectMatch,
}: TeamProfileSheetProps) {
  const open = teamName !== null;
  const vs = React.useMemo(
    () => (teamName ? matches.filter((m) => m.opponent === teamName) : []),
    [matches, teamName],
  );
  const isSelf = !!(clubName && teamName && clubName === teamName);

  const url =
    open && teamName && clubName && !isSelf
      ? `/api/teams/${encodeURIComponent(clubName)}/opponents/${encodeURIComponent(teamName)}${saveId ? `?saveId=${saveId}` : ''}`
      : null;
  const { data: h2h } = useFetch<H2HResponse>(url, { persistKey: url ?? undefined });

  return (
    <Sheet open={open} onClose={onClose} desktopWidth={460} ariaLabel="Team profile">
      {teamName && (
        <Body teamName={teamName} clubName={clubName ?? null} matches={vs} isSelf={isSelf} saveId={saveId} h2h={h2h ?? null} onClose={onClose} onSelectMatch={onSelectMatch} onColourSaved={onClose} />
      )}
    </Sheet>
  );
}

function Body({
  teamName,
  clubName,
  matches,
  isSelf,
  saveId,
  h2h,
  onClose,
  onSelectMatch,
  onColourSaved,
}: {
  teamName: string;
  /** The club you manage — whose real-world record against them shows. */
  clubName: string | null;
  matches: FullMatch[];
  isSelf: boolean;
  saveId?: number;
  h2h: H2HResponse | null;
  onClose: () => void;
  onSelectMatch?: (matchId: number) => void;
  onColourSaved?: () => void;
}) {
  const summary = React.useMemo(() => summarize(matches), [matches]);
  const realUrl = clubName && !isSelf
    ? `/api/real-h2h/for?team=${encodeURIComponent(clubName)}&opponent=${encodeURIComponent(teamName)}`
    : null;
  const { data: real, refetch: refetchReal } = useFetch<{ realWorld: RealWorld; allSavesRecord: Rec | null }>(realUrl);
  const allTime = h2h?.record ?? null;
  const allTimeMatches = h2h?.matches ?? [];

  const projectedMatches = allTimeMatches.length > 0 ? allTimeMatches : matches;
  const useAllTime = !!(allTime && allTime.totalMatches > matches.length);
  const primary = useAllTime
    ? { w: allTime!.wins, d: allTime!.draws, l: allTime!.losses, gf: allTime!.goalsFor, ga: allTime!.goalsAgainst, total: allTime!.totalMatches }
    : { w: summary.wins, d: summary.draws, l: summary.losses, gf: summary.goals_for, ga: summary.goals_against, total: matches.length };

  const stadiumSplits = aggregate(projectedMatches, (m) => m.stadium ?? null);
  const managerSplits = aggregate(projectedMatches, (m) => m.opponent_manager ?? null);

  const lastFive = [...projectedMatches]
    .sort((a, b) => (b.match_date ?? '').localeCompare(a.match_date ?? ''))
    .slice(0, 5)
    .map((m) => (m.goals_for > m.goals_against ? 'w' : m.goals_for === m.goals_against ? 'd' : 'l'))
    .reverse();

  const empty = matches.length === 0 && allTimeMatches.length === 0;
  const { legacy } = usePreferences();
  useMetaVersion();
  // Where they usually host us — the most common ground of our away games.
  const theirGround = aggregate(projectedMatches.filter((m) => m.venue === 'away'), (m) => m.stadium ?? null)[0]?.label ?? null;

  // Paint the profile hero with the opponent's actual colour so the
  // sheet itself reflects any override the user just saved (the shared
  // .rhero.blue class is fixed navy and misses that change).
  const clubColours = clubBrandColors(teamName);
  const heroPrimary = clubColours?.primary ?? '#2C3E70';
  const heroSecondary = clubColours?.secondary ?? readableForeground(heroPrimary);
  const heroInk = readableForeground(heroPrimary);
  const heroBg = `linear-gradient(135deg, ${heroPrimary} 0%, color-mix(in srgb, ${heroPrimary} 70%, ${heroSecondary} 30%) 100%)`;

  return (
    <div className="bcast">
      <div
        className="rhero"
        style={{
          background: heroBg,
          color: heroInk,
          position: 'relative',
          display: 'flex',
          alignItems: 'center',
          gap: 14,
          padding: '18px 20px 20px',
        }}
      >
        <button
          type="button"
          className="bc-x"
          style={{ position: 'absolute', top: 12, right: 12, color: heroInk }}
          onClick={onClose}
          aria-label="Close"
        >
          ✕
        </button>
        {!legacy ? (
          <ClubCrest name={teamName} size={60} radius={16} fontSize={17} style={{ boxShadow: 'inset 0 0 0 1px rgba(255,255,255,.2), 0 8px 18px rgba(0,0,0,.35)' }} />
        ) : (
        <div
          className="emblem"
          aria-hidden
          style={{
            background: `linear-gradient(135deg, ${heroSecondary}, ${heroPrimary})`,
            color: readableForeground(heroSecondary),
            boxShadow: 'inset 0 0 0 1px rgba(255,255,255,.15), 0 6px 14px rgba(0,0,0,.35)',
          }}
        >
          ⚔️
        </div>
        )}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="rt" style={{ color: heroInk }}>vs {teamName}</div>
          <div className="rs" style={{ color: heroInk, opacity: 0.85 }}>
            {isSelf ? 'This is your club' : `${primary.total} ${primary.total === 1 ? 'meeting' : 'meetings'}`}
            {!legacy && !isSelf && theirGround ? ` · ${theirGround}` : ''}
          </div>
          {!isSelf && (
            <div style={{ marginTop: 8 }}>
              <RivalToggleButton saveId={saveId} clubName={teamName} tone={heroInk} />
            </div>
          )}
        </div>
      </div>

      {clubName && !isSelf && real && (
        <RealWorldPanel
          real={real.realWorld ?? null}
          fm={real.allSavesRecord ?? null}
          ourTeam={clubName}
          opponent={teamName}
          onSaved={refetchReal}
        />
      )}

      {empty ? (
        <>
          <div className="hint" style={{ textAlign: 'center', padding: 18 }}>
            {isSelf ? 'No matches against yourself — pick another club from the table.' : `No matches against ${teamName} recorded yet.`}
          </div>
          {/* Team customisation panels — colour, display name, short name
              and the crest / logo — don't require any match history to be
              useful. A user who tapped a UEFA table opponent they haven't
              played yet still wants to attach a logo so the row looks
              right. Previously these were tucked under the "has matches"
              branch and silently disappeared for every unmet opponent. */}
          {!isSelf && (
            <>
              <ColorEditorPanel teamName={teamName} onSaved={onColourSaved} />
              <ShortNamePanel teamName={teamName} />
              <DisplayNamePanel teamName={teamName} />
              <LogoPanel teamName={teamName} />
            </>
          )}
        </>
      ) : !legacy ? (
        <div className="tp-b">
          <section>
            <h3 className="tp-h">{useAllTime ? 'All-time record' : 'Record'} <span className="opt">· in FM</span></h3>
            <div className="kpis four">
              <div className="kpi"><div className="v pos">{primary.w}</div><div className="l">W</div></div>
              <div className="kpi"><div className="v">{primary.d}</div><div className="l">D</div></div>
              <div className="kpi"><div className="v neg">{primary.l}</div><div className="l">L</div></div>
              <div className="kpi"><div className="v">{primary.gf}–{primary.ga}</div><div className="l">GF–GA</div></div>
            </div>
            <WdlBar w={primary.w} d={primary.d} l={primary.l} />
          </section>

          {useAllTime && matches.length > 0 && (
            <section>
              <h3 className="tp-h">This season <span className="opt">· {matches.length}</span></h3>
              <div className="kpis four tp-small">
                <div className="kpi"><div className="v pos">{summary.wins}</div><div className="l">W</div></div>
                <div className="kpi"><div className="v">{summary.draws}</div><div className="l">D</div></div>
                <div className="kpi"><div className="v neg">{summary.losses}</div><div className="l">L</div></div>
                <div className="kpi"><div className="v">{summary.goals_for}–{summary.goals_against}</div><div className="l">GF–GA</div></div>
              </div>
            </section>
          )}

          {lastFive.length > 0 && (
            <section>
              <h3 className="tp-h">Form <span className="opt">· last {lastFive.length}</span></h3>
              <div className="row" style={{ gap: 6 }}>
                {lastFive.map((r, i) => (
                  <span key={i} className={`score-pill ${r}`} style={{ minWidth: 40 }}>{r.toUpperCase()}</span>
                ))}
              </div>
            </section>
          )}

          {stadiumSplits.length > 0 && (
            <section>
              <h3 className="tp-h">Stadium splits</h3>
              <div className="tp-box">{stadiumSplits.map((s) => <SplitRow key={s.label} row={s} openStadium toned />)}</div>
            </section>
          )}

          {managerSplits.length > 0 && (
            <section>
              <h3 className="tp-h">Manager splits</h3>
              <div className="tp-box">{managerSplits.map((s) => <SplitRow key={s.label} row={s} />)}</div>
            </section>
          )}

          <section>
            <h3 className="tp-h">Every meeting <span className="opt">· {projectedMatches.length}</span></h3>
            <div className="tp-box">
              <MeetingRows matches={projectedMatches} onSelectMatch={onSelectMatch} />
            </div>
          </section>

          <section>
            <h3 className="tp-h">Club settings</h3>
            <ClubSettings teamName={teamName} theirGround={theirGround} onSaved={onColourSaved} />
          </section>
        </div>
      ) : (
        <>
          <div className="kpis four">
            <div className="kpi"><div className="v pos">{primary.w}</div><div className="l">W</div></div>
            <div className="kpi"><div className="v">{primary.d}</div><div className="l">D</div></div>
            <div className="kpi"><div className="v neg">{primary.l}</div><div className="l">L</div></div>
            <div className="kpi"><div className="v">{primary.gf}–{primary.ga}</div><div className="l">GF–GA</div></div>
          </div>

          {useAllTime && matches.length > 0 && (
            <div className="grp">
              <span className="gl">This season <span className="opt">· {matches.length}</span></span>
              <div className="kpis four">
                <div className="kpi"><div className="v pos">{summary.wins}</div><div className="l">W</div></div>
                <div className="kpi"><div className="v">{summary.draws}</div><div className="l">D</div></div>
                <div className="kpi"><div className="v neg">{summary.losses}</div><div className="l">L</div></div>
                <div className="kpi"><div className="v">{summary.goals_for}–{summary.goals_against}</div><div className="l">GF–GA</div></div>
              </div>
            </div>
          )}

          {lastFive.length > 0 && (
            <div className="grp">
              <span className="gl">Form <span className="opt">· last {lastFive.length}</span></span>
              <div className="row" style={{ gap: 6 }}>
                {lastFive.map((r, i) => (
                  <span key={i} className={`score-pill ${r}`}>{r.toUpperCase()}</span>
                ))}
              </div>
            </div>
          )}

          {stadiumSplits.length > 0 && (
            <div className="panel">
              <div className="ph"><span className="pt">Stadium splits</span></div>
              {stadiumSplits.map((s) => <SplitRow key={s.label} row={s} openStadium />)}
            </div>
          )}

          {managerSplits.length > 0 && (
            <div className="panel">
              <div className="ph"><span className="pt">Manager splits</span></div>
              {managerSplits.map((s) => <SplitRow key={s.label} row={s} />)}
            </div>
          )}

          <ColorEditorPanel teamName={teamName} onSaved={onColourSaved} />
          <ShortNamePanel teamName={teamName} />
          <DisplayNamePanel teamName={teamName} />
          <LogoPanel teamName={teamName} />
          <HomeStadiumPanel teamName={teamName} onSaved={onColourSaved} />
          <AlternateStadiumsPanel teamName={teamName} />
          <OppositionSquadPanel teamName={teamName} />
          <RenameTeamPanel teamName={teamName} onRenamed={onColourSaved ? () => onColourSaved() : () => {}} />

          <div className="panel">
            <div className="ph"><span className="pt">Every meeting<span className="ct">{projectedMatches.length}</span></span></div>
            {[...projectedMatches]
              .sort((a, b) => {
                const ad = a.match_date ?? '';
                const bd = b.match_date ?? '';
                if (ad === bd) return (b.id ?? 0) - (a.id ?? 0);
                return bd.localeCompare(ad);
              })
              .slice(0, 50)
              .map((m) => {
                const result = m.goals_for > m.goals_against ? 'w' : m.goals_for === m.goals_against ? 'd' : 'l';
                const tap = onSelectMatch && m.id != null ? () => onSelectMatch(m.id!) : undefined;
                const Tag: any = tap ? 'button' : 'div';
                return (
                  <Tag key={m.id ?? `${m.match_date}-${m.competition}-${m.goals_for}`} type={tap ? 'button' : undefined} className="rrow" onClick={tap}>
                    <div className="rmain">
                      <div className="a">{m.venue === 'home' ? 'Home' : m.venue === 'neutral' ? 'Neutral' : 'Away'} · {m.competition}</div>
                      <div className="b">{[(m as any).season_name, m.match_date ? formatDate(m.match_date) : null].filter(Boolean).join(' · ')}</div>
                    </div>
                    <span className={`score-pill ${result}`}>{m.goals_for}–{m.goals_against}</span>
                  </Tag>
                );
              })}
            {projectedMatches.length > 50 && (
              <div className="hint" style={{ padding: '10px 13px', borderTop: '1px solid var(--line-soft)', textAlign: 'center' }}>
                + {projectedMatches.length - 50} earlier
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function SplitRow({
  row,
  openStadium: asStadium,
  toned,
}: {
  row: { label: string; played: number; wins: number; draws: number; losses: number; gf: number; ga: number; winRate: number };
  /** When set, the row's label is a ground and taps through to its page. */
  openStadium?: boolean;
  /** Broadcast: colour the win rate (≥60% pos, <40% neg). */
  toned?: boolean;
  key?: React.Key;
}) {
  const open = useOpenStadium();
  const tap = asStadium && open ? () => open(row.label) : undefined;
  const Tag: any = tap ? 'button' : 'div';
  return (
    <Tag type={tap ? 'button' : undefined} className="rrow" onClick={tap}>
      <div className="rmain">
        <div className="a">{row.label}</div>
        <div className="b">{row.played}P · {row.wins}W {row.draws}D {row.losses}L · {row.gf}–{row.ga}</div>
      </div>
      <span className="rval" style={toned ? { color: row.winRate >= 60 ? 'var(--pos)' : row.winRate < 40 ? 'var(--neg)' : undefined } : undefined}>{row.winRate.toFixed(0)}%</span>
      {tap && toned && <ChevronRight size={14} color="var(--ink-4)" aria-hidden />}
    </Tag>
  );
}

/** Every meeting, newest first, capped at 50 (Broadcast list). */
function MeetingRows({ matches, onSelectMatch }: { matches: H2HMatch[] | FullMatch[]; onSelectMatch?: (id: number) => void }) {
  const list = [...(matches as any[])].sort((a, b) => {
    const ad = a.match_date ?? '';
    const bd = b.match_date ?? '';
    if (ad === bd) return (b.id ?? 0) - (a.id ?? 0);
    return bd.localeCompare(ad);
  });
  return (
    <>
      {list.slice(0, 50).map((m) => {
        const result = m.goals_for > m.goals_against ? 'w' : m.goals_for === m.goals_against ? 'd' : 'l';
        const tap = onSelectMatch && m.id != null ? () => onSelectMatch(m.id) : undefined;
        const Tag: any = tap ? 'button' : 'div';
        return (
          <Tag key={m.id ?? `${m.match_date}-${m.competition}-${m.goals_for}`} type={tap ? 'button' : undefined} className="rrow" onClick={tap}>
            <div className="rmain">
              <div className="a">{m.venue === 'home' ? 'Home' : m.venue === 'neutral' ? 'Neutral' : 'Away'} · {m.competition}</div>
              <div className="b">{[m.season_name ? String(m.season_name).replace(/\s*season\s*/i, '') : null, m.match_date ? formatDate(m.match_date) : null].filter(Boolean).join(' · ')}</div>
            </div>
            <span className={`score-pill ${result}`} style={{ minWidth: 48, textAlign: 'center' }}>{m.goals_for}–{m.goals_against}</span>
          </Tag>
        );
      })}
      {list.length > 50 && <div className="tp-more">+ {list.length - 50} earlier</div>}
    </>
  );
}

/** Broadcast: the club's editors folded into one list — a row per setting
 *  (icon, what it is, its current value); tapping opens that editor. */
function ClubSettings({ teamName, theirGround, onSaved }: { teamName: string; theirGround: string | null; onSaved?: () => void }) {
  useOverrideVersion();
  useMetaVersion();
  const [openKey, setOpenKey] = React.useState<string | null>(null);
  const colours = clubBrandColors(teamName);
  const swatch = (c?: string | null) =>
    c ? <span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: c, boxShadow: 'inset 0 0 0 1px rgba(255,255,255,.2)', verticalAlign: '-1px' }} /> : null;
  const short = getClubShortNameOverride(teamName);
  const display = getClubDisplayNameOverride(teamName);
  const logo = getClubLogoOverride(teamName);
  const items: Array<{ key: string; title: string; sub: React.ReactNode; icon: React.ReactNode; node: React.ReactNode }> = [
    { key: 'colour', title: 'Edit team colour', icon: <Palette size={15} />,
      sub: colours ? <span style={{ display: 'inline-flex', gap: 5, alignItems: 'center' }}>{swatch(colours.primary)}{swatch(colours.secondary)}{getOverrideFor(teamName) ? 'Custom colours' : 'Default colours'}</span> : 'Default colours',
      node: <ColorEditorPanel teamName={teamName} onSaved={onSaved} /> },
    { key: 'short', title: 'Tile label', icon: <Type size={15} />, sub: short ? short : 'Auto initials', node: <ShortNamePanel teamName={teamName} /> },
    { key: 'display', title: 'Display name', icon: <AlignLeft size={15} />, sub: display ?? clubDisplayName(teamName), node: <DisplayNamePanel teamName={teamName} /> },
    { key: 'crest', title: 'Crest image', icon: <Shield size={15} />, sub: logo ? 'Crest uploaded' : 'No crest uploaded', node: <LogoPanel teamName={teamName} /> },
    { key: 'home', title: 'Home ground', icon: <Home size={15} />, sub: theirGround ? `Usually ${theirGround}` : 'Not set', node: <HomeStadiumPanel teamName={teamName} onSaved={onSaved} /> },
    { key: 'alt', title: 'Alternate grounds', icon: <Building2 size={15} />, sub: 'Other grounds they play at', node: <AlternateStadiumsPanel teamName={teamName} /> },
    { key: 'squad', title: 'Their squad', icon: <Users size={15} />, sub: 'Key players to watch', node: <OppositionSquadPanel teamName={teamName} /> },
    { key: 'rename', title: 'Rename club', icon: <PenLine size={15} />, sub: 'Fixes the name on every match', node: <RenameTeamPanel teamName={teamName} onRenamed={onSaved ? () => onSaved() : () => {}} /> },
  ];
  return (
    <div className="tp-box tp-acc">
      {items.map((it) => {
        const open = openKey === it.key;
        return (
          <div key={it.key} className={'tp-acc-i' + (open ? ' open' : '')}>
            <button type="button" className="tp-acc-h" aria-expanded={open} onClick={() => setOpenKey(open ? null : it.key)}>
              <span className="tp-acc-ic">{it.icon}</span>
              <span className="tp-acc-t">
                <span className="a">{it.title}</span>
                <span className="b">{it.sub}</span>
              </span>
              <ChevronDown size={14} className="tp-acc-chev" aria-hidden />
            </button>
            {open && <div className="tp-acc-body">{it.node}</div>}
          </div>
        );
      })}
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
    const slot = map.get(key) ?? { label: key, played: 0, wins: 0, draws: 0, losses: 0, gf: 0, ga: 0 };
    slot.played += 1;
    if (m.goals_for > m.goals_against) slot.wins += 1;
    else if (m.goals_for === m.goals_against) slot.draws += 1;
    else slot.losses += 1;
    slot.gf += m.goals_for;
    slot.ga += m.goals_against;
    map.set(key, slot);
  }
  return Array.from(map.values())
    .map((s) => ({ ...s, winRate: s.played > 0 ? (s.wins / s.played) * 100 : 0 }))
    .sort((a, b) => b.played - a.played);
}

type H2HSummary = { wins: number; draws: number; losses: number; goals_for: number; goals_against: number };

function summarize(matches: FullMatch[]): H2HSummary {
  const s: H2HSummary = { wins: 0, draws: 0, losses: 0, goals_for: 0, goals_against: 0 };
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
  return d.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
}

/* ── Colour editor ─────────────────────────────────────────────────────────
   Type a colour in words (English or Hebrew) or paste a hex and the club's
   --team + medallion re-tint everywhere. Save calls PUT /api/team-colors,
   the response updates the in-memory cache so every rendering site
   (rails, tiles, KPI accents) refreshes on the next paint. Reset deletes
   the override, returning the club to its shipped registry colour.
*/
function ColorEditorPanel({ teamName, onSaved }: { teamName: string; onSaved?: () => void }) {
  // Re-render when any override changes so `clubBrandColors` returns fresh.
  useOverrideVersion();
  const { showToast } = useToast();

  const [primaryText, setPrimaryText] = React.useState('');
  const [secondaryText, setSecondaryText] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const savedTimer = React.useRef<number | null>(null);
  React.useEffect(() => () => { if (savedTimer.current != null) window.clearTimeout(savedTimer.current); }, []);

  // Reset the text inputs whenever the sheet swaps to a different team.
  React.useEffect(() => {
    setPrimaryText('');
    setSecondaryText('');
    if (savedTimer.current != null) { window.clearTimeout(savedTimer.current); savedTimer.current = null; }
  }, [teamName]);

  // Live preview: parse the input if given, otherwise fall back to the
  // currently-resolved club colour (which itself already respects any
  // active override).
  const resolved = clubBrandColors(teamName);
  const currentOverride = getOverrideFor(teamName);
  const previewPrimary = parseColorInput(primaryText) ?? resolved?.primary ?? '#4a4a4a';
  const previewSecondary =
    parseColorInput(secondaryText) ?? resolved?.secondary ?? readableForeground(previewPrimary);

  const primaryBad = primaryText.trim().length > 0 && !parseColorInput(primaryText);
  const secondaryBad = secondaryText.trim().length > 0 && !parseColorInput(secondaryText);

  const encoded = encodeURIComponent(teamName);

  const save = async () => {
    const primary = parseColorInput(primaryText) ?? resolved?.primary;
    if (!primary) return;
    const secondary = parseColorInput(secondaryText); // null when blank/invalid
    setBusy(true);
    try {
      const res = await fetch(`/api/team-colors/${encoded}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ primaryHex: primary, secondaryHex: secondary }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Save failed');
      upsertOverride(teamName, primary, secondary);
      setPrimaryText('');
      setSecondaryText('');
      showToast({ tone: 'success', message: `${teamName} colour updated — showing the change` });
      // Give the user a beat to notice the hero flip to the new colour
      // (the sheet's own header now paints in --team) before closing the
      // sheet so the matches list / dashboard / KPIs behind it are
      // visible with the new tint applied.
      savedTimer.current = window.setTimeout(() => onSaved?.(), 900);
    } catch (e: any) {
      showToast({ tone: 'error', message: e.message || 'Save failed' });
    } finally {
      setBusy(false);
    }
  };

  const reset = async () => {
    setBusy(true);
    try {
      const res = await fetch(`/api/team-colors/${encoded}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Reset failed');
      removeOverride(teamName);
      setPrimaryText('');
      setSecondaryText('');
      showToast({ tone: 'success', message: 'Reset to default' });
    } catch (e: any) {
      showToast({ tone: 'error', message: e.message || 'Reset failed' });
    } finally {
      setBusy(false);
    }
  };

  const swatchBase: React.CSSProperties = {
    width: 40,
    height: 40,
    borderRadius: 10,
    border: '1px solid var(--line)',
    boxShadow: 'inset 0 0 0 1px rgba(255,255,255,.05)',
    flex: 'none',
  };

  const fieldStyle = (bad: boolean): React.CSSProperties => ({
    flex: 1,
    height: 38,
    background: 'var(--field, var(--surface-2))',
    border: `1px solid ${bad ? 'var(--neg, #ef4444)' : 'var(--line)'}`,
    borderRadius: 10,
    color: 'var(--ink)',
    padding: '0 12px',
    font: 'inherit',
    outline: 'none',
  });

  const hexStyle = (bad: boolean): React.CSSProperties => ({
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    fontSize: 11,
    color: bad ? 'var(--neg)' : 'var(--ink-2)',
    minWidth: 62,
    textAlign: 'right',
  });

  const canSave =
    !busy && (primaryText.trim().length > 0 || secondaryText.trim().length > 0) && !primaryBad && !secondaryBad;

  return (
    <div className="panel">
      <div className="ph">
        <span className="pt">Edit team colour<span className="ct">applies everywhere</span></span>
      </div>
      <div style={{ padding: '12px 14px 4px', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ ...swatchBase, background: previewPrimary }} />
          <input
            type="text"
            value={primaryText}
            onChange={(e) => setPrimaryText(e.target.value)}
            placeholder="Primary — e.g. red / כחול / #E2001A"
            spellCheck={false}
            aria-label="Primary colour"
            style={fieldStyle(primaryBad)}
          />
          <span style={hexStyle(primaryBad)}>{primaryBad ? '—' : previewPrimary.toUpperCase()}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ ...swatchBase, background: previewSecondary }} />
          <input
            type="text"
            value={secondaryText}
            onChange={(e) => setSecondaryText(e.target.value)}
            placeholder="Secondary — e.g. white / זהב"
            spellCheck={false}
            aria-label="Secondary colour"
            style={fieldStyle(secondaryBad)}
          />
          <span style={hexStyle(secondaryBad)}>
            {secondaryBad ? '—' : previewSecondary.toUpperCase()}
          </span>
        </div>
      </div>
      <div className="hint" style={{ padding: '4px 14px 10px', fontSize: 11, color: 'var(--ink-3)' }}>
        Type in English (<code>navy</code>, <code>dark green</code>) or Hebrew (<code>כחול</code>, <code>ירוק בהיר</code>) — or paste a hex.
        {currentOverride && ' A custom colour is active for this club.'}
      </div>
      <div style={{ display: 'flex', gap: 8, padding: '0 14px 14px' }}>
        <button
          type="button"
          onClick={reset}
          disabled={busy || !currentOverride}
          style={{
            height: 38,
            padding: '0 14px',
            borderRadius: 10,
            border: '1px solid var(--line)',
            background: 'transparent',
            color: 'var(--ink-3)',
            font: 'inherit',
            fontWeight: 600,
            cursor: busy || !currentOverride ? 'not-allowed' : 'pointer',
            opacity: busy || !currentOverride ? 0.5 : 1,
          }}
        >
          Reset to default
        </button>
        <button
          type="button"
          onClick={save}
          disabled={!canSave}
          style={{
            flex: 1,
            height: 38,
            padding: '0 14px',
            borderRadius: 10,
            border: 'none',
            background: `linear-gradient(135deg, ${previewPrimary}, ${previewSecondary})`,
            color: readableForeground(previewPrimary),
            font: 'inherit',
            fontWeight: 700,
            cursor: canSave ? 'pointer' : 'not-allowed',
            opacity: canSave ? 1 : 0.5,
          }}
        >
          {busy ? 'Saving…' : 'Save colour'}
        </button>
      </div>
    </div>
  );
}

/* ────────────────────────────────────────────────────────────────────────
   HomeStadiumPanel — override the auto-detected home ground for a club.
   The Rivals card uses this override before falling back to the most-
   common-stadium-when-we-played-them-away detection.
*/
function HomeStadiumPanel({ teamName, onSaved }: { teamName: string; onSaved?: () => void }) {
  const [current, setCurrent] = React.useState<string | null>(null);
  const [candidates, setCandidates] = React.useState<string[]>([]);
  const [value, setValue] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const { showToast } = useToast();

  const loadMeta = React.useCallback(async () => {
    try {
      const [metaRes, stadiumsRes] = await Promise.all([
        fetch(`/api/teams/${encodeURIComponent(teamName)}/meta`),
        fetch('/api/stadiums'),
      ]);
      if (metaRes.ok) {
        const j = (await metaRes.json()) as { home_stadium: string | null };
        setCurrent(j.home_stadium ?? null);
        setValue(j.home_stadium ?? '');
      }
      if (stadiumsRes.ok) {
        const j = (await stadiumsRes.json()) as Array<{ name: string }> | { stadiums?: Array<{ name: string }> };
        const list = Array.isArray(j) ? j : (j.stadiums ?? []);
        setCandidates(list.map((s) => s.name).filter(Boolean));
      }
    } catch { /* offline */ }
  }, [teamName]);

  React.useEffect(() => {
    setCurrent(null);
    setValue('');
    void loadMeta();
  }, [loadMeta]);

  const save = async () => {
    const stadiumName = value.trim();
    if (!stadiumName) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/teams/${encodeURIComponent(teamName)}/home-stadium`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stadium_name: stadiumName }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Save failed');
      setCurrent(stadiumName);
      try { window.dispatchEvent(new CustomEvent('fm-rivals-updated')); } catch { /* SSR */ }
      showToast({ tone: 'success', message: 'Home stadium saved' });
      // Deliberately NOT calling onSaved?.() here — the parent wires
      // onSaved to onClose so the sheet would boot the user out, and
      // they usually want to keep editing (colour, alt grounds, squad)
      // after fixing the home ground. The toast + local state update
      // are enough feedback.
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Save failed';
      showToast({ tone: 'error', message: msg });
    } finally {
      setBusy(false);
    }
  };

  const clear = async () => {
    setBusy(true);
    try {
      await fetch(`/api/teams/${encodeURIComponent(teamName)}/home-stadium`, { method: 'DELETE' });
      setCurrent(null);
      setValue('');
      try { window.dispatchEvent(new CustomEvent('fm-rivals-updated')); } catch { /* SSR */ }
      showToast({ tone: 'success', message: 'Override cleared' });
      // See save() — keep the sheet open, don't invoke onSaved.
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="panel">
      <div className="ph"><span className="pt">Home ground</span></div>
      <div style={{ padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ fontSize: 11, color: 'var(--ink-3)' }}>
          {current
            ? <>Currently set to <span style={{ color: 'var(--ink)', fontWeight: 600 }}>{current}</span> (override).</>
            : 'No override — the Rivals card auto-detects the most-common-away-stadium.'}
        </div>
        <StadiumSuggestInput
          value={value}
          onChange={setValue}
          candidates={candidates}
          placeholder="Stadium name"
        />
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            onClick={clear}
            disabled={busy || !current}
            style={{
              height: 36, padding: '0 12px', borderRadius: 10,
              border: '1px solid var(--line)',
              background: 'transparent',
              color: 'var(--ink-3)',
              cursor: busy || !current ? 'not-allowed' : 'pointer',
              opacity: busy || !current ? 0.5 : 1,
              fontWeight: 600,
            }}
          >
            Clear override
          </button>
          <button
            type="button"
            onClick={save}
            disabled={busy || !value.trim() || value.trim() === current}
            style={{
              flex: 1, height: 36, padding: '0 12px', borderRadius: 10,
              border: 'none',
              background: 'var(--team, #2563eb)',
              color: '#fff',
              cursor: busy || !value.trim() ? 'not-allowed' : 'pointer',
              opacity: busy || !value.trim() ? 0.5 : 1,
              fontWeight: 700,
            }}
          >
            {busy ? 'Saving…' : 'Save ground'}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ────────────────────────────────────────────────────────────────────────
   RenameTeamPanel — global rename. Updates matches.opponent,
   save_rivals.club_name, and both meta tables (color + home stadium)
   for this team in a single transaction on the server.
*/
function RenameTeamPanel({ teamName, onRenamed }: { teamName: string; onRenamed: (newName: string) => void }) {
  const [value, setValue] = React.useState(teamName);
  const [busy, setBusy] = React.useState(false);
  const { showToast } = useToast();
  React.useEffect(() => { setValue(teamName); }, [teamName]);

  const submit = async () => {
    const next = value.trim();
    if (!next || next === teamName) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/teams/${encodeURIComponent(teamName)}/rename`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ new_name: next }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Rename failed');
      const j = (await res.json()) as { changed: number };
      try { window.dispatchEvent(new CustomEvent('fm-rivals-updated')); } catch { /* SSR */ }
      try { window.dispatchEvent(new CustomEvent('fm-match-updated', { detail: { source: 'team-rename' } })); } catch { /* SSR */ }
      showToast({ tone: 'success', message: `Renamed on ${j.changed} match${j.changed === 1 ? '' : 'es'}` });
      onRenamed(next);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Rename failed';
      showToast({ tone: 'error', message: msg });
    } finally {
      setBusy(false);
    }
  };

  const canSave = !!value.trim() && value.trim() !== teamName;

  return (
    <div className="panel">
      <div className="ph"><span className="pt">Rename club</span></div>
      <div style={{ padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ fontSize: 11, color: 'var(--ink-3)' }}>
          Fixes an OCR typo across every match, rival tag, and stored colour
          / stadium meta in one go. Case matters.
        </div>
        <input
          type="text"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          spellCheck={false}
          style={{
            height: 38,
            background: 'var(--field, var(--surface-2))',
            border: '1px solid var(--line)',
            borderRadius: 10,
            color: 'var(--ink)',
            padding: '0 12px',
            font: 'inherit',
          }}
        />
        <button
          type="button"
          onClick={submit}
          disabled={!canSave || busy}
          style={{
            height: 36, padding: '0 12px', borderRadius: 10,
            border: 'none',
            background: 'var(--team, #2563eb)',
            color: '#fff',
            cursor: canSave && !busy ? 'pointer' : 'not-allowed',
            opacity: canSave && !busy ? 1 : 0.5,
            fontWeight: 700,
          }}
        >
          {busy ? 'Renaming…' : `Rename to "${value.trim() || '…'}"`}
        </button>
      </div>
    </div>
  );
}

/* ────────────────────────────────────────────────────────────────────────
   AlternateStadiumsPanel — list of temporary / alternate grounds this
   team also plays at (e.g. a season opener held at a shared regional
   stadium while the main ground is being renovated). Each row keeps
   an optional note ("Season opener", "Under repair", …). Doesn't
   change the club's primary home stadium — that's what HomeStadiumPanel
   is for.
*/
type AltStadiumDto = {
  id: number;
  team_name: string;
  stadium_name: string;
  note: string | null;
  created_at: string | null;
};

function AlternateStadiumsPanel({ teamName }: { teamName: string }) {
  const [rows, setRows] = React.useState<AltStadiumDto[]>([]);
  const [candidates, setCandidates] = React.useState<string[]>([]);
  const [stadium, setStadium] = React.useState('');
  const [note, setNote] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const { showToast } = useToast();

  const load = React.useCallback(async () => {
    try {
      const [listRes, stadiumsRes] = await Promise.all([
        fetch(`/api/teams/${encodeURIComponent(teamName)}/alternate-stadiums`),
        fetch('/api/stadiums'),
      ]);
      if (listRes.ok) {
        const j = (await listRes.json()) as { stadiums: AltStadiumDto[] };
        setRows(j.stadiums ?? []);
      }
      if (stadiumsRes.ok) {
        const j = (await stadiumsRes.json()) as Array<{ name: string }> | { stadiums?: Array<{ name: string }> };
        const list = Array.isArray(j) ? j : (j.stadiums ?? []);
        setCandidates(list.map((s) => s.name).filter(Boolean));
      }
    } catch { /* offline */ }
  }, [teamName]);

  React.useEffect(() => {
    setRows([]);
    setStadium('');
    setNote('');
    void load();
  }, [load]);

  const add = async () => {
    const stadiumTrim = stadium.trim();
    if (!stadiumTrim) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/teams/${encodeURIComponent(teamName)}/alternate-stadiums`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stadium_name: stadiumTrim, note: note.trim() || null }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Add failed');
      setStadium('');
      setNote('');
      try { window.dispatchEvent(new CustomEvent('fm-rivals-updated')); } catch { /* SSR */ }
      showToast({ tone: 'success', message: 'Alternate stadium added' });
      await load();
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Add failed';
      showToast({ tone: 'error', message: msg });
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: number) => {
    setBusy(true);
    try {
      await fetch(`/api/alternate-stadiums/${id}`, { method: 'DELETE' });
      try { window.dispatchEvent(new CustomEvent('fm-rivals-updated')); } catch { /* SSR */ }
      await load();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="panel">
      <div className="ph"><span className="pt">Alternate grounds<span className="ct">{rows.length}</span></span></div>
      <div style={{ padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ fontSize: 11, color: 'var(--ink-3)' }}>
          Temporary or occasional grounds this team also plays at — e.g.
          &ldquo;Season opener at HaMoshava&rdquo; even though the club's home is Teddy.
        </div>

        {rows.length > 0 && (
          <ul style={{ display: 'flex', flexDirection: 'column', gap: 6, margin: 0, padding: 0, listStyle: 'none' }}>
            {rows.map((r) => (
              <li
                key={r.id}
                style={{
                  display: 'flex', alignItems: 'center', gap: 8,
                  background: 'var(--surface-2, var(--surface))',
                  border: '1px solid var(--line-soft)',
                  borderRadius: 8, padding: '6px 10px',
                }}
              >
                <div style={{ flex: 1, minWidth: 0, lineHeight: 1.25 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink)' }}>{r.stadium_name}</div>
                  {r.note && <div style={{ fontSize: 11, color: 'var(--ink-3)' }}>{r.note}</div>}
                </div>
                <button
                  type="button"
                  onClick={() => remove(r.id)}
                  disabled={busy}
                  style={{
                    fontSize: 11, fontWeight: 600,
                    padding: '3px 8px', borderRadius: 8,
                    border: '1px solid color-mix(in srgb, var(--neg, #ef4444) 30%, transparent)',
                    background: 'color-mix(in srgb, var(--neg, #ef4444) 12%, transparent)',
                    color: 'var(--neg, #ef4444)',
                    cursor: busy ? 'not-allowed' : 'pointer', opacity: busy ? 0.5 : 1,
                  }}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 160px', minWidth: 0 }}>
            <StadiumSuggestInput
              value={stadium}
              onChange={setStadium}
              candidates={candidates}
              placeholder="Stadium name"
              style={{ height: 36 }}
            />
          </div>
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Note (optional)"
            style={{
              flex: '1 1 140px', minWidth: 0,
              height: 36, background: 'var(--field, var(--surface-2))',
              border: '1px solid var(--line)', borderRadius: 10,
              color: 'var(--ink)', padding: '0 12px', font: 'inherit',
            }}
          />
        </div>
        <button
          type="button"
          onClick={add}
          disabled={busy || !stadium.trim()}
          style={{
            height: 36, padding: '0 12px', borderRadius: 10,
            border: 'none', background: 'var(--team, #2563eb)',
            color: '#fff', fontWeight: 700,
            cursor: busy || !stadium.trim() ? 'not-allowed' : 'pointer',
            opacity: busy || !stadium.trim() ? 0.5 : 1,
          }}
        >
          {busy ? 'Adding…' : 'Add alternate ground'}
        </button>
      </div>
    </div>
  );
}

/* ────────────────────────────────────────────────────────────────────────
   OppositionSquadPanel — the "their players" list. Two kinds of rows:
     - manual: added by the user, keeps id / position / note.
     - discovered: pulled from match_opposition_goals aggregated by
       scorer_name, shows the count of goals they've scored against us.
   A discovered-only row gets an "Add to squad" affordance that
   promotes it into a manual row so the user can attach a position or
   a note. Every mutation dispatches fm-rivals-updated so the Home
   Rivals card refetches.
*/
type OppPlayerDto = {
  id: number | null;
  player_name: string;
  position: string | null;
  note: string | null;
  goals_against_us: number;
  source: 'manual' | 'discovered' | 'both';
};

function OppositionSquadPanel({ teamName }: { teamName: string }) {
  const [players, setPlayers] = React.useState<OppPlayerDto[]>([]);
  const [name, setName] = React.useState('');
  const [position, setPosition] = React.useState('');
  const [note, setNote] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [editingId, setEditingId] = React.useState<number | null>(null);
  const [editPos, setEditPos] = React.useState('');
  const [editNote, setEditNote] = React.useState('');
  const { showToast } = useToast();

  const load = React.useCallback(async () => {
    try {
      const res = await fetch(`/api/teams/${encodeURIComponent(teamName)}/opposition-players`);
      if (!res.ok) return;
      const j = (await res.json()) as { players: OppPlayerDto[] };
      setPlayers(j.players ?? []);
    } catch { /* offline */ }
  }, [teamName]);

  React.useEffect(() => {
    setPlayers([]);
    setName(''); setPosition(''); setNote('');
    setEditingId(null); setEditPos(''); setEditNote('');
    void load();
  }, [load]);

  const add = async (initialName?: string) => {
    const finalName = (initialName ?? name).trim();
    if (!finalName) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/teams/${encodeURIComponent(teamName)}/opposition-players`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          player_name: finalName,
          position: initialName ? null : position.trim() || null,
          note: initialName ? null : note.trim() || null,
        }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Add failed');
      if (!initialName) { setName(''); setPosition(''); setNote(''); }
      try { window.dispatchEvent(new CustomEvent('fm-rivals-updated')); } catch { /* SSR */ }
      showToast({ tone: 'success', message: 'Added to squad' });
      await load();
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Add failed';
      showToast({ tone: 'error', message: msg });
    } finally {
      setBusy(false);
    }
  };

  const save = async (id: number) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/opposition-players/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ position: editPos.trim() || null, note: editNote.trim() || null }),
      });
      if (!res.ok) throw new Error('Save failed');
      setEditingId(null); setEditPos(''); setEditNote('');
      try { window.dispatchEvent(new CustomEvent('fm-rivals-updated')); } catch { /* SSR */ }
      await load();
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Save failed';
      showToast({ tone: 'error', message: msg });
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: number) => {
    setBusy(true);
    try {
      await fetch(`/api/opposition-players/${id}`, { method: 'DELETE' });
      try { window.dispatchEvent(new CustomEvent('fm-rivals-updated')); } catch { /* SSR */ }
      await load();
    } finally {
      setBusy(false);
    }
  };

  const startEdit = (p: OppPlayerDto) => {
    if (p.id == null) return;
    setEditingId(p.id);
    setEditPos(p.position ?? '');
    setEditNote(p.note ?? '');
  };

  const inputStyle: React.CSSProperties = {
    height: 34, background: 'var(--field, var(--surface-2))',
    border: '1px solid var(--line)', borderRadius: 8,
    color: 'var(--ink)', padding: '0 10px', font: 'inherit', fontSize: 12,
  };

  return (
    <div className="panel">
      <div className="ph"><span className="pt">Their squad<span className="ct">{players.length}</span></span></div>
      <div style={{ padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ fontSize: 11, color: 'var(--ink-3)' }}>
          Manually add their key players (attackers, dead-ball takers, danger men). Anyone who scored against you in an uploaded match is listed automatically with their goal count.
        </div>

        {players.length > 0 && (
          <ul style={{ display: 'flex', flexDirection: 'column', gap: 6, margin: 0, padding: 0, listStyle: 'none' }}>
            {players.map((p) => {
              const k = p.id != null ? `m${p.id}` : `d-${p.player_name}`;
              const isEditing = p.id != null && editingId === p.id;
              return (
                <li
                  key={k}
                  style={{
                    display: 'flex', flexDirection: 'column', gap: 4,
                    background: 'var(--surface-2, var(--surface))',
                    border: '1px solid var(--line-soft)',
                    borderRadius: 8, padding: '6px 10px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <div style={{ flex: 1, minWidth: 0, lineHeight: 1.25 }}>
                      <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink)', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span>{playerDisplayName(p.player_name)}</span>
                        {p.position && (
                          <span style={{
                            fontSize: 10, fontWeight: 700, letterSpacing: '.04em',
                            padding: '1px 6px', borderRadius: 5,
                            background: 'color-mix(in srgb, var(--team, #2563eb) 15%, var(--surface))',
                            border: '1px solid color-mix(in srgb, var(--team, #2563eb) 35%, transparent)',
                            color: 'var(--ink-2)',
                          }}>{p.position}</span>
                        )}
                        {p.goals_against_us > 0 && (
                          <span style={{
                            fontSize: 10, fontWeight: 700,
                            padding: '1px 6px', borderRadius: 5,
                            background: 'color-mix(in srgb, var(--neg, #ef4444) 12%, transparent)',
                            border: '1px solid color-mix(in srgb, var(--neg, #ef4444) 30%, transparent)',
                            color: 'var(--neg, #ef4444)',
                          }}>{p.goals_against_us} vs you</span>
                        )}
                      </div>
                      {p.note && !isEditing && (
                        <div style={{ fontSize: 11, color: 'var(--ink-3)' }}>{p.note}</div>
                      )}
                    </div>
                    {p.source === 'discovered' ? (
                      <button
                        type="button"
                        onClick={() => void add(p.player_name)}
                        disabled={busy}
                        style={{
                          fontSize: 11, fontWeight: 600,
                          padding: '3px 8px', borderRadius: 8,
                          border: '1px solid var(--line)',
                          background: 'var(--surface, var(--surface-2))',
                          color: 'var(--ink)',
                          cursor: busy ? 'not-allowed' : 'pointer', opacity: busy ? 0.5 : 1,
                        }}
                      >
                        Add to squad
                      </button>
                    ) : (
                      <>
                        {!isEditing && (
                          <button
                            type="button"
                            onClick={() => startEdit(p)}
                            style={{
                              fontSize: 11, fontWeight: 600,
                              padding: '3px 8px', borderRadius: 8,
                              border: '1px solid var(--line)',
                              background: 'transparent',
                              color: 'var(--ink-2)',
                              cursor: 'pointer',
                            }}
                          >
                            Edit
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => p.id != null && remove(p.id)}
                          disabled={busy}
                          style={{
                            fontSize: 11, fontWeight: 600,
                            padding: '3px 8px', borderRadius: 8,
                            border: '1px solid color-mix(in srgb, var(--neg, #ef4444) 30%, transparent)',
                            background: 'color-mix(in srgb, var(--neg, #ef4444) 12%, transparent)',
                            color: 'var(--neg, #ef4444)',
                            cursor: busy ? 'not-allowed' : 'pointer', opacity: busy ? 0.5 : 1,
                          }}
                        >
                          Remove
                        </button>
                      </>
                    )}
                  </div>
                  {isEditing && p.id != null && (
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <select
                        value={editPos}
                        onChange={(e) => setEditPos(e.target.value)}
                        style={{ ...inputStyle, flex: '1 1 120px' }}
                      >
                        <option value="">Position…</option>
                        {POSITIONS.map((p) => (
                          <option key={p} value={p}>{p}</option>
                        ))}
                      </select>
                      <input
                        type="text" value={editNote} onChange={(e) => setEditNote(e.target.value)}
                        placeholder="Note (danger from set pieces…)"
                        style={{ ...inputStyle, flex: '1 1 160px' }}
                      />
                      <button
                        type="button" onClick={() => save(p.id!)} disabled={busy}
                        style={{
                          fontSize: 11, fontWeight: 700, padding: '0 12px', height: 34, borderRadius: 8,
                          border: 'none', background: 'var(--team, #2563eb)', color: '#fff',
                          cursor: busy ? 'not-allowed' : 'pointer',
                        }}
                      >
                        Save
                      </button>
                      <button
                        type="button" onClick={() => { setEditingId(null); setEditPos(''); setEditNote(''); }}
                        style={{
                          fontSize: 11, fontWeight: 600, padding: '0 12px', height: 34, borderRadius: 8,
                          border: '1px solid var(--line)', background: 'transparent', color: 'var(--ink-3)',
                          cursor: 'pointer',
                        }}
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input
            type="text" value={name} onChange={(e) => setName(e.target.value)}
            placeholder="Player name"
            style={{ ...inputStyle, flex: '1 1 160px' }}
          />
          <select
            value={position}
            onChange={(e) => setPosition(e.target.value)}
            style={{ ...inputStyle, flex: '1 1 100px' }}
          >
            <option value="">Position…</option>
            {POSITIONS.map((p) => (
              <option key={p} value={p}>{p}</option>
            ))}
          </select>
          <input
            type="text" value={note} onChange={(e) => setNote(e.target.value)}
            placeholder="Note (optional)"
            style={{ ...inputStyle, flex: '1 1 180px' }}
          />
        </div>
        <button
          type="button" onClick={() => void add()}
          disabled={busy || !name.trim()}
          style={{
            height: 36, padding: '0 12px', borderRadius: 10,
            border: 'none', background: 'var(--team, #2563eb)', color: '#fff', fontWeight: 700,
            cursor: busy || !name.trim() ? 'not-allowed' : 'pointer',
            opacity: busy || !name.trim() ? 0.5 : 1,
          }}
        >
          {busy ? 'Adding…' : 'Add player'}
        </button>
      </div>
    </div>
  );
}

/* ────────────────────────────────────────────────────────────────────────
   ShortNamePanel — override the up-to-4-char TILE label ("MACH" from
   Maccabi Haifa's initials, but you can force "MAH" or "HAI" or "BNS").
   Fed back through the clubMetaOverrides cache so ClubCrest picks it up
   instantly. Distinct from DisplayNamePanel below — that one drives the
   mid-length text shown BESIDE the tile ("B. Sakhnin").
*/
export function ShortNamePanel({ teamName }: { teamName: string }) {
  useMetaVersion();
  const current = getClubShortNameOverride(teamName) ?? '';
  const [value, setValue] = React.useState(current);
  const [busy, setBusy] = React.useState(false);
  const { showToast } = useToast();
  React.useEffect(() => { setValue(getClubShortNameOverride(teamName) ?? ''); }, [teamName]);

  const save = async () => {
    const trimmed = value.trim();
    if (!trimmed) return;
    if (trimmed.length > 4) {
      showToast({ tone: 'error', message: 'Tile label must be 4 chars or fewer' });
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/teams/${encodeURIComponent(teamName)}/short-name`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ short_name: trimmed }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Save failed');
      upsertShortName(teamName, trimmed);
      showToast({ tone: 'success', message: 'Tile label saved' });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Save failed';
      showToast({ tone: 'error', message: msg });
    } finally {
      setBusy(false);
    }
  };

  const clear = async () => {
    setBusy(true);
    try {
      await fetch(`/api/teams/${encodeURIComponent(teamName)}/short-name`, { method: 'DELETE' });
      removeShortName(teamName);
      setValue('');
      showToast({ tone: 'success', message: 'Override cleared' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="panel">
      <div className="ph"><span className="pt">Tile label<span className="ct">up to 4 letters</span></span></div>
      <div style={{ padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ fontSize: 11, color: 'var(--ink-3)' }}>
          These letters appear on the small crest tile everywhere the club
          shows up. Leave empty and we auto-derive from the full name.
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <ClubCrest name={teamName} size={40} radius={10} fontSize={13} />
          <input
            type="text" value={value}
            onChange={(e) => setValue(e.target.value.toUpperCase().slice(0, 4))}
            placeholder="e.g. BNS"
            spellCheck={false}
            style={{
              flex: 1, height: 38,
              background: 'var(--field, var(--surface-2))',
              border: '1px solid var(--line)', borderRadius: 10,
              color: 'var(--ink)', padding: '0 12px', font: 'inherit',
              textTransform: 'uppercase', letterSpacing: '.05em',
            }}
          />
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button" onClick={clear}
            disabled={busy || !current}
            style={{
              height: 36, padding: '0 12px', borderRadius: 10,
              border: '1px solid var(--line)', background: 'transparent',
              color: 'var(--ink-3)', fontWeight: 600,
              cursor: busy || !current ? 'not-allowed' : 'pointer',
              opacity: busy || !current ? 0.5 : 1,
            }}
          >
            Reset to default
          </button>
          <button
            type="button" onClick={save}
            disabled={busy || !value.trim() || value.trim() === current}
            style={{
              flex: 1, height: 36, padding: '0 12px', borderRadius: 10,
              border: 'none', background: 'var(--team, #2563eb)',
              color: '#fff', fontWeight: 700,
              cursor: busy || !value.trim() ? 'not-allowed' : 'pointer',
              opacity: busy || !value.trim() ? 0.5 : 1,
            }}
          >
            {busy ? 'Saving…' : 'Save tile label'}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ────────────────────────────────────────────────────────────────────────
   DisplayNamePanel — override the mid-length club label shown BESIDE the
   crest tile ("B. Sakhnin" for Bnei Sakhnin, "M. Haifa" for Maccabi
   Haifa). Free-form: mixed case, punctuation, spaces all preserved.
   Falls back to the first word of the full name when unset.
*/
export function DisplayNamePanel({ teamName }: { teamName: string }) {
  useMetaVersion();
  const current = getClubDisplayNameOverride(teamName) ?? '';
  const [value, setValue] = React.useState(current);
  const [busy, setBusy] = React.useState(false);
  const { showToast } = useToast();
  React.useEffect(() => { setValue(getClubDisplayNameOverride(teamName) ?? ''); }, [teamName]);

  const save = async () => {
    const trimmed = value.trim();
    if (!trimmed) return;
    if (trimmed.length > 24) {
      showToast({ tone: 'error', message: 'Display name must be 24 chars or fewer' });
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/teams/${encodeURIComponent(teamName)}/display-name`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ display_name: trimmed }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Save failed');
      upsertDisplayName(teamName, trimmed);
      showToast({ tone: 'success', message: 'Display name saved' });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Save failed';
      showToast({ tone: 'error', message: msg });
    } finally {
      setBusy(false);
    }
  };

  const clear = async () => {
    setBusy(true);
    try {
      await fetch(`/api/teams/${encodeURIComponent(teamName)}/display-name`, { method: 'DELETE' });
      removeDisplayName(teamName);
      setValue('');
      showToast({ tone: 'success', message: 'Override cleared' });
    } finally {
      setBusy(false);
    }
  };

  const preview = value.trim() || clubDisplayName(teamName);

  return (
    <div className="panel">
      <div className="ph"><span className="pt">Display name<span className="ct">under the tile</span></span></div>
      <div style={{ padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ fontSize: 11, color: 'var(--ink-3)' }}>
          The label shown beside the tile in match cards, hero cards, and
          rival rows. Example: "B. Sakhnin" for Bnei Sakhnin. Leave empty
          to fall back to the first word of the full name.
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <ClubCrest name={teamName} size={40} radius={10} fontSize={13} />
          <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0 }}>
            <input
              type="text" value={value}
              onChange={(e) => setValue(e.target.value.slice(0, 24))}
              placeholder="e.g. B. Sakhnin"
              spellCheck={false}
              style={{
                height: 38,
                background: 'var(--field, var(--surface-2))',
                border: '1px solid var(--line)', borderRadius: 10,
                color: 'var(--ink)', padding: '0 12px', font: 'inherit',
                letterSpacing: '.02em',
              }}
            />
            <div style={{ fontSize: 10, color: 'var(--ink-3)', marginTop: 4 }}>
              Preview beside tile: <b style={{ color: 'var(--ink-2)' }}>{preview}</b>
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button" onClick={clear}
            disabled={busy || !current}
            style={{
              height: 36, padding: '0 12px', borderRadius: 10,
              border: '1px solid var(--line)', background: 'transparent',
              color: 'var(--ink-3)', fontWeight: 600,
              cursor: busy || !current ? 'not-allowed' : 'pointer',
              opacity: busy || !current ? 0.5 : 1,
            }}
          >
            Reset to default
          </button>
          <button
            type="button" onClick={save}
            disabled={busy || !value.trim() || value.trim() === current}
            style={{
              flex: 1, height: 36, padding: '0 12px', borderRadius: 10,
              border: 'none', background: 'var(--team, #2563eb)',
              color: '#fff', fontWeight: 700,
              cursor: busy || !value.trim() ? 'not-allowed' : 'pointer',
              opacity: busy || !value.trim() ? 0.5 : 1,
            }}
          >
            {busy ? 'Saving…' : 'Save display name'}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ────────────────────────────────────────────────────────────────────────
   LogoPanel — upload a small crest image for this club. Client-side
   downsizes the picked file to ≤128px before base64-encoding so the
   payload stays well under the server's 300 KB cap.
*/
export function LogoPanel({ teamName }: { teamName: string }) {
  useMetaVersion();
  const currentLogo = getClubLogoOverride(teamName);
  const [busy, setBusy] = React.useState(false);
  const [previewErr, setPreviewErr] = React.useState<string | null>(null);
  const fileRef = React.useRef<HTMLInputElement | null>(null);
  const { showToast } = useToast();

  const pick = () => fileRef.current?.click();

  const handleFile = async (file: File | null) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setPreviewErr('Pick an image file (PNG, JPG, WEBP, SVG).');
      return;
    }
    setBusy(true);
    setPreviewErr(null);
    try {
      const dataUrl = await downscaleImage(file, 128);
      const res = await fetch(`/api/teams/${encodeURIComponent(teamName)}/logo`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ logo_data_url: dataUrl }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Upload failed');
      upsertLogo(teamName, dataUrl);
      showToast({ tone: 'success', message: 'Crest updated' });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Upload failed';
      setPreviewErr(msg);
      showToast({ tone: 'error', message: msg });
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const clear = async () => {
    setBusy(true);
    try {
      await fetch(`/api/teams/${encodeURIComponent(teamName)}/logo`, { method: 'DELETE' });
      removeLogo(teamName);
      showToast({ tone: 'success', message: 'Crest cleared' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="panel">
      <div className="ph"><span className="pt">Crest image<span className="ct">optional</span></span></div>
      <div style={{ padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ fontSize: 11, color: 'var(--ink-3)' }}>
          Upload a small logo (PNG, JPG, WEBP, SVG). Downscaled to 128px on
          your device before upload — nothing goes over the wire full-size.
          Empty means the tile falls back to the coloured initials.
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <ClubCrest name={teamName} size={56} radius={12} />
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button" onClick={pick} disabled={busy}
              style={{
                height: 36, padding: '0 12px', borderRadius: 10,
                border: 'none', background: 'var(--team, #2563eb)',
                color: '#fff', fontWeight: 700,
                cursor: busy ? 'not-allowed' : 'pointer', opacity: busy ? 0.5 : 1,
              }}
            >
              {busy ? 'Uploading…' : currentLogo ? 'Replace crest' : 'Upload crest'}
            </button>
            {currentLogo && (
              <button
                type="button" onClick={clear} disabled={busy}
                style={{
                  height: 36, padding: '0 12px', borderRadius: 10,
                  border: '1px solid color-mix(in srgb, var(--neg, #ef4444) 30%, transparent)',
                  background: 'color-mix(in srgb, var(--neg, #ef4444) 12%, transparent)',
                  color: 'var(--neg, #ef4444)', fontWeight: 700,
                  cursor: busy ? 'not-allowed' : 'pointer', opacity: busy ? 0.5 : 1,
                }}
              >
                Remove crest
              </button>
            )}
          </div>
        </div>
        <input
          ref={fileRef} type="file" accept="image/*"
          onChange={(e) => void handleFile(e.target.files?.[0] ?? null)}
          style={{ display: 'none' }}
        />
        {previewErr && (
          <p style={{ fontSize: 11, color: 'var(--neg, #ef4444)' }}>{previewErr}</p>
        )}
      </div>
    </div>
  );
}
