import * as React from 'react';
import {
  Sheet,
  SheetTitle,
  SheetDescription,
  SheetCloseButton,
} from '@/src/components/ui/Sheet';
import { KpiTile } from '@/src/components/ui/KpiTile';
import { LabelTiny } from '@/src/components/ui/LabelTiny';
import { DriveImagePickerSheet } from './DriveImagePickerSheet';

/* ──────────────────────────────────────────────────────────────────────────
   UploadStatsSheet — V10 entry point for adding matches via OCR.

   The user picks up to MAX_IMAGES Football Manager screenshots (and
   optionally pastes text), the images are compressed client-side, then
   POST'd to /api/upload-stats which calls Claude to extract structured
   match data and inserts into the DB. The sheet shows live progress and
   surfaces inserted counts / duplicates / ambiguous-name fallbacks on
   completion.
   ────────────────────────────────────────────────────────────────────── */

// Matches V9's limit. Anthropic's vision endpoint accepts ~100 images per
// message and the Express body limit is 50MB, but every extra image adds
// 3–5s of Claude processing — 20 is the upper bound that still finishes in
// a reasonable time without hitting platform timeouts.
const MAX_IMAGES = 21;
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
  /** ocrName → array of "Existing Player" entries (last one is "Create new \"…\""). */
  ambiguousNames: Record<string, string[]>;
  /** Cached matchesData so we can re-post with resolutions without re-OCRing. */
  matchesData: unknown;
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
  // Live progress: how many images have finished compressing, and the
  // byte-level upload percentage reported by the XHR upload stream.
  const [compressDone, setCompressDone] = React.useState(0);
  const [uploadPct, setUploadPct] = React.useState(0);

  // Reset state every time the sheet closes so the next open is clean.
  React.useEffect(() => {
    if (!open) {
      setImages([]);
      setText('');
      setStage('idle');
      setError(null);
      setSuccess(null);
      setAmbiguous(null);
      setCompressDone(0);
      setUploadPct(0);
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

  const [driveOpen, setDriveOpen] = React.useState(false);
  // Pulled Drive images come back as data URLs from the server; convert
  // them to File objects so the rest of the pipeline (compress + submit)
  // doesn't need a separate code path.
  const handleDrivePicked = async (
    picked: Array<{ id: string; name: string; dataUrl: string }>,
  ) => {
    const next = [...images];
    for (const p of picked) {
      if (next.length >= MAX_IMAGES) break;
      try {
        const res = await fetch(p.dataUrl);
        const blob = await res.blob();
        next.push(new File([blob], p.name || `${p.id}.jpg`, { type: blob.type || 'image/jpeg' }));
      } catch {
        /* ignore individual failures */
      }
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
    setCompressDone(0);
    setUploadPct(0);
    setStage('compressing');
    try {
      let done = 0;
      const compressed = await Promise.all(
        images.map(async (f) => {
          const result = await compressImage(f);
          setCompressDone(++done);
          return result;
        }),
      );
      setStage('uploading');
      const { ok, status, json } = await postJsonWithProgress(
        '/api/upload-stats',
        {
          seasonId,
          text: text.trim() || undefined,
          images: compressed,
        },
        setUploadPct,
      );
      if (!ok) {
        throw new Error(json.error || `HTTP ${status}`);
      }
      if (json.needsResolution) {
        setAmbiguous({
          ambiguousNames: (json.ambiguousNames ?? {}) as Record<string, string[]>,
          matchesData: json.matchesData,
        });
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
    <>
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

        {stage === 'done' && ambiguous && seasonId !== null && (
          <AmbiguousPanel
            summary={ambiguous}
            seasonId={seasonId}
            onCancel={() => {
              setAmbiguous(null);
              setStage('idle');
            }}
            onResolved={(result) => {
              setAmbiguous(null);
              setSuccess(result);
              if (result.matchesInserted > 0) onUploaded();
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
              onPickFromDrive={() => setDriveOpen(true)}
            />

            <div>
              <LabelTiny className="mb-1.5">Notes (optional)</LabelTiny>
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                rows={3}
                placeholder="e.g. opponent name, formation, anything Claude should know."
                className="w-full bg-[#0a0a15] border border-[#1f2030] rounded-md px-3 py-2 text-sm text-[color:var(--ink)] focus:outline-none focus:border-[#2a2a3a]"
                disabled={stage === 'compressing' || stage === 'uploading'}
              />
            </div>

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
              {stage === 'compressing' &&
                `Compressing… ${compressDone}/${images.length || 1}`}
              {stage === 'uploading' &&
                (uploadPct < 100 ? `Uploading… ${uploadPct}%` : 'Reading with Claude…')}
              {stage === 'idle' && 'Upload'}
              {stage === 'error' && 'Try again'}
            </button>

            {(stage === 'compressing' || stage === 'uploading') &&
              (() => {
                const compressPct = images.length
                  ? Math.round((compressDone / images.length) * 100)
                  : 100;
                const pct = stage === 'compressing' ? compressPct : uploadPct;
                // The Claude OCR step that follows a finished byte-upload has
                // no measurable progress, so the bar goes indeterminate there.
                const reading = stage === 'uploading' && uploadPct >= 100;
                return (
                  <div className="space-y-1.5">
                    <ProgressBar value={pct} indeterminate={reading} />
                    <div className="flex items-center justify-between text-[10px] text-[color:var(--ink-3)]">
                      <span>
                        {stage === 'compressing'
                          ? `Compressing ${compressDone} / ${images.length || 1} images`
                          : reading
                            ? "Reading with Claude… don't close the sheet"
                            : 'Uploading screenshots'}
                      </span>
                      <span className="tabular-nums">{reading ? '' : `${pct}%`}</span>
                    </div>
                  </div>
                );
              })()}
          </>
        )}
      </div>
    </Sheet>

    <DriveImagePickerSheet
      open={driveOpen}
      maxPick={MAX_IMAGES - images.length}
      onClose={() => setDriveOpen(false)}
      onPicked={(picked) => {
        void handleDrivePicked(picked);
      }}
    />
    </>
  );
}

function ImagePicker({
  images,
  onPick,
  onRemove,
  disabled,
  onPickFromDrive,
}: {
  images: File[];
  onPick: (files: FileList | null) => void;
  onRemove: (idx: number) => void;
  disabled: boolean;
  onPickFromDrive?: () => void;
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
        <span className="text-[10px] text-[color:var(--ink-3)]">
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
              className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/70 text-[color:var(--ink)] text-xs flex items-center justify-center hover:bg-black/90 disabled:opacity-50"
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
            className="aspect-square rounded-md border-2 border-dashed border-[#1f2030] text-[color:var(--ink-3)] hover:text-[color:var(--ink)] hover:border-[#2a2a3a] flex flex-col items-center justify-center gap-1 text-xs disabled:opacity-50"
          >
            <span className="text-2xl leading-none">+</span>
            <span>Add</span>
          </button>
        )}
      </div>
      {onPickFromDrive && images.length < MAX_IMAGES && (
        <button
          type="button"
          onClick={onPickFromDrive}
          disabled={disabled}
          className="w-full mt-2 px-3 py-2 rounded-md bg-[#0a0a15] border border-[#1f2030] text-[color:var(--ink-2)] hover:text-[color:var(--ink)] hover:border-[#2a2a3a] text-xs font-semibold disabled:opacity-50 flex items-center justify-center gap-2"
        >
          <span aria-hidden="true">📁</span> Pick from Google Drive
        </button>
      )}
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
        <p className="text-[10px] uppercase tracking-widest text-[color:var(--ink-3)] mt-1">
          {summary.matchesInserted === 1 ? 'Match added' : 'Matches added'}
        </p>
      </KpiTile>

      {summary.duplicates > 0 && (
        <p className="text-[11px] text-[color:var(--gold)] bg-amber-500/10 border border-amber-500/30 rounded-md px-3 py-2">
          Skipped {summary.duplicates} duplicate{' '}
          {summary.duplicates === 1 ? 'match' : 'matches'} already in this season.
        </p>
      )}

      {summary.playersWithoutPosition.length > 0 && (
        <p className="text-[11px] text-[color:var(--ink-2)]">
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
  seasonId,
  onCancel,
  onResolved,
}: {
  summary: AmbiguousSummary;
  seasonId: number;
  onCancel: () => void;
  onResolved: (result: SuccessSummary) => void;
}) {
  const names = Object.keys(summary.ambiguousNames);
  // Default each name to its first option (the closest DB match) so the
  // common path is "review + submit" instead of "fill every row from
  // scratch".
  const [choices, setChoices] = React.useState<Record<string, string>>(() => {
    const out: Record<string, string> = {};
    for (const n of names) {
      out[n] = summary.ambiguousNames[n]?.[0] ?? '';
    }
    return out;
  });
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const allChosen = names.every((n) => !!choices[n]);

  const handleSubmit = async () => {
    if (!allChosen || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/api/upload-stats', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          seasonId,
          cachedMatchesData: summary.matchesData,
          playerNameResolutions: choices,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      if (json.needsResolution) {
        // Shouldn't usually happen, but guard against new ambiguity.
        throw new Error('Server still reports ambiguous names — try again.');
      }
      onResolved({
        matchesInserted: Number(json.matchesInserted) || 0,
        duplicates: (json.duplicateMatches?.length as number) || 0,
        playersWithoutPosition: (json.playersWithoutPosition as string[]) || [],
      });
    } catch (e: any) {
      setError(e.message || 'Resolution failed');
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-3">
      <KpiTile>
        <p className="text-xs text-[color:var(--gold)] font-semibold">
          {names.length} {names.length === 1 ? 'name needs' : 'names need'} confirmation
        </p>
        <p className="text-[11px] text-[color:var(--ink-3)] mt-1">
          For each OCR name, pick the existing player it matches — or create a
          new player record.
        </p>
      </KpiTile>

      <div className="rounded-md border border-[#1f2030] divide-y divide-[#1f2030]">
        {names.map((ocrName) => {
          const options = summary.ambiguousNames[ocrName] ?? [];
          return (
            <div key={ocrName} className="p-3 space-y-2 bg-[#0a0a15]">
              <p className="text-xs text-[color:var(--ink-2)]">
                OCR read:{' '}
                <span className="text-[color:var(--ink)] font-semibold">{ocrName}</span>
              </p>
              <select
                value={choices[ocrName] ?? ''}
                onChange={(e) =>
                  setChoices((prev) => ({ ...prev, [ocrName]: e.target.value }))
                }
                className="w-full bg-[#0c0c14] border border-[#1f2030] rounded px-2 py-1.5 text-sm text-[color:var(--ink)] focus:outline-none focus:border-[#2a2a3a]"
              >
                {options.map((o) => (
                  <option key={o} value={o} className="bg-[#0a0a15]">
                    {o}
                  </option>
                ))}
              </select>
            </div>
          );
        })}
      </div>

      {error && (
        <p className="text-xs text-[color:var(--neg)] bg-rose-500/10 border border-rose-500/30 rounded-md px-3 py-2">
          {error}
        </p>
      )}

      <div className="flex gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="flex-1 px-3 py-2.5 rounded-md bg-[#0a0a15] border border-[#1f2030] text-sm text-[color:var(--ink-2)] hover:text-[color:var(--ink)]"
        >
          Start over
        </button>
        <button
          type="button"
          onClick={handleSubmit}
          disabled={!allChosen || submitting}
          className="flex-1 px-3 py-2.5 rounded-md team-bg text-sm text-white font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {submitting ? 'Saving…' : 'Confirm & save'}
        </button>
      </div>
    </div>
  );
}

function ProgressBar({
  value,
  indeterminate,
}: {
  value: number;
  indeterminate?: boolean;
}) {
  const pct = Math.max(0, Math.min(100, value));
  return (
    <div className="h-2 w-full rounded-full bg-[#0a0a15] border border-[#1f2030] overflow-hidden">
      <div
        className={`h-full rounded-full team-bg transition-[width] duration-200 ease-out ${
          indeterminate ? 'animate-pulse' : ''
        }`}
        style={{ width: indeterminate ? '100%' : `${pct}%` }}
      />
    </div>
  );
}

/* ─── POST JSON with upload-progress reporting ────────────────────────────
   fetch() exposes no upload progress, so the byte-level "% uploaded" meter
   needs XMLHttpRequest and its upload.onprogress stream. Once the body is
   fully sent the server still has to run Claude OCR, which is unmeasurable —
   the caller flips the bar to its indeterminate state at 100%. */

function postJsonWithProgress(
  url: string,
  body: unknown,
  onProgress: (pct: number) => void,
): Promise<{ ok: boolean; status: number; json: any }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) {
        onProgress(Math.round((e.loaded / e.total) * 100));
      }
    };
    // Body fully sent — pin to 100 so the UI can switch to the indeterminate
    // "Reading with Claude…" state while the server works.
    xhr.upload.onload = () => onProgress(100);
    xhr.onload = () => {
      let json: any = {};
      try {
        json = JSON.parse(xhr.responseText);
      } catch {
        /* non-JSON / empty response */
      }
      resolve({
        ok: xhr.status >= 200 && xhr.status < 300,
        status: xhr.status,
        json,
      });
    };
    xhr.onerror = () => reject(new Error('Network error during upload'));
    xhr.ontimeout = () => reject(new Error('Upload timed out'));
    xhr.send(JSON.stringify(body));
  });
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
