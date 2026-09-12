import * as React from 'react';
import { RIVALS_EVENT } from './RivalToggleButton';

/* ──────────────────────────────────────────────────────────────────────────
   RivalsHomeSection — a compact card at the top of the Home tab that
   surfaces the save's configured rivals. Each row shows the club or
   manager the user picked, and (when it's a club we've played) our
   head-to-head record against them. An empty list nudges to Settings
   with a one-tap link.

   Listens for `fm-rivals-updated` so the list stays in sync with the
   toggle buttons on the club / manager profile sheets.
   ────────────────────────────────────────────────────────────────────── */

type RivalDto = {
  id: number;
  save_id: number;
  club_name: string | null;
  manager_name: string | null;
};

type H2HRecord = {
  totalMatches: number;
  wins: number;
  draws: number;
  losses: number;
};

export function RivalsHomeSection({
  saveId,
  clubName,
  onSelectTeam,
  onSelectManager,
  onOpenSettings,
}: {
  saveId: number;
  clubName: string | null;
  onSelectTeam?: (teamName: string) => void;
  onSelectManager?: (managerName: string) => void;
  onOpenSettings?: () => void;
}) {
  const [rivals, setRivals] = React.useState<RivalDto[] | null>(null);
  const [records, setRecords] = React.useState<Map<string, H2HRecord>>(new Map());

  const load = React.useCallback(async () => {
    try {
      const res = await fetch(`/api/saves/${saveId}/rivals`);
      if (!res.ok) return;
      const j = (await res.json()) as { rivals: RivalDto[] };
      setRivals(j.rivals ?? []);
    } catch { /* offline — keep prior */ }
  }, [saveId]);

  React.useEffect(() => {
    void load();
    const handler = () => { void load(); };
    window.addEventListener(RIVALS_EVENT, handler);
    return () => window.removeEventListener(RIVALS_EVENT, handler);
  }, [load]);

  // Best-effort H2H fetch per club rival — the endpoint is scoped to the
  // active save so we only see meetings in this timeline. Fire-and-
  // forget; a rival with no matches shows a "No meetings yet" hint.
  React.useEffect(() => {
    if (!rivals || !clubName) return;
    let cancelled = false;
    const nextRecords = new Map(records);
    (async () => {
      for (const r of rivals) {
        if (!r.club_name) continue;
        const key = `club:${r.club_name}`;
        if (nextRecords.has(key)) continue;
        try {
          const url = `/api/teams/${encodeURIComponent(clubName)}/opponents/${encodeURIComponent(r.club_name)}?saveId=${saveId}`;
          const res = await fetch(url);
          if (!res.ok) continue;
          const j = (await res.json()) as { record?: H2HRecord };
          if (j.record) {
            nextRecords.set(key, j.record);
            if (!cancelled) setRecords(new Map(nextRecords));
          }
        } catch { /* offline */ }
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rivals, clubName, saveId]);

  if (rivals == null) return null;

  return (
    <section
      className="rounded-lg p-3 mt-3"
      style={{
        background: 'var(--surface-2, var(--surface))',
        border: '1px solid var(--line-soft)',
      }}
    >
      <div className="flex items-center justify-between gap-2 mb-2">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-[color:var(--ink-3)]">
          Rivals · {rivals.length}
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
      ) : (
        <ul className="space-y-1.5">
          {rivals.map((r) => {
            const clubKey = r.club_name ? `club:${r.club_name}` : null;
            const rec = clubKey ? records.get(clubKey) ?? null : null;
            const targetClub = r.club_name;
            const targetManager = r.manager_name;
            const onTap = targetClub && onSelectTeam
              ? () => onSelectTeam(targetClub)
              : targetManager && onSelectManager
                ? () => onSelectManager(targetManager)
                : undefined;
            return (
              <li key={r.id}>
                <button
                  type="button"
                  onClick={onTap}
                  disabled={!onTap}
                  className="w-full flex items-center gap-2 rounded-md px-2.5 py-1.5 text-left transition-colors"
                  style={{
                    background: 'color-mix(in srgb, var(--team, #2563eb) 6%, transparent)',
                    border: '1px solid color-mix(in srgb, var(--team, #2563eb) 22%, transparent)',
                    cursor: onTap ? 'pointer' : 'default',
                  }}
                >
                  <span className="text-[14px]" aria-hidden>⚔️</span>
                  <div className="min-w-0 flex-1 leading-tight">
                    <p className="text-[13px] font-semibold text-[color:var(--ink)] truncate">
                      {targetClub ?? targetManager}
                    </p>
                    {targetClub && targetManager && (
                      <p className="text-[10px] text-[color:var(--ink-3)] truncate">
                        Manager: {targetManager}
                      </p>
                    )}
                  </div>
                  {rec ? (
                    <span
                      className="shrink-0 text-[10px] font-semibold tabular-nums px-1.5 py-0.5 rounded"
                      style={{
                        background: 'var(--surface)',
                        border: '1px solid var(--line)',
                        color: 'var(--ink-2)',
                      }}
                    >
                      {rec.wins}W · {rec.draws}D · {rec.losses}L
                    </span>
                  ) : targetClub ? (
                    <span className="shrink-0 text-[10px] text-[color:var(--ink-3)] italic">
                      No meetings
                    </span>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
