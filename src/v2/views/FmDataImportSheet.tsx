import * as React from 'react';
import { Sheet, SheetTitle, SheetDescription } from '@/src/components/ui/Sheet';
import { useToast } from '../hooks/ToastProvider';
import { upsertPlayerPhoto } from '../lib/playerPhotos';
import '../styles/sheets.css';

/* ──────────────────────────────────────────────────────────────────────────
   FmDataImportSheet — bulk import from Football Manager's Squad export
   and from a facepack folder.

   Two independent flows:

   1. FM IDs — user pastes rows of "Name<tab>UID" (that's the format
      you get when you paste FM's clipboard export of a squad view
      with the Unique ID column visible). We POST them to
      /api/admin/import-fm-ids, which name-matches to our players
      and stores each fm_id.

   2. Photos — user picks multiple image files off a facepack folder.
      Each file is expected to be named "<fm_id>.png" (or .jpg / .webp).
      We downsize each on the fly to 128 px WEBP, then POST the batch
      to /api/admin/import-photos-by-fm-id, which finds the tracker
      player with that fm_id and stores the photo.

   Both flows are safe to re-run: existing photos are never
   overwritten (server-side ON CONFLICT DO NOTHING).
   ────────────────────────────────────────────────────────────────────── */

type IdMapResult = {
  matched: Array<{ name: string; fm_id: number; player_id: number }>;
  unmatched: Array<{ name: string; fm_id: number; reason: string }>;
};

type PhotoResult = {
  imported: number[];
  skipped_existing: number[];
  unmapped: number[];
  failed: Array<{ fm_id: number; reason: string }>;
};

export function FmDataImportSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} ariaLabel="Import from FM">
      <div className="bcast" style={{ padding: '10px 14px 20px' }}>
        <SheetTitle>Import from FM</SheetTitle>
        <SheetDescription>
          One-time setup so photos from your Football Manager facepack land on the right players.
        </SheetDescription>
        <IdMapperPanel />
        <PhotoUploaderPanel />
      </div>
    </Sheet>
  );
}

