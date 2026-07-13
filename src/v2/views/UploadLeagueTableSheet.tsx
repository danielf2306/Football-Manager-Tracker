import * as React from 'react';
import {
  Sheet,
  SheetTitle,
  SheetDescription,
  SheetCloseButton,
} from '@/src/components/ui/Sheet';
import { useToast } from '../hooks/ToastProvider';
import '../styles/sheets.css';

/* ──────────────────────────────────────────────────────────────────────────
   UploadLeagueTableSheet — V10 path for adding a league-standings snapshot.

   The user picks one Football Manager screenshot, enters the matches-played
   marker (so V10 knows where the snapshot sits chronologically), then POSTs
   to /api/seasons/:id/league-tables. The server runs Claude OCR to extract
   every row and inserts a new snapshot + entries.

   We deliberately scope this to one image at a time — Claude does the table
   extraction best with a single full screenshot, and the picker on the
   Standings section already handles navigating between historical
   snapshots.
   ────────────────────────────────────────────────────────────────────── */

const MAX_DIM = 1600;
const JPEG_QUALITY = 0.85;

export type UploadLeagueTableSheetProps = {
  open: boolean;
  seasonId: number | null;
  /** Optional default for the matches-played field — usually the current
   *  team's matches played, so the snapshot lands at the right matchday. */
  defaultMatchesPlayed?: number;
  onClose: () => void;
  /** Called after the snapshot is saved so the parent can refetch. */
  onUploaded: () => void;
};

type Stage = 'idle' | 'compressing' | 'uploading' | 'error';

