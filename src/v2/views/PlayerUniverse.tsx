import * as React from 'react';
import { useFetch } from '../hooks/useFetch';
import { PlayerAvatar } from '../components/PlayerAvatar';
import { PlayerProfileSheet, type PlayerSummary } from './PlayerProfileSheet';
import { playerDisplayName, usePlayerFullNameVersion } from '../lib/playerDisplay';
import { countryToFlag } from '../lib/countryFlags';
import { usePlayerPhotoVersion } from '../lib/playerPhotos';
import '../styles/sheets.css';
import '../styles/saves.css';

/* ──────────────────────────────────────────────────────────────────────────
   PlayerUniverse — the cross-save player library. Lists every player who
   has appeared in any tracked save's match, with a live search box, and
   opens the standard PlayerProfileSheet with saveId=null so the
   aggregates cover every save at once.

   Tapping a save row inside that profile hands the save id back to the
   parent (AppV2) so the same player's profile re-opens scoped to that
   save — a fast "drill in" without leaving the universe.
   ────────────────────────────────────────────────────────────────────── */

type UniversePlayer = {
  id: number;
  name: string;
  position: string | null;
  shirt_number: number | null;
  nation: string | null;
  second_nation: string | null;
  fm_id: string | null;
  is_youth: number;
  retired: number;
  matches: number;
  goals: number;
  assists: number;
  avg_rating: number | null;
  saves: number;
  has_photo: boolean;
};

export type PlayerUniverseProps = {
  onBack: () => void;
  /** Fired when the user picks "Open in save X" from inside the
   *  cross-save profile. AppV2 flips to that save and re-opens the
   *  player's regular profile there. */
  onOpenInSave: (saveId: number, playerName: string) => void;
  /** Fired when the user taps a match inside the cross-save profile.
   *  AppV2 flips to the match's save and opens MatchDetailSheet. */
  onOpenMatchInSave: (saveId: number, matchId: number) => void;
  /** Optional player to pre-select the moment the page mounts —
   *  used when a single-save profile hands off to Player Universe
   *  via the "View across all saves" button. */
  initialPlayerName?: string | null;
};

const SORT_OPTIONS = [
  { value: 'goals', label: 'Goals' },
  { value: 'apps', label: 'Apps' },
  { value: 'rating', label: 'Rating' },
  { value: 'saves', label: 'Saves' },
  { value: 'name', label: 'Name' },
] as const;

type SortKey = typeof SORT_OPTIONS[number]['value'];

