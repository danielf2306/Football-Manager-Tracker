import * as React from 'react';
import { usePreferences } from '../hooks/PreferencesProvider';
import '../styles/home.css';
import { downscaleImage } from '../lib/imageDownscale';
import { useToast } from '../hooks/ToastProvider';
import {
  trophyOverrideUrl,
  upsertTrophyOverride,
  removeTrophyOverride,
  useTrophyOverrideVersion,
} from '../lib/trophyImages';
import { TrophyImage } from './TrophyImage';

/* ──────────────────────────────────────────────────────────────────────────
   TrophyUploader — upload / replace / clear the picture used for one
   competition's trophy. Mirrors the crest LogoPanel in TeamProfileSheet:
   client-side downsizes the picked file to ≤128px before base64-encoding
   so the payload stays well under the server's 300 KB cap.

   The uploaded image is stored per-competition (not per-save), matching
   how the endpoint keys rows: /api/competitions/<name>/trophy.
   ────────────────────────────────────────────────────────────────────── */

export function TrophyUploader({ competition }: { competition: string }) {
  useTrophyOverrideVersion();
  const currentOverride = trophyOverrideUrl(competition);
  const [busy, setBusy] = React.useState(false);
  const [previewErr, setPreviewErr] = React.useState<string | null>(null);
  const { legacy } = usePreferences();
  const fileRef = React.useRef<HTMLInputElement | null>(null);
  const { showToast } = useToast();

  const pick = () => fileRef.current?.click();

  const handleFile = async (file: File | null) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setPreviewErr('Pick an image file (PNG, JPG, WEBP, SVG).');
      return;
    }
    setBusy(true);
    setPreviewErr(null);
    try {
      const dataUrl = await downscaleImage(file, 128);
      const res = await fetch(`/api/competitions/${encodeURIComponent(competition)}/trophy`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trophy_data_url: dataUrl }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Upload failed');
      const j = await res.json().catch(() => ({}));
      const updatedAt = typeof j?.updated_at === 'string' ? j.updated_at : new Date().toISOString();
      upsertTrophyOverride(competition, updatedAt);
      showToast({ tone: 'success', message: 'Trophy image updated' });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Upload failed';
      setPreviewErr(msg);
      showToast({ tone: 'error', message: msg });
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const clear = async () => {
    setBusy(true);
    try {
      await fetch(`/api/competitions/${encodeURIComponent(competition)}/trophy`, { method: 'DELETE' });
      removeTrophyOverride(competition);
      showToast({ tone: 'success', message: 'Trophy image cleared' });
    } finally {
      setBusy(false);
    }
  };

  const fileInput = (
    <input
      ref={fileRef} type="file" accept="image/*"
      onChange={(e) => void handleFile(e.target.files?.[0] ?? null)}
      style={{ display: 'none' }}
    />
  );

  // Broadcast: one compact row — the current image, what it's for, and the
  // Upload / Remove buttons on the right.
  if (!legacy) {
    return (
      <div className="tu-row">
        <span className="tu-img"><TrophyImage competition={competition} size={34} /></span>
        <div className="min-w-0" style={{ flex: 1 }}>
          <div className="tu-t">Trophy image</div>
          <div className="tu-s">Shown on this page, on Home and in the trophy cabinet.</div>
          {previewErr && <div className="tu-s" style={{ color: 'var(--neg)' }}>{previewErr}</div>}
        </div>
        {currentOverride && (
          <button type="button" className="st-btn danger" onClick={clear} disabled={busy}>Remove</button>
        )}
        <button type="button" className="st-btn" onClick={pick} disabled={busy}>
          {busy ? 'Uploading…' : currentOverride ? 'Replace' : 'Upload'}
        </button>
        {fileInput}
      </div>
    );
  }

  return (
    <div className="panel">
      <div className="ph"><span className="pt">Trophy image<span className="ct">optional</span></span></div>
      <div style={{ padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ fontSize: 11, color: 'var(--ink-3)' }}>
          Upload a picture of this trophy (PNG, JPG, WEBP, SVG). Downscaled to
          128px on your device before upload. Empty falls back to the bundled
          image, or the trophy emoji if none is shipped for this competition.
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <TrophyImage competition={competition} size={56} />
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button" onClick={pick} disabled={busy}
              style={{
                height: 36, padding: '0 12px', borderRadius: 10,
                border: 'none', background: 'var(--team, #2563eb)',
                color: '#fff', fontWeight: 700,
                cursor: busy ? 'not-allowed' : 'pointer', opacity: busy ? 0.5 : 1,
              }}
            >
              {busy ? 'Uploading…' : currentOverride ? 'Replace image' : 'Upload image'}
            </button>
            {currentOverride && (
              <button
                type="button" onClick={clear} disabled={busy}
                style={{
                  height: 36, padding: '0 12px', borderRadius: 10,
                  border: '1px solid color-mix(in srgb, var(--neg, #ef4444) 30%, transparent)',
                  background: 'color-mix(in srgb, var(--neg, #ef4444) 12%, transparent)',
                  color: 'var(--neg, #ef4444)', fontWeight: 700,
                  cursor: busy ? 'not-allowed' : 'pointer', opacity: busy ? 0.5 : 1,
                }}
              >
                Remove image
              </button>
            )}
          </div>
        </div>
        <input
          ref={fileRef} type="file" accept="image/*"
          onChange={(e) => void handleFile(e.target.files?.[0] ?? null)}
          style={{ display: 'none' }}
        />
        {previewErr && (
          <p style={{ fontSize: 11, color: 'var(--neg, #ef4444)' }}>{previewErr}</p>
        )}
      </div>
    </div>
  );
}
