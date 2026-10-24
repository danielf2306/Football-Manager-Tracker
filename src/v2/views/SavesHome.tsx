import * as React from 'react';
import { EmptyState } from '@/src/components/ui/EmptyState';
import { ConfirmDialog } from '@/src/components/ui/ConfirmDialog';
import { clubColorVars } from '@/src/lib/theme';
import { useFetch } from '../hooks/useFetch';
import { ClubCrest } from '../components/ClubCrest';
import type { Save, SaveLandingSummary } from '../types/api';
import { ClubFormSheet } from './ClubFormSheet';
import { CompareSavesSheet } from './CompareSavesSheet';
import { useToast } from '../hooks/ToastProvider';
import { usePreferences } from '../hooks/PreferencesProvider';
import { Globe, Map as MapIcon, Users, Scale, Settings as SettingsIcon, Plus } from 'lucide-react';
import '../styles/home.css';
import { gameVersionOf, gameVersionTabs } from '@/src/gameVersion';
import { GameVersionPicker } from '../components/GameVersionPicker';

const GAME_TAB_KEY = 'fm-v10-saves-game-tab';
function readGameTab(): string | null {
  try { return localStorage.getItem(GAME_TAB_KEY); } catch { return null; }
}
import '../styles/saves.css';

/* ──────────────────────────────────────────────────────────────────────────
   SavesHome — the cinematic save picker (Direction B).

   A night-stadium stage behind a search/sort header and a grid of cinematic
   per-club cards: crest, league position + points, recent form pips, the last
   result, and a season-progress bar. A drag-and-drop dropzone imports a save
   file. Card data comes from /api/saves/summaries.
   ────────────────────────────────────────────────────────────────────── */

export type SavesHomeProps = {
  saves: Save[];
  onOpenSave: (id: number) => void;
  onBack?: () => void;
  onOpenSettings?: () => void;
  /** Called after a save is archived, restored, or deleted so the parent can
   *  refetch its active-saves list (the grid + landing). */
  onSavesChanged?: () => void;
  /** Opens Career Universe — the cross-save summary. Omitted when there's
   *  nothing to summarise yet. */
  onOpenUniverse?: () => void;
  /** Opens the Career Atlas page (nations map + missing-info fixer). */
  onOpenAtlas?: () => void;
  /** Opens the Player Universe page — every tracked player across saves. */
  onOpenPlayers?: () => void;
};

type SortKey = 'recent' | 'name' | 'position';
const SORT_LABELS: Record<SortKey, string> = { recent: 'Recent', name: 'Name', position: 'Position' };
const SORT_ORDER: SortKey[] = ['recent', 'name', 'position'];