/* ── Step 1 ─ Paste a Squad export from FM (Name + UID) ─────────────── */
function IdMapperPanel() {
  const { showToast } = useToast();
  const [text, setText] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [result, setResult] = React.useState<IdMapResult | null>(null);

  const parseRows = (raw: string): Array<{ name: string; fm_id: number }> => {
    const rows: Array<{ name: string; fm_id: number }> = [];
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      // Split on tab first (FM's clipboard format), then fall back to any
      // whitespace ≥ 2 chars, then comma.
      const parts = /\t/.test(trimmed)
        ? trimmed.split('\t').map((s) => s.trim()).filter(Boolean)
        : trimmed.includes(',')
          ? trimmed.split(',').map((s) => s.trim()).filter(Boolean)
          : trimmed.split(/\s{2,}/).map((s) => s.trim()).filter(Boolean);
      if (parts.length < 2) continue;
      // Pick the one part that's a pure integer (the UID) and treat every
      // other cell that looks like a name as a candidate.
      const numericIdx = parts.findIndex((p) => /^\d{4,}$/.test(p));
      if (numericIdx < 0) continue;
      const fmId = Number(parts[numericIdx]);
      // The most name-like cell is the longest non-numeric one.
      const name = parts
        .filter((_, i) => i !== numericIdx)
        .filter((p) => !/^\d+$/.test(p))
        .sort((a, b) => b.length - a.length)[0];
      if (!name) continue;
      rows.push({ name, fm_id: fmId });
    }
    return rows;
  };

  const run = async () => {
    const rows = parseRows(text);
    if (rows.length === 0) {
      showToast({ tone: 'error', message: 'Could not parse any rows — paste FM squad export with UID column' });
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/admin/import-fm-ids', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rows }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Import failed');
      const j = (await res.json()) as IdMapResult;
      setResult(j);
      showToast({ tone: 'success', message: `${j.matched.length} matched, ${j.unmatched.length} skipped` });
    } catch (err: unknown) {
      showToast({ tone: 'error', message: err instanceof Error ? err.message : 'Import failed' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="panel" style={{ marginTop: 12 }}>
      <div className="ph"><span className="pt">Step 1<span className="ct">FM ID mapping</span></span></div>
      <div style={{ padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ fontSize: 11, color: 'var(--ink-3)', lineHeight: 1.4 }}>
          In FM: open Squad → add a "Unique ID" column via the column
          picker → Ctrl+A → Ctrl+C → paste below. We keep only two
          cells per row (name + numeric UID) and match to your tracker
          players by name.
        </div>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Yildiz	19012345&#10;Trossard	158761&#10;…"
          rows={8}
          style={{
            width: '100%', padding: 10, borderRadius: 10,
            border: '1px solid var(--line)', background: 'var(--field, var(--surface-2))',
            color: 'var(--ink)', font: '13px/1.4 var(--font-mono, monospace)',
            resize: 'vertical',
          }}
        />
        <button
          type="button"
          onClick={run}
          disabled={busy || !text.trim()}
          style={{
            height: 38, padding: '0 12px', borderRadius: 10,
            border: 'none', background: 'var(--team, #2563eb)',
            color: '#fff', fontWeight: 700,
            cursor: busy ? 'not-allowed' : 'pointer',
            opacity: busy || !text.trim() ? 0.5 : 1,
          }}
        >
          {busy ? 'Matching…' : 'Match and save FM IDs'}
        </button>
        {result && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
            <div style={{ color: 'var(--pos)' }}>
              Matched: {result.matched.length}
            </div>
            {result.unmatched.length > 0 && (
              <details style={{ color: 'var(--neg)' }}>
                <summary>Unmatched: {result.unmatched.length}</summary>
                <ul style={{ marginTop: 6, paddingLeft: 18, color: 'var(--ink-3)' }}>
                  {result.unmatched.slice(0, 30).map((u, i) => (
                    <li key={i}>{u.name} — {u.reason}</li>
                  ))}
                  {result.unmatched.length > 30 && <li>…and {result.unmatched.length - 30} more.</li>}
                </ul>
              </details>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/* ── Step 2 ─ Pick photos from a facepack (files named <fm_id>.png) ─── */
function PhotoUploaderPanel() {
  const { showToast } = useToast();
  const [busy, setBusy] = React.useState(false);
  const [progress, setProgress] = React.useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = React.useState<PhotoResult | null>(null);
  const fileRef = React.useRef<HTMLInputElement | null>(null);

  const run = async (files: File[]) => {
    if (files.length === 0) return;
    setResult(null);
    setBusy(true);
    setProgress({ done: 0, total: files.length });
    const photos: Array<{ fm_id: number; photo_data_url: string }> = [];
    for (const [i, file] of files.entries()) {
      setProgress({ done: i, total: files.length });
      const base = file.name.replace(/\.[^.]+$/, '');
      const fmId = Number(base);
      if (!Number.isInteger(fmId) || fmId <= 0) continue;
      try {
        const dataUrl = await downsizeToWebp(file, 128);
        photos.push({ fm_id: fmId, photo_data_url: dataUrl });
      } catch { /* skip broken files silently */ }
    }
    setProgress({ done: files.length, total: files.length });
    // Ship in batches so the request stays small on very large uploads.
    const BATCH = 40;
    const combined: PhotoResult = { imported: [], skipped_existing: [], unmapped: [], failed: [] };
    try {
      for (let i = 0; i < photos.length; i += BATCH) {
        const slice = photos.slice(i, i + BATCH);
        const res = await fetch('/api/admin/import-photos-by-fm-id', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ photos: slice }),
        });
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Batch failed');
        const j = (await res.json()) as PhotoResult;
        combined.imported.push(...j.imported);
        combined.skipped_existing.push(...j.skipped_existing);
        combined.unmapped.push(...j.unmapped);
        combined.failed.push(...j.failed);
        for (const [pid, url] of j.imported.map((pid, idx) => [pid, slice[idx].photo_data_url] as const)) {
          upsertPlayerPhoto(pid, url);
        }
      }
      setResult(combined);
      showToast({
        tone: 'success',
        message: `${combined.imported.length} imported, ${combined.skipped_existing.length} kept, ${combined.unmapped.length} unmapped`,
      });
    } catch (err: unknown) {
      showToast({ tone: 'error', message: err instanceof Error ? err.message : 'Upload failed' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="panel" style={{ marginTop: 12 }}>
      <div className="ph"><span className="pt">Step 2<span className="ct">facepack upload</span></span></div>
      <div style={{ padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ fontSize: 11, color: 'var(--ink-3)', lineHeight: 1.4 }}>
          Pick every file in your{' '}
          <code>graphics/pictures/players/</code> folder that matches a
          player we know. Files must be named{' '}
          <code>{'<fm_id>.png'}</code> (or .jpg/.webp). Each is
          downsized to 128 px WEBP before upload; existing photos are
          preserved.
        </div>
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={busy}
          style={{
            height: 38, padding: '0 12px', borderRadius: 10,
            border: 'none', background: 'var(--team, #2563eb)',
            color: '#fff', fontWeight: 700,
            cursor: busy ? 'not-allowed' : 'pointer',
            opacity: busy ? 0.5 : 1,
          }}
        >
          {busy
            ? `Uploading… ${progress ? `${progress.done}/${progress.total}` : ''}`
            : 'Choose facepack files'}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          multiple
          onChange={(e) => {
            const files: File[] = e.target.files ? Array.from(e.target.files) : [];
            e.target.value = '';
            void run(files);
          }}
          style={{ display: 'none' }}
        />
        {result && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
            <div style={{ color: 'var(--pos)' }}>Imported: {result.imported.length}</div>
            <div style={{ color: 'var(--ink-3)' }}>Kept existing: {result.skipped_existing.length}</div>
            {result.unmapped.length > 0 && (
              <details style={{ color: 'var(--ink-3)' }}>
                <summary>Unmapped FM IDs (no tracker player found): {result.unmapped.length}</summary>
                <div style={{ marginTop: 6, fontFamily: 'var(--font-mono, monospace)', fontSize: 11 }}>
                  {result.unmapped.slice(0, 40).join(', ')}
                  {result.unmapped.length > 40 && `, …and ${result.unmapped.length - 40} more`}
                </div>
              </details>
            )}
            {result.failed.length > 0 && (
              <details style={{ color: 'var(--neg)' }}>
                <summary>Failed: {result.failed.length}</summary>
                <ul style={{ marginTop: 6, paddingLeft: 18, color: 'var(--ink-3)' }}>
                  {result.failed.slice(0, 30).map((f, i) => (
                    <li key={i}>#{f.fm_id} — {f.reason}</li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

async function downsizeToWebp(file: File, maxDim: number): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('could not decode image'));
      el.src = url;
    });
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas 2d unavailable');
    ctx.drawImage(img, 0, 0, w, h);
    const dataUrl = canvas.toDataURL('image/webp', 0.82);
    if (!dataUrl.startsWith('data:image/webp')) {
      return canvas.toDataURL('image/jpeg', 0.82);
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(url);
  }
}