export function PlayerUniverse({ onBack, onOpenInSave, onOpenMatchInSave, initialPlayerName }: PlayerUniverseProps) {
  usePlayerPhotoVersion();
  usePlayerFullNameVersion();
  const { data, loading, error } = useFetch<{ players: UniversePlayer[] }>('/api/players-universe', {
    persistKey: '/api/players-universe',
  });
  const [query, setQuery] = React.useState('');
  const [sortKey, setSortKey] = React.useState<SortKey>('goals');
  const [selected, setSelected] = React.useState<PlayerSummary | null>(null);

  const players = data?.players ?? [];

  // Pre-select the player the caller handed us via "View across all
  // saves". Runs once per initialPlayerName + loaded list — the effect
  // finds the row (or falls back to a bare-bones summary if the name
  // isn't in the list yet) and opens its cross-save profile.
  const preselectedRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!initialPlayerName) return;
    if (preselectedRef.current === initialPlayerName) return;
    // Wait for the list before matching a row, but fall back to a bare
    // summary if the fetch is still in flight after a beat — the
    // profile itself fetches by name so the row isn't strictly needed.
    const row = players.find((p) => p.name === initialPlayerName);
    if (!row && loading) return;
    preselectedRef.current = initialPlayerName;
    setSelected({
      name: initialPlayerName,
      position: row?.position ?? null,
      shirtNumber: row?.shirt_number ?? undefined,
    });
  }, [initialPlayerName, players, loading]);
  const shown = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = q ? players.filter((p) => {
      const dn = playerDisplayName(p.name).toLowerCase();
      return p.name.toLowerCase().includes(q) || dn.includes(q);
    }) : players.slice();
    list = list.slice().sort((a, b) => {
      switch (sortKey) {
        case 'apps': return b.matches - a.matches || b.goals - a.goals;
        case 'rating': return (b.avg_rating ?? 0) - (a.avg_rating ?? 0) || b.matches - a.matches;
        case 'saves': return b.saves - a.saves || b.goals - a.goals;
        case 'name': return a.name.localeCompare(b.name);
        case 'goals':
        default: return b.goals - a.goals || b.matches - a.matches;
      }
    });
    return list;
  }, [players, query, sortKey]);

  const openPlayer = (p: UniversePlayer) => {
    setSelected({
      name: p.name,
      position: p.position,
      shirtNumber: p.shirt_number ?? undefined,
    });
  };

  return (
    <div style={{ maxWidth: 880, width: '100%', margin: '0 auto' }}>
      <div className="bcast" style={{ gap: 14, padding: '16px 16px 48px', minWidth: 0 }}>
        <div>
          <button
            type="button"
            onClick={onBack}
            style={{
              background: 'none', border: 'none', padding: 0, cursor: 'pointer',
              fontSize: 11, fontWeight: 700, letterSpacing: '.14em', textTransform: 'uppercase', color: 'var(--ink-3)',
            }}
          >
            ← Back
          </button>
          <div style={{ marginTop: 8 }}>
            <div className="bc-title" style={{ fontSize: 24 }}>Player Universe</div>
            <div className="bc-desc">Every player you've managed, across every save</div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <div style={{ flex: 1, minWidth: 0, position: 'relative' }}>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search a player…"
              style={{
                width: '100%',
                background: 'var(--field)',
                border: '1px solid var(--line)',
                borderRadius: 10,
                padding: '10px 12px 10px 34px',
                fontSize: 14, color: 'var(--ink)',
                outline: 'none',
              }}
            />
            <svg
              width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--ink-4)" strokeWidth="2"
              style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)' }}
            >
              <circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" />
            </svg>
          </div>
          <select
            value={sortKey}
            onChange={(e) => setSortKey(e.target.value as SortKey)}
            style={{
              background: 'var(--surface-2)',
              border: '1px solid var(--line)',
              borderRadius: 10,
              padding: '10px 26px 10px 10px',
              fontSize: 12, fontWeight: 700, color: 'var(--ink-2)',
              cursor: 'pointer', appearance: 'none',
              backgroundImage: "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='10' height='6' viewBox='0 0 10 6'><path d='M1 1l4 4 4-4' fill='none' stroke='%236b7993' stroke-width='1.5'/></svg>\")",
              backgroundRepeat: 'no-repeat',
              backgroundPosition: 'right 8px center',
            }}
          >
            {SORT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>Sort · {o.label}</option>
            ))}
          </select>
        </div>

        {loading && !data && (
          <div className="hint" style={{ padding: 20, textAlign: 'center' }}>Loading…</div>
        )}
        {error && (
          <div className="hint" style={{ padding: 12, color: 'var(--neg)' }}>
            Failed to load: {error}
          </div>
        )}
        {!loading && shown.length === 0 && (
          <div className="hint" style={{ padding: 20, textAlign: 'center' }}>
            {query.trim() ? `No player matches "${query}".` : 'No tracked players yet — upload a match to get started.'}
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {shown.map((p, i) => (
            <button
              key={p.id}
              type="button"
              onClick={() => openPlayer(p)}
              className="fmx-press"
              style={{
                display: 'flex', alignItems: 'center', gap: 12,
                padding: '10px 12px',
                background: 'var(--surface-2)',
                border: '1px solid var(--line-soft)',
                borderRadius: 12,
                color: 'inherit', textAlign: 'left',
                font: 'inherit', cursor: 'pointer',
                minWidth: 0,
              }}
            >
              <span
                style={{
                  width: 22, fontSize: 11, fontWeight: 800,
                  color: 'var(--ink-4)', textAlign: 'center', flexShrink: 0,
                }}
              >
                {i + 1}
              </span>
              <PlayerAvatar playerId={p.id} name={p.name} shirtNumber={p.shirt_number} size={36} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13.5, fontWeight: 800, color: 'var(--ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {playerDisplayName(p.name)}
                  {p.nation && <span style={{ marginLeft: 6, fontSize: 13 }}>{countryToFlag(p.nation)}</span>}
                </div>
                <div style={{ fontSize: 10.5, color: 'var(--ink-3)', fontWeight: 700, marginTop: 1 }}>
                  {p.position ? `${p.position} · ` : ''}{p.matches} app{p.matches === 1 ? '' : 's'}
                  {' · '}{p.saves} save{p.saves === 1 ? '' : 's'}
                  {p.avg_rating != null && ` · ${p.avg_rating.toFixed(2)} avg`}
                </div>
              </div>
              <div className="fmx-num text-right" style={{ fontSize: 13, fontWeight: 800, flexShrink: 0 }}>
                <span style={{ color: 'var(--gold, #fbbf24)' }}>{p.goals}</span>
                <span style={{ fontSize: 9, color: 'var(--ink-3)', marginLeft: 3, letterSpacing: '.08em' }}>G</span>
                {p.assists > 0 && (
                  <>
                    {' '}
                    <span style={{ color: 'var(--accent, #3b6ff5)' }}>{p.assists}</span>
                    <span style={{ fontSize: 9, color: 'var(--ink-3)', marginLeft: 3, letterSpacing: '.08em' }}>A</span>
                  </>
                )}
              </div>
            </button>
          ))}
        </div>
      </div>

      <PlayerProfileSheet
        player={selected}
        saveId={null}
        onClose={() => setSelected(null)}
        onOpenInSave={(saveId) => {
          if (!selected) return;
          const name = selected.name;
          setSelected(null);
          onOpenInSave(saveId, name);
        }}
        onOpenMatch={(matchId, saveId) => {
          // Match rows in cross-save mode always come with their save_id;
          // hand off to AppV2, which activates that save and queues the
          // matchId in pendingPushNav so SaveScope opens the sheet.
          if (saveId == null) return;
          setSelected(null);
          onOpenMatchInSave(saveId, matchId);
        }}
      />
    </div>
  );
}
