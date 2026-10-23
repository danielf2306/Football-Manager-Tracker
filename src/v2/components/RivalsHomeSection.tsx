import * as React from 'react';
import { RIVALS_EVENT } from './RivalToggleButton';
import { clubBrandColors } from '../lib/clubColor';
import { readableForeground } from '../lib/colorNames';
import { ClubCrest } from './ClubCrest';
import { playerDisplayName } from '../lib/playerDisplay';
import { usePreferences } from '../hooks/PreferencesProvider';

/* ──────────────────────────────────────────────────────────────────────────
   RivalsHomeSection — a summary card at the bottom of the Home tab that
   surfaces the save's configured rivals in the rival's own colours,
   with a per-row expandable detail panel: goal balance, their home
   stadium, our record there, their most-used formation vs us, and the
   manager who's been coaching them most.

   Data comes from /api/saves/:saveId/rivals (enriched inline on the
   server). The card listens for `fm-rivals-updated` so a toggle from
   the club/manager profile sheet or from Settings refetches without
   the user closing anything.
   ────────────────────────────────────────────────────────────────────── */

type Record = {
  wins: number;
  draws: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
  totalMatches: number;
  /** Last five meetings, oldest → newest. */
  last5?: Array<'W' | 'D' | 'L'>;
};

type EnrichedRival = {
  id: number;
  save_id: number;
  club_name: string | null;
  manager_name: string | null;
  created_at: string | null;
  h2h?: Record | null;
  home_stadium?: string | null;
  record_at_stadium?: Record | null;
  top_formation?: string | null;
  top_manager?: string | null;
  top_opposition_scorer?: { name: string; goals: number } | null;
  alternate_stadiums?: Array<{ id: number; stadium_name: string; note: string | null }>;
};