export function SavesHome({ saves, onOpenSave, onBack, onOpenSettings, onOpenUniverse, onOpenAtlas, onOpenPlayers, onSavesChanged }: SavesHomeProps) {
  const [creating, setCreating] = React.useState(false);
  const [comparing, setComparing] = React.useState(false);
  const { legacy } = usePreferences();
  // Broadcast swaps the emoji glyphs for line icons; Legacy keeps them.
  const ic = (emoji: React.ReactNode, icon: React.ReactNode) => (legacy ? emoji : icon);
  const [importing, setImporting] = React.useState(false);
  const [dragging, setDragging] = React.useState(false);
  const [query, setQuery] = React.useState('');
  const [sort, setSort] = React.useState<SortKey>('recent');
  const [showArchived, setShowArchived] = React.useState(false);
  const [busyId, setBusyId] = React.useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<Save | null>(null);
  const [renameTarget, setRenameTarget] = React.useState<Save | null>(null);
  const [renameValue, setRenameValue] = React.useState('');
  const [renameGame, setRenameGame] = React.useState('FM26');
  const fileRef = React.useRef<HTMLInputElement>(null);
  const { showToast } = useToast();
  const { data: summaries } = useFetch<Record<string, SaveLandingSummary | null>>(
    '/api/saves/summaries',
    { persistKey: 'saves:summaries' },
  );
  // Archived saves live behind the bottom "Archived" toggle. The active grid
  // (the `saves` prop) already excludes them server-side.
  const { data: allWithArchived, refetch: refetchArchived } = useFetch<Save[]>(
    '/api/saves?includeArchived=true',
    { persistKey: 'saves:all' },
  );
  const archived = React.useMemo(
    () => (allWithArchived ?? []).filter((s) => s.is_archived === 1),
    [allWithArchived],
  );

  const refreshAll = React.useCallback(() => {
    refetchArchived();
    onSavesChanged?.();
  }, [refetchArchived, onSavesChanged]);

  const setArchived = async (save: Save, value: boolean) => {
    if (busyId != null) return;
    setBusyId(save.id);
    try {
      const res = await fetch(`/api/saves/${save.id}/archive`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ archived: value }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      refreshAll();
      showToast({ tone: 'success', message: value ? 'Save archived' : 'Save restored' });
    } catch (e: any) {
      showToast({ tone: 'error', message: e.message || 'Could not update save' });
    } finally {
      setBusyId(null);
    }
  };

  const deleteArchived = async (save: Save) => {
    if (busyId != null) return;
    setBusyId(save.id);
    try {
      const res = await fetch(`/api/saves/${save.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      refreshAll();
      showToast({ tone: 'success', message: 'Save deleted' });
    } catch (e: any) {
      showToast({ tone: 'error', message: e.message || 'Could not delete save' });
    } finally {
      setBusyId(null);
      setDeleteTarget(null);
    }
  };

  const openRename = (save: Save) => {
    setRenameTarget(save);
    setRenameValue(save.name);
    setRenameGame(gameVersionOf(save));
  };

  const renameSave = async () => {
    const save = renameTarget;
    const name = renameValue.trim();
    if (!save || !name || busyId != null) return;
    const nameChanged = name !== save.name;
    const gameChanged = renameGame !== gameVersionOf(save);
    if (!nameChanged && !gameChanged) { setRenameTarget(null); return; }
    setBusyId(save.id);
    try {
      if (nameChanged) {
        const res = await fetch(`/api/saves/${save.id}/rename`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
      }
      if (gameChanged) {
        const res = await fetch(`/api/saves/${save.id}/game-version`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ gameVersion: renameGame }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
      }
      refreshAll();
      showToast({ tone: 'success', message: nameChanged ? `Save renamed to "${name}"` : `Moved to ${renameGame}` });
      setRenameTarget(null);
    } catch (e: any) {
      showToast({ tone: 'error', message: e.message || 'Could not rename save' });
    } finally {
      setBusyId(null);
    }
  };

  const handleImportFile = async (file: File) => {
    if (importing) return;
    setImporting(true);
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      const res = await fetch('/api/saves/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || `HTTP ${res.status}`);
      }
      const json = await res.json();
      showToast({ tone: 'success', message: 'Save imported' });
      refreshAll();
      if (json.saveId != null) onOpenSave(Number(json.saveId));
    } catch (e: any) {
      showToast({ tone: 'error', message: e.message || 'Invalid save file' });
    } finally {
      setImporting(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const f = e.dataTransfer.files?.[0];
    if (f) handleImportFile(f);
  };

  // Broadcast: FM26 / FM27 / All tabs over the grid. The pick is remembered;
  // a stale pick (no saves left in it) falls back to the newest version.
  const tabs = React.useMemo(() => gameVersionTabs(saves), [saves]);
  const [gameTab, setGameTab] = React.useState<string | null>(() => readGameTab());
  const activeTab = !legacy && tabs.length > 1 ? (tabs.some((t) => t.key === gameTab) ? gameTab! : tabs[0].key) : 'all';
  const pickTab = (k: string) => {
    setGameTab(k);
    try { localStorage.setItem(GAME_TAB_KEY, k); } catch { /* private mode */ }
  };

  const visible = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    const inTab = activeTab === 'all' ? saves : saves.filter((s) => gameVersionOf(s) === activeTab);
    const filtered = q
      ? inTab.filter((s) => `${s.team_name ?? ''} ${s.name} ${s.league_name ?? ''}`.toLowerCase().includes(q))
      : inTab.slice();
    const sumOf = (s: Save) => summaries?.[String(s.id)] ?? null;
    filtered.sort((a, b) => {
      if (sort === 'name') return (a.team_name ?? a.name).localeCompare(b.team_name ?? b.name);
      if (sort === 'position') {
        const pa = sumOf(a)?.position ?? 999;
        const pb = sumOf(b)?.position ?? 999;
        return pa - pb;
      }
      // recent: latest match first, then newest save
      const ta = a.last_match_at ? Date.parse(a.last_match_at) : 0;
      const tb = b.last_match_at ? Date.parse(b.last_match_at) : 0;
      return tb - ta || Date.parse(b.created_at) - Date.parse(a.created_at);
    });
    return filtered;
  }, [saves, query, sort, summaries, activeTab]);

  return (
    <div className={'fmsaves' + (legacy ? '' : ' sv-b')}>
      <div className="stage" aria-hidden />
      <div className="scr">
        <div className="sv-top">
          <div className="min-w-0">
            {onBack && (
              <button type="button" onClick={onBack} className="eyebrow" style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0, marginBottom: 6 }}>
                ← Back
              </button>
            )}
            {!legacy && !onBack && <div className="eyebrow sv-eyebrow">FM Stats Tracker</div>}
            <div className="ttl">My Saves</div>
            <div className="sub">
              {saves.length} {saves.length === 1 ? 'save' : 'saves'} tracked
              {!legacy && tabs.length > 2 && tabs.filter((t) => t.key !== 'all').map((t) => ` · ${t.count} in ${t.label}`).join('')}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            {onOpenUniverse && (
              <button type="button" className="iconbtn" onClick={onOpenUniverse} aria-label="Career Universe" title="Career Universe — every save at once">{ic('🌍', <Globe size={18} />)}</button>
            )}
            {onOpenAtlas && (
              <button
                type="button"
                className="iconbtn"
                onClick={onOpenAtlas}
                aria-label="Career Atlas"
                title="Career Atlas — every nation you've managed players from"
              >
                {ic('🌐', <MapIcon size={18} />)}
              </button>
            )}
            {onOpenPlayers && (
              <button
                type="button"
                className="iconbtn"
                onClick={onOpenPlayers}
                aria-label="Player Universe"
                title="Player Universe — every player, across every save"
              >
                {ic('👥', <Users size={18} />)}
              </button>
            )}
            {saves.length >= 2 && (
              <button type="button" className="iconbtn" onClick={() => setComparing(true)} aria-label="Compare saves" title="Compare saves">{ic('⚖', <Scale size={18} />)}</button>
            )}
            {onOpenSettings && (
              <button type="button" className="iconbtn" onClick={onOpenSettings} aria-label="Settings" title="Settings">{ic('⚙', <SettingsIcon size={18} />)}</button>
            )}
            <button type="button" className={'iconbtn' + (legacy ? '' : ' sv-new')} onClick={() => setCreating(true)} aria-label="New save" title="New save" style={{ fontSize: 20, lineHeight: 1 }}>{ic('+', <Plus size={20} />)}</button>
          </div>
        </div>

        {!legacy && saves.length > 0 && (
          <div className="sv-tabs" role="tablist" aria-label="Game version">
            {tabs.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={activeTab === t.key}
                className={activeTab === t.key ? 'on' : ''}
                onClick={() => pickTab(t.key)}
              >
                {t.label}<span className="n">{t.count}</span>
              </button>
            ))}
          </div>
        )}

        {saves.length > 0 && (
          <div className="search">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="var(--ink-4)" strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" /></svg>
            <input placeholder="Search saves…" value={query} onChange={(e) => setQuery(e.target.value)} />
            <button
              type="button"
              className="sortbtn"
              onClick={() => setSort((s) => SORT_ORDER[(SORT_ORDER.indexOf(s) + 1) % SORT_ORDER.length])}
              title="Change sort"
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 6h18M6 12h12M10 18h4" /></svg>
              {SORT_LABELS[sort]}
            </button>
          </div>
        )}

        {saves.length === 0 ? (
          <div className="empty">
            <EmptyState
              icon={<span>📁</span>}
              title="No saves yet"
              description="Create your first save, or drop a save file to import."
              cta={
                <button type="button" onClick={() => setCreating(true)} className="px-4 py-2 rounded-md text-sm text-white font-semibold" style={{ background: 'var(--accent-strong, var(--accent))' }}>
                  + New save
                </button>
              }
            />
          </div>
        ) : (
          <div className="list rise">
            {visible.map((s) => (
              <SaveCard
                key={s.id}
                save={s}
                summary={summaries?.[String(s.id)] ?? null}
                onOpen={() => onOpenSave(s.id)}
                onArchive={() => setArchived(s, true)}
                onRename={() => openRename(s)}
                busy={busyId === s.id}
                showGame={!legacy}
              />
            ))}
            <div
              className={'dropzone' + (dragging ? ' drag' : '')}
              onClick={() => fileRef.current?.click()}
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
              role="button"
              tabIndex={0}
            >
              <div className="ic">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><path d="M12 5v14M5 12h14" /></svg>
              </div>
              <div>
                <div className="t">{importing ? 'Importing…' : 'New save · drop a file to import'}</div>
                <div className="s">Start tracking another club</div>
              </div>
            </div>
          </div>
        )}

        {archived.length > 0 && (
          <div className="archzone">
            <button
              type="button"
              className="archtoggle"
              onClick={() => setShowArchived((v) => !v)}
              aria-expanded={showArchived}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <rect x="3" y="4" width="18" height="4" rx="1" /><path d="M5 8v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8M10 12h4" />
              </svg>
              Archived ({archived.length})
              <span className={'chev' + (showArchived ? ' open' : '')} aria-hidden>▾</span>
            </button>
            {showArchived && (
              <div className="archlist">
                {archived.map((s) => (
                  <div className="archrow" key={s.id}>
                    <ClubCrest name={s.team_name ?? s.name} size={36} radius={10} fontSize={12} />
                    <div className="min-w-0">
                      <div className="an">{s.team_name ?? s.name}</div>
                      <div className="as">{s.league_name ?? s.name} · {s.season_count} {s.season_count === 1 ? 'season' : 'seasons'}</div>
                    </div>
                    <div className="archact">
                      <button type="button" disabled={busyId === s.id} onClick={() => setArchived(s, false)}>Restore</button>
                      <button type="button" className="del" disabled={busyId === s.id} onClick={() => setDeleteTarget(s)} aria-label="Delete save">✕</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handleImportFile(f);
          }}
        />
      </div>

      <ClubFormSheet
        mode="new-save"
        open={creating}
        onClose={() => setCreating(false)}
        onCreated={(id) => {
          setCreating(false);
          onOpenSave(id);
          showToast({ tone: 'success', message: 'Save created' });
        }}
      />

      <ConfirmDialog
        open={deleteTarget != null}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && deleteArchived(deleteTarget)}
        tone="destructive"
        icon="🗑"
        title={`Delete ${deleteTarget?.team_name ?? deleteTarget?.name ?? 'save'}?`}
        description="This permanently removes the save and all its seasons, matches, and players. This cannot be undone."
        confirmLabel="Delete forever"
      />

      <ConfirmDialog
        open={renameTarget != null}
        onClose={() => setRenameTarget(null)}
        onConfirm={renameSave}
        tone="neutral"
        icon="✏️"
        title="Rename save"
        description={renameTarget?.team_name ? `${renameTarget.team_name} · save #${renameTarget.id}` : undefined}
        confirmLabel="Save"
      >
        <input
          autoFocus
          value={renameValue}
          maxLength={80}
          onChange={(e) => setRenameValue(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); renameSave(); } }}
          placeholder="Save name"
          aria-label="Save name"
          className="mt-3 w-full rounded-lg px-3 py-2 text-sm outline-none"
          style={{ background: 'var(--surface-2)', color: 'var(--ink)', border: '1px solid var(--line)' }}
        />
        <div className="mt-3">
          <div className="text-[10px] font-bold uppercase tracking-widest mb-1.5" style={{ color: 'var(--ink-3)' }}>Game</div>
          <GameVersionPicker value={renameGame} onChange={setRenameGame} />
        </div>
      </ConfirmDialog>

      <CompareSavesSheet open={comparing} saves={saves} onClose={() => setComparing(false)} />
    </div>
  );
}

