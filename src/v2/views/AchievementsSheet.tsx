import * as React from 'react';
import { Sheet } from '@/src/components/ui/Sheet';
import { useFetch } from '../hooks/useFetch';
import '../styles/sheets.css';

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

  return (
    <Sheet open={open} onClose={onClose} desktopWidth={500} ariaLabel="Achievements">
      <div className="bcast">
        <div className="rhero gold">
          <button type="button" className="bc-x" style={{ position: 'absolute', top: 12, right: 12 }} onClick={onClose} aria-label="Close">✕</button>
          <div className="emblem" aria-hidden>🎖️</div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="rt">Achievements</div>
            <div className="rs">{seasonName ?? 'Season'} · {unlocked.length} of {list.length} unlocked</div>
          </div>
        </div>

        {loading && list.length === 0 ? (
          <div className="hint" style={{ textAlign: 'center', padding: 18 }}>Loading…</div>
        ) : list.length === 0 ? (
          <div className="hint" style={{ textAlign: 'center', padding: 18 }}>
            No achievements to track yet — upload matches to unlock the first.
          </div>
        ) : (
          <div className="ach">
            {ordered.map((a) => {
              const ratio = a.target && a.target > 0 ? Math.min(1, (a.progress ?? 0) / a.target) : a.unlocked ? 1 : 0;
              return (
                <div className={'acard' + (a.unlocked ? '' : ' locked')} key={a.id}>
                  {a.unlocked && <span className="abadge" aria-hidden>★</span>}
                  <span className="ai" aria-hidden>{a.unlocked ? a.icon : '🔒'}</span>
                  <span className="an">{a.title}</span>
                  <span className="ad">{a.description}</span>
                  {!a.unlocked && a.target ? (
                    <div className="aprog"><i style={{ width: `${ratio * 100}%` }} /></div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Sheet>
  );
}