export function RivalsHomeSection({
  saveId,
  clubName,
  onSelectTeam,
  onSelectManager,
  onOpenSettings,
  onOpenRivalStats,
}: {
  saveId: number;
  clubName: string | null;
  onSelectTeam?: (teamName: string) => void;
  onSelectManager?: (managerName: string) => void;
  onOpenSettings?: () => void;
  onOpenRivalStats?: (rivalId: number) => void;
}) {
  const [rivals, setRivals] = React.useState<EnrichedRival[] | null>(null);
  const [expandedId, setExpandedId] = React.useState<number | null>(null);
  const { legacy } = usePreferences();

  const load = React.useCallback(async () => {
    try {
      const res = await fetch(`/api/saves/${saveId}/rivals`);
      if (!res.ok) return;
      const j = (await res.json()) as { rivals: EnrichedRival[] };
      setRivals(j.rivals ?? []);
    } catch { /* offline — keep prior */ }
  }, [saveId]);

  React.useEffect(() => {
    void load();
    const handler = () => { void load(); };
    window.addEventListener(RIVALS_EVENT, handler);
    // Also refresh after a match upload/edit — a new match against a
    // rival changes the balance and possibly reveals the home stadium.
    window.addEventListener('fm-match-updated', handler);
    return () => {
      window.removeEventListener(RIVALS_EVENT, handler);
      window.removeEventListener('fm-match-updated', handler);
    };
  }, [load]);

  if (rivals == null) return null;

  return (
    <section
      className={legacy ? 'rounded-lg p-3 mt-3' : 'hb-rivals mt-6'}
      style={legacy ? {
        background: 'var(--surface-2, var(--surface))',
        border: '1px solid var(--line-soft)',
      } : undefined}
    >
      <div className="flex items-center justify-between gap-2 mb-2">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-[color:var(--ink-3)]">
          {legacy ? `Rivals · ${rivals.length}` : 'Rivals'}
        </p>
        {onOpenSettings && (
          <button
            type="button"
            onClick={onOpenSettings}
            className="text-[11px] font-semibold text-[color:var(--ink-2)] hover:underline"
          >
            Manage
          </button>
        )}
      </div>

      {rivals.length === 0 ? (
        <EmptyState onOpenSettings={onOpenSettings} />
      ) : (
        <ul className={legacy ? 'space-y-2' : 'hb-rivals-grid'}>
          {rivals.map((r) => (
            <li key={r.id}>
              <RivalCard
                rival={r}
                expanded={expandedId === r.id}
                onToggleExpand={() => setExpandedId((prev) => (prev === r.id ? null : r.id))}
                onSelectTeam={onSelectTeam}
                onSelectManager={onSelectManager}
                userClubName={clubName}
                onOpenStats={onOpenRivalStats}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function EmptyState({ onOpenSettings }: { onOpenSettings?: () => void }) {
  return (
    <p className="text-[12px] text-[color:var(--ink-3)] leading-snug">
      Tag a club or manager as a rival to get derby heads-ups after every
      match against them, plus league-table crossings.{' '}
      {onOpenSettings && (
        <button
          type="button"
          onClick={onOpenSettings}
          className="text-[color:var(--ink)] font-semibold underline"
        >
          Add one in Settings
        </button>
      )}
      {' '}or tap the ⚔️ profile of any opponent.
    </p>
  );
}

function RivalCard({
  rival, expanded, onToggleExpand, onSelectTeam, onSelectManager, userClubName, onOpenStats,
}: {
  rival: EnrichedRival;
  expanded: boolean;
  onToggleExpand: () => void;
  onSelectTeam?: (name: string) => void;
  onSelectManager?: (name: string) => void;
  userClubName: string | null;
  onOpenStats?: (rivalId: number) => void;
}) {
  const { legacy } = usePreferences();
  const clubName = rival.club_name;
  const managerName = rival.manager_name;
  const displayName = clubName ?? managerName ?? 'Unknown rival';
  const clubColours = clubName ? clubBrandColors(clubName) : null;
  const primary = clubColours?.primary ?? '#606060';
  const secondary = clubColours?.secondary ?? readableForeground(primary);
  const ink = readableForeground(primary);
  const h2h = rival.h2h ?? null;
  const record = h2h && h2h.totalMatches > 0
    ? `${h2h.wins}W · ${h2h.draws}D · ${h2h.losses}L`
    : null;

  const openProfile = clubName && onSelectTeam
    ? () => onSelectTeam(clubName)
    : managerName && onSelectManager
      ? () => onSelectManager(managerName)
      : null;

  return (
    <>
      <div
        className="rounded-lg overflow-hidden"
        style={{
          border: `1px solid color-mix(in srgb, ${primary} 40%, var(--line))`,
          background: 'var(--surface, #fff)',
        }}
      >
        {/* Header row — always visible, coloured stripe + name + record */}
        <button
          type="button"
          onClick={onToggleExpand}
          className="w-full flex items-stretch text-left"
          style={{ cursor: 'pointer' }}
          aria-expanded={expanded}
        >
          <span
            aria-hidden
            style={{
              width: 6,
              background: `linear-gradient(180deg, ${primary} 0%, ${secondary} 100%)`,
              flexShrink: 0,
            }}
          />
          <div className="flex-1 flex items-center gap-2 px-2.5 py-2 min-w-0">
            <ClubCrest
              name={clubName ?? displayName}
              size={26}
              radius={6}
            />
            <div className="min-w-0 flex-1 leading-tight">
              <p className="text-[13px] font-semibold truncate" style={{ color: 'var(--ink)' }}>
                {displayName}
              </p>
              {clubName && managerName && (
                <p className="text-[10px] text-[color:var(--ink-3)] truncate">
                  Manager: {managerName}
                </p>
              )}
              {!clubName && managerName && (
                <p className="text-[10px] text-[color:var(--ink-3)] truncate">
                  Manager-shaped rival
                </p>
              )}
            </div>
            {record ? (
              <span
                className="shrink-0 text-[10px] font-semibold tabular-nums px-1.5 py-0.5 rounded"
                style={{
                  background: `color-mix(in srgb, ${primary} 14%, var(--surface))`,
                  border: `1px solid color-mix(in srgb, ${primary} 35%, transparent)`,
                  color: 'var(--ink)',
                }}
              >
                {record}
              </span>
            ) : clubName ? (
              <span className="shrink-0 text-[10px] text-[color:var(--ink-3)] italic">No meetings yet</span>
            ) : null}
            <span
              aria-hidden
              className="shrink-0 text-[color:var(--ink-3)] transition-transform"
              style={{
                transform: expanded ? 'rotate(180deg)' : 'rotate(0deg)',
                fontSize: 10,
              }}
            >
              ▼
            </span>
          </div>
        </button>

        {!legacy && h2h && h2h.totalMatches > 0 && (
          <div className="hb-rv-tiles">
            <div>
              <span className="l">Win rate</span>
              <b>{Math.round((h2h.wins / h2h.totalMatches) * 100)}%</b>
              <span className="bar" aria-hidden>
                <i className="w" style={{ flex: h2h.wins }} />
                <i className="d" style={{ flex: h2h.draws }} />
                <i className="lo" style={{ flex: h2h.losses }} />
              </span>
            </div>
            <div>
              <span className="l">Goals</span>
              <b>{h2h.goalsFor}–{h2h.goalsAgainst}</b>
              <span className={'gd ' + (h2h.goalsFor - h2h.goalsAgainst >= 0 ? 'pos' : 'neg')}>
                {h2h.goalsFor - h2h.goalsAgainst >= 0 ? '+' : ''}{h2h.goalsFor - h2h.goalsAgainst} GD
              </span>
            </div>
            {h2h.last5 && h2h.last5.length > 0 && (
              <div>
                <span className="l">Last {h2h.last5.length}</span>
                <span className="pips">
                  {h2h.last5.map((r, i) => <span key={i} className={'pip ' + r.toLowerCase()}>{r}</span>)}
                </span>
              </div>
            )}
          </div>
        )}
        {expanded && (
          <div
            className="px-3 pb-3 pt-1 space-y-2"
            style={{
              borderTop: `1px solid color-mix(in srgb, ${primary} 20%, var(--line-soft))`,
              background: `color-mix(in srgb, ${primary} 4%, var(--surface))`,
            }}
          >
            {h2h && h2h.totalMatches > 0 && (
              <DetailRow label="Goal balance">
                <span className="tabular-nums text-[color:var(--ink)] font-semibold">
                  {h2h.goalsFor}<span className="text-[color:var(--ink-3)]"> – </span>{h2h.goalsAgainst}
                </span>
                {' '}
                <span className="text-[color:var(--ink-3)] text-[11px]">
                  · {h2h.totalMatches} {h2h.totalMatches === 1 ? 'match' : 'matches'}
                </span>
              </DetailRow>
            )}

            <DetailRow label="Home stadium">
              {rival.home_stadium ? (
                <span className="text-[color:var(--ink)]">{rival.home_stadium}</span>
              ) : clubName ? (
                <span className="text-[color:var(--ink-3)] italic">
                  Not detected yet — play at their ground and set the stadium on the match.
                </span>
              ) : (
                <span className="text-[color:var(--ink-3)] italic">Add the club name to detect their ground.</span>
              )}
            </DetailRow>

            {rival.home_stadium && rival.record_at_stadium && rival.record_at_stadium.totalMatches > 0 && (
              <DetailRow label={`Record at ${rival.home_stadium}`}>
                <span className="tabular-nums text-[color:var(--ink)] font-semibold">
                  {rival.record_at_stadium.wins}W · {rival.record_at_stadium.draws}D · {rival.record_at_stadium.losses}L
                </span>
                <span className="text-[color:var(--ink-3)] text-[11px]">
                  {' · '}{rival.record_at_stadium.goalsFor}–{rival.record_at_stadium.goalsAgainst}
                </span>
              </DetailRow>
            )}

            {rival.alternate_stadiums && rival.alternate_stadiums.length > 0 && (
              <DetailRow label="Also plays at">
                <span className="flex flex-wrap gap-x-2 gap-y-0.5">
                  {rival.alternate_stadiums.map((alt, i) => (
                    <span key={alt.id} className="text-[color:var(--ink)]">
                      {alt.stadium_name}
                      {alt.note && (
                        <span className="text-[color:var(--ink-3)] text-[11px]">
                          {' ('}{alt.note}{')'}
                        </span>
                      )}
                      {i < rival.alternate_stadiums!.length - 1 && <span className="text-[color:var(--ink-3)]">,</span>}
                    </span>
                  ))}
                </span>
              </DetailRow>
            )}

            {rival.top_formation && (
              <DetailRow label="Favourite shape vs you">
                <span className="text-[color:var(--ink)]">{rival.top_formation}</span>
              </DetailRow>
            )}

            {rival.top_manager && rival.top_manager !== managerName && (
              <DetailRow label="Most-often coached by">
                <span className="text-[color:var(--ink)]">{rival.top_manager}</span>
              </DetailRow>
            )}

            {rival.top_opposition_scorer ? (
              <DetailRow label="Hurt you most">
                <span className="text-[color:var(--ink)] font-semibold">
                  {playerDisplayName(rival.top_opposition_scorer.name)}
                </span>
                <span className="text-[color:var(--ink-3)] text-[11px]">
                  {' · '}{rival.top_opposition_scorer.goals}{' '}
                  {rival.top_opposition_scorer.goals === 1 ? 'goal' : 'goals'} against you
                </span>
              </DetailRow>
            ) : clubName && h2h && h2h.totalMatches > 0 ? (
              <DetailRow label="Hurt you most">
                <span className="text-[color:var(--ink-3)] text-[11px] italic">
                  No opposition scorers stored yet — upload a new match against them and Claude will pull the scorers off the timeline.
                </span>
              </DetailRow>
            ) : null}

            <div className="pt-1 flex flex-wrap gap-1.5">
              {openProfile && (
                <button
                  type="button"
                  onClick={openProfile}
                  className="text-[11px] font-semibold rounded-md px-2.5 py-1"
                  style={{
                    background: `color-mix(in srgb, ${primary} 18%, var(--surface))`,
                    border: `1px solid color-mix(in srgb, ${primary} 40%, transparent)`,
                    color: 'var(--ink)',
                  }}
                >
                  Open full profile →
                </button>
              )}
              {onOpenStats && (
                <button
                  type="button"
                  onClick={() => onOpenStats(rival.id)}
                  className="text-[11px] font-semibold rounded-md px-2.5 py-1"
                  style={{
                    background: `linear-gradient(135deg, ${primary}, ${secondary})`,
                    border: `1px solid color-mix(in srgb, ${primary} 55%, transparent)`,
                    color: ink,
                  }}
                >
                  Deep stats →
                </button>
              )}
            </div>
          </div>
        )}
      </div>
      {userClubName && userClubName === rival.club_name && (
        <p className="text-[10px] text-[color:var(--ink-3)] mt-1 italic">
          That's your own club — the enrichment will look strange.
        </p>
      )}
    </>
  );
}

function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2 text-[12px]">
      <span
        className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-[color:var(--ink-3)]"
        style={{ minWidth: 88 }}
      >
        {label}
      </span>
      <span className="flex-1 min-w-0 leading-snug">{children}</span>
    </div>
  );
}

function clubInitials(name: string | null | undefined): string {
  if (!name) return '?';
  const words = name.split(/\s+/).filter(Boolean);
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return words.map((w) => w[0]).join('').slice(0, 3).toUpperCase();
}
