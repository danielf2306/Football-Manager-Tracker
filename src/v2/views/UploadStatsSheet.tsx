import * as React from 'react';
import {
  Sheet,
  SheetTitle,
  SheetDescription,
  SheetCloseButton,
} from '@/src/components/ui/Sheet';
import { KpiTile } from '@/src/components/ui/KpiTile';
import { LabelTiny } from '@/src/components/ui/LabelTiny';

/* ──────────────────────────────────────────────────────────────────────────
   UploadStatsSheet — V10 entry point for adding matches via OCR.

   The user picks up to 4 Football Manager screenshots (and optionally pastes
   text), the images are compressed client-side, then POST'd to
   /api/upload-stats which calls Claude to extract structured match data and
   inserts into the DB. The sheet shows live progress and surfaces inserted
   counts / duplicates / ambiguous-name fallbacks on completion.

   For V1 we don't implement the ambiguous-name resolution flow — if Claude
   needs the user to pick between two existing players, the sheet displays
   the names and points them to the V9 app. That covers ~95% of uploads;
   the resolution UI can be ported later.
   ────────────────────────────────────────────────────────────────────── */

const MAX_IMAGES = 4;
const MAX_DIM = 1600;
const JPEG_QUALITY = 0.8;

export type UploadStatsSheetProps = {
  open: boolean;
  seasonId: number | null;
  onClose: () => void;
  /** Called after at least one match is inserted, so the parent refetches. */
  onUploaded: () => void;
};

type Stage = 'idle' | 'compressing' | 'uploading' | 'done' | 'error';

type SuccessSummary = {
  matchesInserted: number;
  duplicates: number;
  playersWithoutPosition: string[];
};

type AmbiguousSummary = {
  ambiguousNames: Record<string, unknown>;
};

