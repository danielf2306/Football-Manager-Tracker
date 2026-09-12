import * as React from 'react';
import { useToast } from '../hooks/ToastProvider';

/* ──────────────────────────────────────────────────────────────────────────
   RivalToggleButton — a small "Mark as rival / Unmark" pill that lives
   inside the club or manager profile sheet's hero. Fetches the save's
   rivals list on mount, resolves whether the given clubName /
   managerName is currently a rival, and toggles it in place.

   Any mutation dispatches `fm-rivals-updated` so the Settings panel and
   the HomeView rivals card refetch immediately without polling.
   ────────────────────────────────────────────────────────────────────── */

type RivalDto = {
  id: number;
  save_id: number;
  club_name: string | null;
  manager_name: string | null;
};

const RIVALS_EVENT = 'fm-rivals-updated';

const norm = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();

export function RivalToggleButton({
  saveId,
  clubName,
  managerName,
  tone,
}: {
  saveId: number | undefined;
  clubName?: string | null;
  managerName?: string | null;
  /** Foreground colour for the button label; defaults to the sheet's
   *  hero ink (whatever the caller has set in the surrounding style). */
  tone?: string;
}) {
  const [rivals, setRivals] = React.useState<RivalDto[] | null>(null);
  const [busy, setBusy] = React.useState(false);
  const { showToast } = useToast();

  const hasTarget = !!(clubName || managerName) && saveId != null;

  const refresh = React.useCallback(async () => {
    if (saveId == null) return;
    try {
      const res = await fetch(`/api/saves/${saveId}/rivals`);
      if (!res.ok) return;
      const j = (await res.json()) as { rivals: RivalDto[] };
      setRivals(j.rivals ?? []);
    } catch { /* offline — leave as-is */ }
  }, [saveId]);

  React.useEffect(() => {
    void refresh();
    const handler = () => { void refresh(); };
    window.addEventListener(RIVALS_EVENT, handler);
    return () => window.removeEventListener(RIVALS_EVENT, handler);
  }, [refresh]);

  const existing = React.useMemo(() => {
    if (!rivals) return null;
    return rivals.find((r) =>
      (!!clubName && norm(r.club_name) === norm(clubName))
      || (!!managerName && norm(r.manager_name) === norm(managerName)),
    ) ?? null;
  }, [rivals, clubName, managerName]);

  if (!hasTarget) return null;
  const isRival = !!existing;

  const toggle = async () => {
    if (saveId == null || busy) return;
    setBusy(true);
    try {
      if (isRival && existing) {
        const res = await fetch(`/api/rivals/${existing.id}`, { method: 'DELETE' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        showToast({ tone: 'success', message: 'Removed from rivals' });
      } else {
        const res = await fetch(`/api/saves/${saveId}/rivals`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            club_name: clubName || null,
            manager_name: managerName || null,
          }),
        });
        if (!res.ok) {
          const j = await res.json().catch(() => ({}));
          throw new Error(j.error || `HTTP ${res.status}`);
        }
        showToast({ tone: 'success', message: 'Marked as rival' });
      }
      try { window.dispatchEvent(new CustomEvent(RIVALS_EVENT)); } catch { /* SSR */ }
      await refresh();
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Toggle failed';
      showToast({ tone: 'error', message: msg });
    } finally {
      setBusy(false);
    }
  };

  const label = isRival ? '★ Rival' : '☆ Mark as rival';
  return (
    <button
      type="button"
      onClick={toggle}
      disabled={busy}
      className="text-[11px] font-semibold px-2.5 py-1 rounded-md transition-opacity disabled:opacity-50"
      style={{
        color: tone ?? 'inherit',
        background: isRival
          ? 'color-mix(in srgb, currentColor 18%, transparent)'
          : 'color-mix(in srgb, currentColor 8%, transparent)',
        border: '1px solid color-mix(in srgb, currentColor 35%, transparent)',
      }}
    >
      {busy ? '…' : label}
    </button>
  );
}

export { RIVALS_EVENT };