export function UploadLeagueTableSheet({
  open,
  seasonId,
  defaultMatchesPlayed,
  onClose,
  onUploaded,
}: UploadLeagueTableSheetProps) {
  const [image, setImage] = React.useState<File | null>(null);
  const [matchesPlayed, setMatchesPlayed] = React.useState<string>('');
  const [label, setLabel] = React.useState('');
  const [stage, setStage] = React.useState<Stage>('idle');
  const [error, setError] = React.useState<string | null>(null);
  const { showToast } = useToast();
  const inputRef = React.useRef<HTMLInputElement>(null);

  // Reset every time the sheet closes so the next open is clean.
  const prevOpen = React.useRef(false);
  React.useEffect(() => {
    if (!open) {
      setImage(null);
      setMatchesPlayed('');
      setLabel('');
      setStage('idle');
      setError(null);
      prevOpen.current = false;
    } else if (!prevOpen.current) {
      prevOpen.current = true;
      if (defaultMatchesPlayed != null) {
        setMatchesPlayed(String(defaultMatchesPlayed));
      }
    }
  }, [open, defaultMatchesPlayed]);

  const preview = React.useMemo(
    () => (image ? URL.createObjectURL(image) : null),
    [image],
  );
  React.useEffect(() => {
    if (!preview) return;
    return () => URL.revokeObjectURL(preview);
  }, [preview]);

  const canSubmit =
    seasonId !== null &&
    image !== null &&
    matchesPlayed.trim().length > 0 &&
    Number(matchesPlayed) >= 0 &&
    stage !== 'compressing' &&
    stage !== 'uploading';

  const handleSubmit = async () => {
    if (!canSubmit || seasonId === null || image === null) return;
    setError(null);
    setStage('compressing');
    try {
      const compressed = await compressImage(image);
      setStage('uploading');
      const res = await fetch(`/api/seasons/${seasonId}/league-tables`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          image: compressed,
          matches_played_at_upload: Number(matchesPlayed),
          label: label.trim() || null,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      onUploaded();
      showToast({
        tone: 'success',
        message: `League table saved · ${
          (json.entries as unknown[])?.length ?? 0
        } teams`,
      });
      onClose();
    } catch (e: any) {
      setError(e.message || 'Upload failed');
      setStage('error');
    }
  };

  const busy = stage === 'compressing' || stage === 'uploading';

  return (
    <Sheet
      open={open}
      onClose={onClose}
      desktopWidth={460}
      ariaLabel="Upload league table"
      header={
        <>
          <div className="bc-head">
            <div className="min-w-0">
              <SheetTitle className="bc-title">League Table</SheetTitle>
              <SheetDescription className="bc-desc">Standings OCR</SheetDescription>
            </div>
          </div>
          <SheetCloseButton><span className="bc-x" aria-hidden>✕</span></SheetCloseButton>
        </>
      }
    >
      <div className="bcast">
        {/* 01 · Screenshot */}
        <div className="panel">
          <div className="ph"><span className="pn">01</span><span className="pt">Screenshot</span></div>
          <div className="pc">
            {preview ? (
              <div className="preview">
                <img src={preview} alt="League table preview" />
                <button
                  type="button"
                  className="rm"
                  onClick={() => setImage(null)}
                  aria-label="Remove screenshot"
                  disabled={busy}
                >
                  ✕
                </button>
              </div>
            ) : (
              <button type="button" className="dz vid" onClick={() => inputRef.current?.click()} disabled={busy}>
                <span className="ic">＋</span>
                <span className="dz-t">Add Table</span>
                <span className="dz-s">single full screenshot</span>
              </button>
            )}
            <input
              ref={inputRef}
              type="file"
              accept="image/*"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f && f.type.startsWith('image/')) setImage(f);
                e.target.value = '';
              }}
              className="hidden"
            />
          </div>
        </div>

        {/* 02 · Snapshot marker */}
        <div className="panel">
          <div className="ph"><span className="pn">02</span><span className="pt">Snapshot marker</span></div>
          <div className="pc">
            <div className="g2">
              <label className="uin">
                <span className="ul">Matches played</span>
                <input
                  type="number"
                  min={0}
                  max={60}
                  inputMode="numeric"
                  value={matchesPlayed}
                  onChange={(e) => setMatchesPlayed(e.target.value)}
                  placeholder="e.g. 10"
                  className="field num"
                />
              </label>
              <label className="uin">
                <span className="ul">Label · optional</span>
                <input
                  type="text"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="Regular phase"
                  className="field"
                />
              </label>
            </div>
            <div className="hint">Keeps snapshots in chronological order.</div>
          </div>
        </div>

        {/* flow: compress → read */}
        {busy && (
          <>
            <div className="stage-tags">
              <span className={'stg ' + (stage === 'compressing' ? 'now' : 'done')}>Compress</span>
              <span className={'stg ' + (stage === 'uploading' ? 'now' : '')}>Read</span>
            </div>
            <div className="prog-wrap">
              <div className="prog shim"><i /></div>
              <div className="prog-cap">
                <span>{stage === 'compressing' ? 'Compressing image…' : 'Reading with Claude… 10–30s'}</span>
                <span />
              </div>
            </div>
            <div className="reading">
              <span className="pulse" />
              <div>
                <div className="rt">{stage === 'compressing' ? 'Preparing image' : 'Reading standings'}</div>
                <div className="rs">don't close the sheet</div>
              </div>
            </div>
          </>
        )}

        {error && (
          <div className="note err"><span className="i">✕</span><span>{error}</span></div>
        )}

        <button type="button" className="btn btn-pri" onClick={handleSubmit} disabled={!canSubmit}>
          {stage === 'compressing'
            ? 'Compressing…'
            : stage === 'uploading'
              ? 'Reading with Claude…'
              : stage === 'error'
                ? 'Try again'
                : 'Upload →'}
        </button>
      </div>
    </Sheet>
  );
}

/* ─── Client-side compression (port of UploadStatsSheet) ──────────────── */

function compressImage(file: File): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onloadend = () => {
      const img = new window.Image();
      img.onerror = () => reject(new Error('Failed to decode image'));
      img.onload = () => {
        let { width, height } = img;
        if (width > height) {
          if (width > MAX_DIM) {
            height *= MAX_DIM / width;
            width = MAX_DIM;
          }
        } else if (height > MAX_DIM) {
          width *= MAX_DIM / height;
          height = MAX_DIM;
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(reader.result as string);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', JPEG_QUALITY));
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}