function SaveCard({ save, summary, onOpen, onArchive, onRename, busy, showGame }: { save: Save; summary: SaveLandingSummary | null; onOpen: () => void; onArchive: () => void; onRename: () => void; busy: boolean; showGame?: boolean; key?: React.Key }) {
  const initials = clubInitials(save.team_name ?? save.name);
  // The save's own name leads the line, unless it is just the club name again.
  const saveName = save.name && save.name !== save.team_name ? save.name : null;
  const leagueLine = [saveName, save.league_name ?? summary?.league_name, summary?.season_name].filter(Boolean).join(' · ') || save.name;
  const pos = summary?.position != null ? ordinal(summary.position) : '—';
  const points = summary?.points != null ? summary.points : '—';
  const form = summary?.form ?? [];
  const last = summary?.last_result ?? null;
  const played = summary?.played ?? 0;
  const total = summary?.total ?? null;
  const pct = total && total > 0 ? Math.min(100, Math.round((played / total) * 100)) : null;

  return (
    <div className="savecard" style={clubColorVars(save.team_color, save.team_color_2)}>
      <button
        type="button"
        className="archbtn"
        disabled={busy}
        onClick={(e) => { e.stopPropagation(); onArchive(); }}
        aria-label="Archive save"
        title="Archive save"
      >
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <rect x="3" y="4" width="18" height="4" rx="1" /><path d="M5 8v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8M10 12h4" />
        </svg>
      </button>
      <button
        type="button"
        className="archbtn renamebtn"
        disabled={busy}
        onClick={(e) => { e.stopPropagation(); onRename(); }}
        aria-label="Rename save"
        title="Rename save"
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
        </svg>
      </button>
      <button type="button" className="bigsave" onClick={onOpen}>
      <div className="crow">
        <ClubCrest name={save.team_name ?? save.name} size={54} radius={14} fontSize={16} />
        <div className="min-w-0">
          <div className="nm">{save.team_name ?? save.name}</div>
          <div className="lg">{showGame && <span className="gv-chip">{gameVersionOf(save)}</span>}{leagueLine}</div>
        </div>
      </div>
      <div className="statrow">
        <div className="st"><div className="v">{pos}</div><div className="l">Position</div></div>
        <div className="st"><div className="v num">{points}</div><div className="l">Points</div></div>
        <div className="formmini">
          {form.length > 0
            ? form.map((r, i) => <i key={i} className={`fm-${r}`}>{r}</i>)
            : <span className="lg">No matches</span>}
        </div>
      </div>
      {last && (
        <div className="lastline">
          Last <span className="sc">{last.goals_for}–{last.goals_against}</span>
          {last.result === 'W' ? ' Won' : last.result === 'L' ? ' Lost' : ' Drew'} {last.venue === 'home' ? 'vs' : last.venue === 'neutral' ? 'v' : '@'} {last.opponent}
        </div>
      )}
      {pct != null ? (
        <>
          <div className="prog"><b style={{ width: `${pct}%` }} /></div>
          <div className="progl"><span>{played} of {total} played</span><span>{Math.max(0, (total as number) - played)} to go</span></div>
        </>
      ) : (
        <div className="progl" style={{ marginTop: 13 }}>
          <span>{save.season_count} {save.season_count === 1 ? 'season' : 'seasons'}</span>
          {save.last_match_at && <span>Last match {formatRelative(save.last_match_at)}</span>}
        </div>
      )}
      </button>
    </div>
  );
}

function ordinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

function clubInitials(name: string): string {
  if (!name) return '?';
  const words = name.split(/\s+/).filter(Boolean);
  if (words.length === 1) return words[0].slice(0, 4).toUpperCase();
  return words.map((w) => w[0]).join('').slice(0, 4).toUpperCase();
}

function formatRelative(iso: string): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return '';
  const days = Math.floor((Date.now() - then) / 86_400_000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo ago`;
  return `${Math.floor(months / 12)}y ago`;
}
