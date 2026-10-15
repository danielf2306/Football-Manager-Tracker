import * as React from 'react';
import { useToast } from '../hooks/ToastProvider';
import { reloadTrophyOverrides } from '../lib/trophyImages';

/* ──────────────────────────────────────────────────────────────────────────
   CommonsTrophyPicker — "Find on Wikimedia" for one competition's trophy.

   Asks the server for candidate photos from Wikimedia Commons (all freely
   licensed), shows them as a grid, and stores the one the user picks.
   Thumbnails load straight from upload.wikimedia.org (allowed in the CSP),
   so browsing costs no Render bandwidth; only the chosen picture is
   downloaded once by the server and then served, cached, from the app.
   ────────────────────────────────────────────────────────────────────── */

type Candidate = {
  title: string;
  thumbUrl: string;
  width: number | null;
  height: number | null;
  license: string | null;
  artist: string | null;
  pageUrl: string | null;
};

export function CommonsTrophyPicker({
  competition,
  onPicked,
  compact,
}: {
  competition: string;
  onPicked?: () => void;
  /** Smaller button for dense rows. */
  compact?: boolean;
}) {
  const { showToast } = useToast();
  const [open, setOpen] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [items, setItems] = React.useState<Candidate[] | null>(null);
  const [saving, setSaving] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const r = await fetch(`/api/competitions/${encodeURIComponent(competition)}/trophy-candidates`);
      const j = await r.json().catch(() => null);
      if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`);
      setItems(Array.isArray(j?.candidates) ? j.candidates : []);
    } catch (e: any) {
      setError(e?.message || 'Search failed');
    } finally {
      setLoading(false);
    }
  }, [competition]);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next && items === null && !loading) void load();
  };

  const pick = async (c: Candidate) => {
    setSaving(c.title);
    try {
      const r = await fetch(`/api/competitions/${encodeURIComponent(competition)}/trophy-from-commons`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: c.title }),
      });
      const j = await r.json().catch(() => null);
      if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`);
      await reloadTrophyOverrides();
      showToast({ tone: 'success', message: `Trophy picture set for ${competition}` });
      setOpen(false);
      onPicked?.();
    } catch (e: any) {
      showToast({ tone: 'error', message: e?.message || 'Could not save the picture' });
    } finally {
      setSaving(null);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        style={{
          alignSelf: 'flex-start',
          height: compact ? 30 : 34,
          padding: '0 12px',
          borderRadius: 9,
          border: '1px solid var(--line)',
          background: open ? 'var(--surface-3)' : 'var(--surface-2)',
          color: 'var(--ink)',
          fontWeight: 800,
          fontSize: 12,
          cursor: 'pointer',
        }}
      >
        {open ? 'Close' : '🔎 Find trophy picture on Wikimedia'}
      </button>

      {open && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {loading && <div className="hint">Searching Wikimedia Commons…</div>}
          {error && <div className="hint" style={{ color: 'var(--neg)' }}>{error}</div>}
          {!loading && items && items.length === 0 && (
            <div className="hint">
              No trophy photos found for “{competition}” on Wikimedia Commons. Upload your own picture instead.
            </div>
          )}
          {items && items.length > 0 && (
            <>
              <div className="hint">
                Freely licensed photos from Wikimedia Commons. Pick the one that shows the cup — it replaces the current picture.
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(104px, 1fr))', gap: 8 }}>
                {items.map((c) => (
                  <button
                    key={c.title}
                    type="button"
                    onClick={() => pick(c)}
                    disabled={!!saving}
                    title={`${c.title}${c.license ? ` · ${c.license}` : ''}${c.artist ? ` · ${c.artist}` : ''}`}
                    style={{
                      display: 'flex', flexDirection: 'column', gap: 4, padding: 6, borderRadius: 10,
                      border: '1px solid var(--line-soft)', background: 'var(--surface-2)', color: 'var(--ink)',
                      cursor: saving ? 'wait' : 'pointer', opacity: saving && saving !== c.title ? 0.5 : 1,
                      textAlign: 'left',
                    }}
                  >
                    <span style={{ width: '100%', aspectRatio: '1 / 1', borderRadius: 7, overflow: 'hidden', background: 'var(--surface-3)', display: 'block' }}>
                      <img
                        src={c.thumbUrl}
                        alt={c.title.replace(/^File:/, '')}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        style={{ width: '100%', height: '100%', objectFit: 'contain' }}
                      />
                    </span>
                    <span style={{ fontSize: 9.5, fontWeight: 700, color: 'var(--ink-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {saving === c.title ? 'Saving…' : c.license ?? 'Free licence'}
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
