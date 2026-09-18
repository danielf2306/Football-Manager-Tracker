import * as React from 'react';
import { useFetch } from '../hooks/useFetch';
import { Toggle } from './Toggle';
import { playerDisplayName } from '../lib/playerDisplay';

/* ──────────────────────────────────────────────────────────────────────────
   MissingDataBadge — V9-style top-bar alert.

   Shows a red "!" with a count badge whenever the save has active (non-
   retired) players that appear in matches but are missing their position,
   shirt number, birth date, or transfer history. Clicking opens a popover
   list; clicking a player in the popover fires `onSelectPlayer` so the
   parent can open the EditPlayerSheet for them.
   ────────────────────────────────────────────────────────────────────── */

export type MissingDataPlayer = {
  id: number | null;
  name: string;
  position: string | null;
  shirt_number: number | null;
  birth_date: string | null;
  apps: number;
  goals: number;
  assists: number;
  transfer_count: number;
  muted: boolean;
  missing: Array<'position' | 'shirt' | 'birthDate' | 'transfers'>;
};

const TAG_LABEL: Record<MissingDataPlayer['missing'][number], string> = {
  position: 'No Pos',
  shirt: 'No #',
  birthDate: 'No DOB',
  transfers: 'No Transfer',
};

export function MissingDataBadge({
  saveId,
  onSelectPlayer,
}: {
  saveId: number;
  onSelectPlayer: (player: { id: number | null; name: string; position: string | null }) => void;
}) {
  const { data, refetch } = useFetch<{ players: MissingDataPlayer[] }>(
    `/api/saves/${saveId}/players-missing-data`,
  );
  const [open, setOpen] = React.useState(false);
  const players = data?.players ?? [];
  const active = players.filter((p) => !p.muted);
  const muted = players.filter((p) => p.muted);
  // Active players first, muted ones (greyed, toggle off) after for un-muting.
  const ordered = [...active, ...muted];

  const toggleMute = React.useCallback(
    async (name: string, nextMuted: boolean) => {
      try {
        await fetch(`/api/players/${encodeURIComponent(name)}/mute-alerts`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ muted: nextMuted }),
        });
        await refetch();
      } catch {
        /* ignore */
      }
    },
    [refetch],
  );

  // Refetch whenever the popover opens so an edit that just closed the
  // sheet immediately reflects in the count.
  React.useEffect(() => {
    if (open) refetch();
  }, [open, refetch]);

  // Only active (non-muted) players drive the badge; if all are muted there's
  // nothing to action.
  if (active.length === 0) return null;

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={`${active.length} players missing data`}
        title={`${active.length} players missing position, shirt #, birth date, or transfer history`}
        className="shrink-0 relative w-8 h-8 md:w-9 md:h-9 rounded-lg bg-rose-500/10 border border-rose-500/40 text-rose-300 hover:text-[color:var(--ink)] hover:bg-rose-500/20 flex items-center justify-center font-bold"
      >
        !
        <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[var(--neg)] text-on-dark text-[9px] font-bold flex items-center justify-center tabular-nums">
          {active.length > 99 ? '99+' : active.length}
        </span>
      </button>

      {open && (
        <>
          {/* Backdrop to close on outside click. */}
          <div
            className="fixed inset-0 z-40"
            onClick={() => setOpen(false)}
            aria-hidden="true"
          />
          <div
            role="dialog"
            aria-label="Players missing data"
            // Pinned to the viewport instead of the trigger's parent so
            // the popover always fits on-screen. A right-anchored
            // fixed position with a viewport-clamped width keeps it
            // inside the safe-area on every phone width (the user
            // reported the previous absolute+right-0 popover was
            // bleeding off the left edge on their device).
            className="fixed z-50 max-h-[70vh] overflow-hidden rounded-2xl bg-[var(--surface)] border border-rose-500/30 shadow-2xl shadow-black/60"
            style={{
              top: 'calc(env(safe-area-inset-top, 0px) + 60px)',
              right: 'max(env(safe-area-inset-right, 0px), 12px)',
              width: 'min(320px, calc(100vw - 24px))',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-[color:var(--line)] flex items-center justify-between">
              <p className="text-sm font-bold text-rose-300">
                Missing data · {active.length}
              </p>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close"
                className="text-[color:var(--ink-3)] hover:text-[color:var(--ink)] text-base leading-none"
              >
                ✕
              </button>
            </div>
            <ul className="overflow-y-auto max-h-[60vh] divide-y divide-[color:var(--line)]">
              {ordered.map((p) => (
                <li
                  key={p.id ?? p.name}
                  className={
                    'px-4 py-2.5 flex items-center gap-2.5 ' + (p.muted ? 'opacity-50' : '')
                  }
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelectPlayer({
                        id: p.id,
                        name: p.name,
                        position: p.position,
                      });
                      setOpen(false);
                    }}
                    className="min-w-0 flex-1 flex flex-col gap-1 text-left rounded-md -mx-1 px-1 py-0.5 hover:bg-[#1a1a26]"
                  >
                    {/* Name + stats on their own row so the full surname is
                       always visible — previous layout put the missing-data
                       chips in the same flex row, which squeezed long names
                       down to a single letter once 4 chips were present. */}
                    <p
                      className={
                        'text-sm text-[color:var(--ink)] truncate ' +
                        (p.muted ? 'line-through decoration-[color:var(--ink-4)]' : '')
                      }
                    >
                      {playerDisplayName(p.name)}
                    </p>
                    <p className="text-[10px] text-[color:var(--ink-3)] tabular-nums">
                      {p.apps} apps · {p.goals}G {p.assists}A
                    </p>
                    <div className="flex flex-wrap gap-1 mt-0.5">
                      {p.missing.map((m) => (
                        <span
                          key={m}
                          className="text-[9px] uppercase tracking-wider font-semibold text-rose-300 bg-rose-500/15 border border-rose-500/30 rounded px-1.5 py-0.5"
                        >
                          {TAG_LABEL[m]}
                        </span>
                      ))}
                    </div>
                  </button>
                  <Toggle
                    size="sm"
                    checked={!p.muted}
                    onChange={(next) => toggleMute(p.name, !next)}
                    ariaLabel={p.muted ? `Show ${p.name} in alerts` : `Mute ${p.name} in alerts`}
                  />
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
    </div>
  );
}