export function UploadStatsSheet({
  open,
  seasonId,
  onClose,
  onUploaded,
}: UploadStatsSheetProps) {
  const [images, setImages] = React.useState<File[]>([]);
  const [text, setText] = React.useState('');
  const [stage, setStage] = React.useState<Stage>('idle');
  const [error, setError] = React.useState<string | null>(null);
  const [success, setSuccess] = React.useState<SuccessSummary | null>(null);
  const [ambiguous, setAmbiguous] = React.useState<AmbiguousSummary | null>(null);

  // Reset state every time the sheet closes so the next open is clean.
  React.useEffect(() => {
    if (!open) {
      setImages([]);
      setText('');
      setStage('idle');
      setError(null);
      setSuccess(null);
      setAmbiguous(null);
    }
  }, [open]);

  const handlePick = (files: FileList | null) => {
    if (!files) return;
    const next = [...images];
    for (const f of Array.from(files)) {
      if (next.length >= MAX_IMAGES) break;
      if (f.type.startsWith('image/')) next.push(f);
    }
    setImages(next);
  };

  const removeImage = (idx: number) => {
    setImages((prev) => prev.filter((_, i) => i !== idx));
  };

  const canSubmit =
    seasonId !== null &&
    (images.length > 0 || text.trim().length > 0) &&
    stage !== 'compressing' &&
    stage !== 'uploading';

  const handleSubmit = async () => {
    if (!canSubmit || seasonId === null) return;
    setError(null);
    setSuccess(null);
    setAmbiguous(null);
    setStage('compressing');
    try {
      const compressed = await Promise.all(images.map(compressImage));
      setStage('uploading');
      const res = await fetch('/api/upload-stats', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          seasonId,
          text: text.trim() || undefined,
          images: compressed,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      if (json.needsResolution) {
        setAmbiguous({ ambiguousNames: json.ambiguousNames ?? {} });
        setStage('done');
        return;
      }
      setSuccess({
        matchesInserted: Number(json.matchesInserted) || 0,
        duplicates: (json.duplicateMatches?.length as number) || 0,
        playersWithoutPosition: (json.playersWithoutPosition as string[]) || [],
      });
      setStage('done');
      if ((Number(json.matchesInserted) || 0) > 0) {
        onUploaded();
      }
    } catch (e: any) {
      setError(e.message || 'Upload failed');
      setStage('error');
    }
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      desktopWidth={520}
      ariaLabel="Upload match stats"
      header={
        <>
          <div className="min-w-0">
            <SheetTitle>Upload match</SheetTitle>
            <SheetDescription>
              Drop FM screenshots — Claude reads them.
            </SheetDescription>
          </div>
          <SheetCloseButton>✕</SheetCloseButton>
        </>
      }
    >
      <div className="p-4 space-y-4">
        {stage === 'done' && success && (
          <SuccessPanel summary={success} onClose={onClose} />
        )}

        {stage === 'done' && ambiguous && (
          <AmbiguousPanel
            summary={ambiguous}
            onCancel={() => {
              setAmbiguous(null);
              setStage('idle');
            }}
          />
        )}

        {stage !== 'done' && (
          <>
            <ImagePicker
              images={images}
              onPick={handlePick}
              onRemove={removeImage}
              disabled={stage === 'compressing' || stage === 'uploading'}
            />

            <div>
              <LabelTiny className="mb-1.5">Notes (optional)</LabelTiny>
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                rows={3}
                placeholder="e.g. opponent name, formation, anything Claude should know."
                className="w-full bg-[#0a0a15] border border-[#1f2030] rounded-md px-3 py-2 text-sm text-white focus:outline-none focus:border-[#2a2a3a]"
                disabled={stage === 'compressing' || stage === 'uploading'}
              />
            </div>

            {error && (
              <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/30 rounded-md px-3 py-2">
                {error}
              </p>
            )}

            <button
              type="button"
              onClick={handleSubmit}
              disabled={!canSubmit}
              className="w-full px-3 py-3 rounded-md team-bg text-sm text-white font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {stage === 'compressing' && 'Compressing images…'}
              {stage === 'uploading' && 'Reading with Claude…'}
              {stage === 'idle' && 'Upload'}
              {stage === 'error' && 'Try again'}
            </button>

            {stage === 'uploading' && (
              <p className="text-[10px] text-gray-500 text-center">
                This can take 10–30 seconds. Don't close the sheet.
              </p>
            )}
          </>
        )}
      </div>
    </Sheet>
  );
}

function ImagePicker({
  images,
  onPick,
  onRemove,
  disabled,
}: {
  images: File[];
  onPick: (files: FileList | null) => void;
  onRemove: (idx: number) => void;
  disabled: boolean;
}) {
  const inputRef = React.useRef<HTMLInputElement>(null);
  const previews = React.useMemo(() => images.map((f) => URL.createObjectURL(f)), [images]);
  React.useEffect(() => {
    return () => {
      for (const url of previews) URL.revokeObjectURL(url);
    };
  }, [previews]);

  return (
    <div>
      <div className="flex items-baseline justify-between mb-1.5">
        <LabelTiny>Screenshots</LabelTiny>
        <span className="text-[10px] text-gray-500">
          {images.length} / {MAX_IMAGES}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {previews.map((src, i) => (
          <div
            key={src}
            className="relative aspect-square rounded-md overflow-hidden border border-[#1f2030]"
          >
            <img
              src={src}
              alt={`Screenshot ${i + 1}`}
              className="w-full h-full object-cover"
            />
            <button
              type="button"
              onClick={() => onRemove(i)}
              disabled={disabled}
              aria-label="Remove screenshot"
              className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/70 text-white text-xs flex items-center justify-center hover:bg-black/90 disabled:opacity-50"
            >
              ✕
            </button>
          </div>
        ))}
        {images.length < MAX_IMAGES && (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={disabled}
            className="aspect-square rounded-md border-2 border-dashed border-[#1f2030] text-gray-500 hover:text-white hover:border-[#2a2a3a] flex flex-col items-center justify-center gap-1 text-xs disabled:opacity-50"
          >
            <span className="text-2xl leading-none">+</span>
            <span>Add</span>
          </button>
        )}
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        onChange={(e) => {
          onPick(e.target.files);
          e.target.value = '';
        }}
        className="hidden"
      />
    </div>
  );
}

function SuccessPanel({
  summary,
  onClose,
}: {
  summary: SuccessSummary;
  onClose: () => void;
}) {
  return (
    <div className="space-y-3">
      <KpiTile className="text-center">
        <p className="text-2xl font-bold team-text tabular-nums">
          {summary.matchesInserted}
        </p>
        <p className="text-[10px] uppercase tracking-widest text-gray-500 mt-1">
          {summary.matchesInserted === 1 ? 'Match added' : 'Matches added'}
        </p>
      </KpiTile>

      {summary.duplicates > 0 && (
        <p className="text-[11px] text-amber-400 bg-amber-500/10 border border-amber-500/30 rounded-md px-3 py-2">
          Skipped {summary.duplicates} duplicate{' '}
          {summary.duplicates === 1 ? 'match' : 'matches'} already in this season.
        </p>
      )}

      {summary.playersWithoutPosition.length > 0 && (
        <p className="text-[11px] text-gray-400">
          {summary.playersWithoutPosition.length}{' '}
          {summary.playersWithoutPosition.length === 1 ? 'player has' : 'players have'} no
          position set — set them later from the squad list.
        </p>
      )}

      <button
        type="button"
        onClick={onClose}
        className="w-full px-3 py-2.5 rounded-md team-bg text-sm text-white font-semibold"
      >
        Done
      </button>
    </div>
  );
}

function AmbiguousPanel({
  summary,
  onCancel,
}: {
  summary: AmbiguousSummary;
  onCancel: () => void;
}) {
  const names = Object.keys(summary.ambiguousNames);
  return (
    <div className="space-y-3">
      <KpiTile>
        <p className="text-xs text-amber-400 font-semibold mb-2">
          Claude found {names.length}{' '}
          {names.length === 1 ? 'ambiguous name' : 'ambiguous names'}
        </p>
        <ul className="text-sm text-white space-y-1">
          {names.map((n) => (
            <li key={n}>· {n}</li>
          ))}
        </ul>
        <p className="text-[11px] text-gray-400 mt-3">
          Resolve them in the V9 app for now — the matched matches haven't
          been saved yet. We'll add the V10 resolution flow in a follow-up.
        </p>
      </KpiTile>
      <button
        type="button"
        onClick={onCancel}
        className="w-full px-3 py-2.5 rounded-md bg-[#0a0a15] border border-[#1f2030] text-sm text-gray-300 hover:text-white"
      >
        Start over
      </button>
    </div>
  );
}

/* ─── Client-side image compression (port of V9 logic) ────────────────── */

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
