import * as React from 'react';
import { Sheet } from '@/src/components/ui/Sheet';
import { useFetch } from '../hooks/useFetch';
import { usePreferences } from '../hooks/PreferencesProvider';
import '../styles/sheets.css';
import '../styles/home.css';

/** The server names each badge's icon (lucide-style keys); show it as an
 *  emoji. Anything unknown (or already an emoji) passes through. */
const ICON: Record<string, string> = {
  trophy: '🏆', flame: '🔥', shield: '🛡️', target: '🎯', 'trending-up': '📈',
  zap: '⚡', star: '⭐', award: '🏅', home: '🏠', activity: '⚽',
};
const iconOf = (k: string) => ICON[k] ?? k;
type Filter = 'all' | 'unlocked' | 'progress' | 'locked';

/* ──────────────────────────────────────────────────────────────────────────
   AchievementsSheet — V9's achievements, in the Broadcast gold layout: a record
   hero + a grid of achievement cards (earned in gold with a ★, locked dimmed
   with a progress bar). Same /api/seasons/:id/achievements fetch + props.
   ────────────────────────────────────────────────────────────────────── */

type Achievement = {
  id: string;
  title: string;
  description: string;
  icon: string;
  unlocked: boolean;
  progress?: number;
  target?: number;
  date?: string;
};

type Response = { achievements?: Achievement[] } | Achievement[];

export type AchievementsSheetProps = {
  open: boolean;
  seasonId: number | null;
  seasonName: string | null;
  onClose: () => void;
};

export function AchievementsSheet({
  open,
  seasonId,
  seasonName,
  onClose,
}: AchievementsSheetProps) {
  const url = open && seasonId != null ? `/api/seasons/${seasonId}/achievements` : null;
  const { data, loading } = useFetch<Response>(url, { persistKey: url ?? undefined });
  const list = React.useMemo<Achievement[]>(() => {
    if (!data) return [];
    if (Array.isArray(data)) return data;
    return data.achievements ?? [];
  }, [data]);

  const unlocked = list.filter((a) => a.unlocked);
  const inProgress = list.filter((a) => !a.unlocked && (a.progress ?? 0) > 0);
  const locked = list.filter((a) => !a.unlocked && (a.progress ?? 0) === 0);
  const ordered = [...unlocked, ...inProgress, ...locked];
  const { legacy } = usePreferences();
  const [filter, setFilter] = React.useState<Filter>('all');
  const shown = legacy || filter === 'all' ? ordered : filter === 'unlocked' ? unlocked : filter === 'progress' ? inProgress : locked;
  const pct = list.length > 0 ? (unlocked.length / list.length) * 100 : 0;

  return (
    <Sheet open={open} onClose={onClose} desktopWidth={500} ariaLabel="Achievements">
      <div className="bcast">
        <div className="rhero gold">
          <button type="button" className="bc-x" style={{ position: 'absolute', top: 12, right: 12 }} onClick={onClose} aria-label="Close">✕</button>
          <div className="emblem" aria-hidden>🎖️</div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="rt">Achievements</div>
            <div className="rs">
              {seasonName ?? 'Season'} · {unlocked.length} of {list.length} unlocked
              {!legacy && inProgress.length > 0 ? ` · ${inProgress.length} in progress` : ''}
            </div>
            {!legacy && list.length > 0 && (
              <div className="ach-bar" role="img" aria-label={`${unlocked.length} of ${list.length} unlocked`}><i style={{ width: `${pct}%` }} /></div>
            )}
          </div>
        </div>

        {loading && list.length === 0 ? (
          <div className="hint" style={{ textAlign: 'center', padding: 18 }}>Loading…</div>
        ) : list.length === 0 ? (
          <div className="hint" style={{ textAlign: 'center', padding: 18 }}>
            No achievements to track yet — upload matches to unlock the first.
          </div>
        ) : (
          <>
          {!legacy && (
            <div className="ach-chips" role="tablist" aria-label="Filter achievements">
              {([['all', 'All', list.length], ['unlocked', 'Unlocked', unlocked.length], ['progress', 'In progress', inProgress.length], ['locked', 'Locked', locked.length]] as Array<[Filter, string, number]>).map(([k, l, n]) => (
                <button key={k} type="button" role="tab" aria-selected={filter === k} className={'ach-chip' + (filter === k ? ' on' : '')} onClick={() => setFilter(k)}>
                  {l} · {n}
                </button>
              ))}
            </div>
          )}
          <div className="ach">
            {shown.map((a) => {
              const ratio = a.target && a.target > 0 ? Math.min(1, (a.progress ?? 0) / a.target) : a.unlocked ? 1 : 0;
              const going = !a.unlocked && (a.progress ?? 0) > 0;
              if (!legacy) {
                return (
                  <div className={'acard' + (a.unlocked ? '' : going ? ' going' : ' locked')} key={a.id}>
                    {a.unlocked && <span className="abadge" aria-hidden>★</span>}
                    <span className="ai" aria-hidden>{a.unlocked || going ? iconOf(a.icon) : '🔒'}</span>
                    <span className="an">{a.title}</span>
                    <span className="ad">{a.description}</span>
                    {!a.unlocked && a.target ? (
                      <>
                        <div className="ach-n"><span>{a.progress ?? 0} / {a.target}</span><span>{Math.round(ratio * 100)}%</span></div>
                        <div className="aprog ach-p"><i style={{ width: `${ratio * 100}%` }} /></div>
                      </>
                    ) : null}
                  </div>
                );
              }
              return (
                <div className={'acard' + (a.unlocked ? '' : ' locked')} key={a.id}>
                  {a.unlocked && <span className="abadge" aria-hidden>★</span>}
                  <span className="ai" aria-hidden>{a.unlocked ? iconOf(a.icon) : '🔒'}</span>
                  <span className="an">{a.title}</span>
                  <span className="ad">{a.description}</span>
                  {!a.unlocked && a.target ? (
                    <div className="aprog"><i style={{ width: `${ratio * 100}%` }} /></div>
                  ) : null}
                </div>
              );
            })}
          </div>
          </>
        )}
      </div>
    </Sheet>
  );
}
