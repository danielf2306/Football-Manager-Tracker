import * as React from 'react';
import {
  Sheet,
  SheetTitle,
  SheetDescription,
  SheetCloseButton,
} from '@/src/components/ui/Sheet';
import { LabelTiny } from '@/src/components/ui/LabelTiny';
import { useToast } from '../hooks/ToastProvider';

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
  React.useEffect(() => {
    if (!open) {
      setImage(null);
      setMatchesPlayed('');
      setLabel('');
      setStage('idle');
      setError(null);
    } else if (defaultMatchesPlayed != null) {
      setMatchesPlayed(String(defaultMatchesPlayed));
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

  return (
    <Sheet
      open={open}
      onClose={onClose}
      desktopWidth={460}
      ariaLabel="Upload league table"
      header={
        <>
          <div className="min-w-0">
            <SheetTitle>Upload league table</SheetTitle>
            <SheetDescription>
              One FM standings screenshot — Claude reads it.
            </SheetDescription>
          </div>
          <SheetCloseButton>✕</SheetCloseButton>
        </>
      }
    >
      <div className="p-4 space-y-4">
        {/* Image picker */}
        <div>
          <LabelTiny className="mb-1.5">Screenshot</LabelTiny>
          {preview ? (
            <div className="relative rounded-md overflow-hidden border border-[#1f2030]">
              <img src={preview} alt="League table preview" className="w-full h-auto" />
              <button
                type="button"
                onClick={() => setImage(null)}
                aria-label="Remove screenshot"
                disabled={stage === 'compressing' || stage === 'uploading'}
                className="absolute top-1.5 right-1.5 w-7 h-7 rounded-full bg-black/70 text-[color:var(--ink)] text-xs flex items-center justify-center hover:bg-black/90 disabled:opacity-50"
              >
                ✕
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={stage === 'compressing' || stage === 'uploading'}
              className="w-full aspect-video rounded-md border-2 border-dashed border-[#1f2030] text-[color:var(--ink-3)] hover:text-[color:var(--ink)] hover:border-[#2a2a3a] flex flex-col items-center justify-center gap-1 text-xs disabled:opacity-50"
            >
              <span className="text-2xl leading-none">+</span>
              <span>Add table screenshot</span>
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

        {/* Matches played */}
        <label className="block">
          <span className="text-[10px] uppercase tracking-widest text-[color:var(--ink-3)] font-semibold">
            Matches played at upload
          </span>
          <input
            type="number"
            min={0}
            max={60}
            inputMode="numeric"
            value={matchesPlayed}
            onChange={(e) => setMatchesPlayed(e.target.value)}
            placeholder="e.g. 10"
            className="mt-1 w-full bg-[#0a0a15] border border-[#1f2030] rounded-md px-3 py-2 text-sm text-[color:var(--ink)] focus:outline-none focus:border-[#2a2a3a]"
          />
          <span className="block text-[10px] text-[color:var(--ink-3)] mt-1">
            Used by the snapshot history picker to keep uploads in order.
          </span>
        </label>

        {/* Optional label */}
        <label className="block">
          <span className="text-[10px] uppercase tracking-widest text-[color:var(--ink-3)] font-semibold">
            Label (optional)
          </span>
          <input
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="e.g. End of regular phase"
            className="mt-1 w-full bg-[#0a0a15] border border-[#1f2030] rounded-md px-3 py-2 text-sm text-[color:var(--ink)] focus:outline-none focus:border-[#2a2a3a]"
          />
        </label>

        {error && (
          <p className="text-xs text-[color:var(--neg)] bg-rose-500/10 border border-rose-500/30 rounded-md px-3 py-2">
            {error}
          </p>
        )}

        <button
          type="button"
          onClick={handleSubmit}
          disabled={!canSubmit}
          className="w-full px-3 py-3 rounded-md team-bg text-sm text-white font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {stage === 'compressing' && 'Compressing image…'}
          {stage === 'uploading' && 'Reading with Claude…'}
          {stage === 'idle' && 'Upload'}
          {stage === 'error' && 'Try again'}
        </button>

        {stage === 'uploading' && (
          <p className="text-[10px] text-[color:var(--ink-3)] text-center">
            This can take 10–30 seconds. Don't close the sheet.
          </p>
        )}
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
