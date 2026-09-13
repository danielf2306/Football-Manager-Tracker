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
        <FullNamePanel />
        <SortedSheetPanel />
        <IdMapperPanel />
        <PhotoUploaderPanel />
      </div>
    </Sheet>
  );
}

/* ── Step 0.5 ─ Paste the sorted TSV (id/full_name/status) ──────────── */
function SortedSheetPanel() {
  const { showToast } = useToast();
  const [text, setText] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [result, setResult] = React.useState<{ updated: number; not_found: number[] } | null>(null);

  const parseRows = (raw: string): Array<{ id: number; full_name: string; status: string }> => {
    const rows: Array<{ id: number; full_name: string; status: string }> = [];
    const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    for (const line of lines) {
      const parts = line.split(/\t|\s{2,}|,(?=\s|"|[A-Z])/).map((s) => s.trim());
      if (parts.length < 2) continue;
      // First cell is the id (numeric); skip header row.
      const id = Number(parts[0]);
      if (!Number.isInteger(id) || id <= 0) continue;
      // Sorted export from the analysis script has columns
      //   id  ocr_name  full_name  status  main_team  note
      // but we're forgiving: pull the status token from any cell that
      // matches REAL/REGEN (case-insensitive), and use the last
      // non-status text-like cell before it as the full name.
      let status = '';
      let statusIdx = -1;
      for (let i = 0; i < parts.length; i += 1) {
        if (/^(real|regen)$/i.test(parts[i])) { status = parts[i].toUpperCase(); statusIdx = i; break; }
      }
      // Best full-name guess: cell before the status token (columns 2 in
      // the sorted export). If the status token is missing, take the
      // third cell (idx 2) if present.
      let fullName = '';
      if (statusIdx > 1) fullName = parts[statusIdx - 1];
      else if (parts.length >= 3) fullName = parts[2];
      rows.push({ id, full_name: fullName, status });
    }
    return rows;
  };

  const run = async () => {
    const rows = parseRows(text);
    if (rows.length === 0) {
      showToast({ tone: 'error', message: 'No rows parsed — paste the sorted TSV (id + full_name + status)' });
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/admin/update-players-from-sheet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rows }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Update failed');
      const j = (await res.json()) as { updated: number; not_found: number[] };
      setResult(j);
      showToast({ tone: 'success', message: `${j.updated} players updated` });
    } catch (err: unknown) {
      showToast({ tone: 'error', message: err instanceof Error ? err.message : 'Update failed' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="panel" style={{ marginTop: 12 }}>
      <div className="ph"><span className="pt">Step 0.5<span className="ct">apply sorted sheet</span></span></div>
      <div style={{ padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ fontSize: 11, color: 'var(--ink-3)', lineHeight: 1.4 }}>
          Paste the sorted spreadsheet (columns: id, ocr_name, full_name,
          status, main_team, note). Every row updates the player at that
          exact id — full_name is set, and status = REGEN flips is_regen
          so the player is excluded from the photo-search prompt on
          the next pass.
        </div>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="123	Borgersen	Aleksander Borgersen	REAL	Maccabi Haifa
415	Dappa	Daniel Dappa	REAL	Maccabi Haifa
7	Antonio		REGEN	Maccabi Haifa
…"
          rows={10}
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
          {busy ? 'Applying…' : 'Apply sheet'}
        </button>
        {result && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
            <div style={{ color: 'var(--pos)' }}>Updated: {result.updated}</div>
            {result.not_found.length > 0 && (
              <details style={{ color: 'var(--neg)' }}>
                <summary>Not found (ids no longer in DB): {result.not_found.length}</summary>
                <div style={{ marginTop: 6, color: 'var(--ink-3)', fontFamily: 'var(--font-mono, monospace)' }}>
                  {result.not_found.join(', ')}
                </div>
              </details>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/* ── Step 0 ─ Paste an FM Squad HTML export to enrich full names ────── */
function FullNamePanel() {
  const { showToast } = useToast();
  const [text, setText] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [result, setResult] = React.useState<{
    matched: Array<{ full_name: string; player_id: number }>;
    unmatched: Array<{ full_name: string; reason: string }>;
  } | null>(null);

  const parseFullNames = (raw: string): string[] => {
    // FM's Squad HTML export lays each player out as one <tr> with a
    // fixed set of <td> cells; the "Player" cell (the third) holds
    // the full name. We accept either the raw HTML (paste the file
    // contents), or a plain-text list (one full name per line).
    const stripped: string[] = [];
    if (/<tr[\s>]/i.test(raw)) {
      // HTML mode — walk each <tr>, take the "Player" cell.
      const trRe = /<tr[\s\S]*?<\/tr>/gi;
      const tdRe = /<td[^>]*>([\s\S]*?)<\/td>/gi;
      const rows = raw.match(trRe) ?? [];
      // First row is usually the header; detect and skip.
      for (const trHtml of rows) {
        const cells: string[] = [];
        for (const m of trHtml.matchAll(tdRe)) {
          const inner = m[1]
            .replace(/<br\s*\/?>/gi, ' ')
            .replace(/<[^>]+>/g, '')
            .replace(/&nbsp;/gi, ' ')
            .replace(/&amp;/gi, '&')
            .replace(/&#39;/gi, "'")
            .replace(/&quot;/gi, '"')
            .replace(/&lt;/gi, '<')
            .replace(/&gt;/gi, '>')
            .replace(/\s+/g, ' ')
            .trim();
          cells.push(inner);
        }
        if (cells.length === 0) continue;
        // The FM Squad export has columns roughly:
        // Picked | Inf | Player | Position | ... — but every export
        // is customisable, so pick the FIRST cell that reads like a
        // real full name (two or more words, mostly letters).
        const nameCell = cells.find((c) =>
          /^[\p{L}][\p{L}\p{M}'.\- ]{1,}\s+[\p{L}][\p{L}\p{M}'.\- ]{1,}$/u.test(c)
        );
        if (nameCell) stripped.push(nameCell);
      }
    } else {
      for (const line of raw.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        // Ignore lines that clearly aren't a name (header, "S1", etc.)
        if (/^[A-Za-z]{1,4}\s*\(?\d*\)?$/.test(trimmed)) continue;
        stripped.push(trimmed);
      }
    }
    return Array.from(new Set(stripped));
  };

  const run = async () => {
    const names = parseFullNames(text);
    if (names.length === 0) {
      showToast({ tone: 'error', message: 'No full names found — paste the FM Squad HTML export' });
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/admin/import-player-full-names', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rows: names.map((n) => ({ full_name: n })) }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Import failed');
      const j = (await res.json()) as typeof result;
      setResult(j);
      showToast({
        tone: 'success',
        message: `${j!.matched.length} matched, ${j!.unmatched.length} skipped`,
      });
    } catch (err: unknown) {
      showToast({ tone: 'error', message: err instanceof Error ? err.message : 'Import failed' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="panel" style={{ marginTop: 12 }}>
      <div className="ph"><span className="pt">Step 0<span className="ct">full names</span></span></div>
      <div style={{ padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ fontSize: 11, color: 'var(--ink-3)', lineHeight: 1.4 }}>
          Open the FM Squad HTML you exported and paste its contents
          below. Each player's full name (e.g. "Cédric Don") replaces
          the last-name-only value OCR captured, so photo-search LLM
          prompts get a much cleaner identifier. Plain-text mode is
          fine too — one full name per line.
        </div>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Paste the FM Squad export HTML here, or one full name per line."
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
          {busy ? 'Matching…' : 'Match and save full names'}
        </button>
        {result && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
            <div style={{ color: 'var(--pos)' }}>Matched: {result.matched.length}</div>
            {result.unmatched.length > 0 && (
              <details style={{ color: 'var(--neg)' }}>
                <summary>Unmatched: {result.unmatched.length}</summary>
                <ul style={{ marginTop: 6, paddingLeft: 18, color: 'var(--ink-3)' }}>
                  {result.unmatched.slice(0, 30).map((u, i) => (
                    <li key={i}>{u.full_name} — {u.reason}</li>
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
