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

   The user picks one or more Football Manager screenshots (UEFA tables span
   two or more because of the 36-team Swiss model), enters the matches-played
   marker, optionally picks a UEFA competition tag, then POSTs to
   /api/seasons/:id/league-tables. The server runs Claude OCR per image in
   parallel and merges the rows into one snapshot.
   ────────────────────────────────────────────────────────────────────── */

const MAX_DIM = 1600;
const JPEG_QUALITY = 0.85;
const MAX_IMAGES = 6;

/** Competitions the server accepts for the tag — matches the ALLOWED set in
 *  POST /api/seasons/:id/league-tables. */
const COMPETITIONS: Array<{ key: string | null; label: string; hint: string }> = [
  { key: null, label: 'League', hint: 'Domestic league table (14-24 teams, 1 image)' },
  { key: 'Champions League', label: 'Champions League', hint: '36-team Swiss phase · usually 2 images' },
  { key: 'Europa League', label: 'Europa League', hint: '36-team Swiss phase · usually 2 images' },
  { key: 'Conference League', label: 'Conference League', hint: '36-team Swiss phase · usually 2 images' },
];

export type UploadLeagueTableSheetProps = {
  open: boolean;
  seasonId: number | null;
  /** Default for the matches-played field when the DOMESTIC league is
   *  selected — the number of league matches the team has played. */
  defaultMatchesPlayed?: number;
  /** Per-UEFA-competition match counts (CL / EL / ECL, qualifiers folded
   *  into their parent). The sheet picks the right number when the user
   *  switches the competition chip. Zero / missing entries fall back to
   *  leaving the field untouched. */
  matchesPlayedByCompetition?: Record<string, number>;
  /** UEFA competitions the user is actually participating in this season
   *  (detected from the match ledger — including qualifier legs). Only
   *  these chips render in the Competition picker, so a save that never
   *  plays in Europe doesn't see irrelevant CL/EL/ECL buttons. The
   *  domestic League chip is always shown. */
  participatingCompetitions?: string[];
  /** Pre-selects a UEFA competition when the sheet opens — handy when the
   *  user tapped "Upload" from an already-active CL/EL/ECL toggle. */
  defaultCompetition?: string | null;
  onClose: () => void;
  /** Called after the snapshot is saved so the parent can refetch. Receives
   *  the competition tag (null = domestic) so the parent can flip its
   *  display toggle to the just-uploaded view. */
  onUploaded: (competition: string | null) => void;
};

type Stage = 'idle' | 'compressing' | 'uploading' | 'error';

export function UploadLeagueTableSheet({
  open,
  seasonId,
  defaultMatchesPlayed,
  matchesPlayedByCompetition,
  participatingCompetitions,
  defaultCompetition,
  onClose,
  onUploaded,
}: UploadLeagueTableSheetProps) {
  const [images, setImages] = React.useState<File[]>([]);
  const [matchesPlayed, setMatchesPlayed] = React.useState<string>('');
  const [label, setLabel] = React.useState('');
  const [competition, setCompetition] = React.useState<string | null>(null);
  const [stage, setStage] = React.useState<Stage>('idle');
  const [error, setError] = React.useState<string | null>(null);
  const { showToast } = useToast();
  const inputRef = React.useRef<HTMLInputElement>(null);

  // Pick the right default matches-played for a given competition — UEFA
  // chips use their own match count (qualifier legs folded in by the
  // parent); domestic uses the regular season total.
  const defaultForCompetition = React.useCallback(
    (comp: string | null): number | null => {
      if (comp == null) return defaultMatchesPlayed ?? null;
      const n = matchesPlayedByCompetition?.[comp];
      return typeof n === 'number' ? n : null;
    },
    [defaultMatchesPlayed, matchesPlayedByCompetition],
  );

  // Tracks whether the user hand-edited the matches-played input. Once they
  // have, we stop auto-overwriting it when they tap a different competition
  // chip — their typed value is kept.
  const userEditedMatchesRef = React.useRef(false);

  const prevOpen = React.useRef(false);
  React.useEffect(() => {
    if (!open) {
      setImages([]);
      setMatchesPlayed('');
      setLabel('');
      setCompetition(null);
      setStage('idle');
      setError(null);
      prevOpen.current = false;
      userEditedMatchesRef.current = false;
    } else if (!prevOpen.current) {
      prevOpen.current = true;
      const initialComp = defaultCompetition !== undefined ? defaultCompetition : null;
      setCompetition(initialComp);
      const seed = defaultForCompetition(initialComp);
      if (seed != null) setMatchesPlayed(String(seed));
    }
  }, [open, defaultMatchesPlayed, defaultCompetition, defaultForCompetition]);

  // Switch the matches-played default when the user picks a different
  // competition chip, UNLESS they've typed a value themselves — then their
  // input is theirs to keep.
  const handlePickCompetition = (next: string | null) => {
    setCompetition(next);
    if (userEditedMatchesRef.current) return;
    const seed = defaultForCompetition(next);
    if (seed != null) setMatchesPlayed(String(seed));
  };

  // Keep stable blob: URLs per file for the thumbnail strip; recycle them
  // whenever the file list changes so a removed image doesn't leak.
  const previews = React.useMemo(
    () => images.map((f) => ({ file: f, url: URL.createObjectURL(f) })),
    [images],
  );
  React.useEffect(() => {
    return () => { previews.forEach((p) => URL.revokeObjectURL(p.url)); };
  }, [previews]);

  const canSubmit =
    seasonId !== null &&
    images.length > 0 &&
    matchesPlayed.trim().length > 0 &&
    Number(matchesPlayed) >= 0 &&
    stage !== 'compressing' &&
    stage !== 'uploading';

  const addFiles = (list: FileList | null) => {
    if (!list) return;
    const picked = Array.from(list).filter((f) => f.type.startsWith('image/'));
    if (picked.length === 0) return;
    setImages((prev) => {
      const next = [...prev, ...picked].slice(0, MAX_IMAGES);
      if (next.length === prev.length + picked.length) return next;
      // We trimmed something — tell the user instead of silently dropping it.
      showToast({ tone: 'info', message: `Only ${MAX_IMAGES} images per upload — extras dropped.` });
      return next;
    });
  };

  const removeAt = (idx: number) => {
    setImages((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = async () => {
    if (!canSubmit || seasonId === null || images.length === 0) return;
    setError(null);
    setStage('compressing');
    try {
      const compressed = await Promise.all(images.map((f) => compressImage(f)));
      setStage('uploading');
      const res = await fetch(`/api/seasons/${seasonId}/league-tables`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          // Server accepts both shapes; send `images` so the multi-image
          // merge path kicks in even for a single screenshot.
          images: compressed,
          matches_played_at_upload: Number(matchesPlayed),
          label: label.trim() || null,
          competition,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      onUploaded(competition);
      const compLabel = competition ?? 'League';
      showToast({
        tone: 'success',
        message: `${compLabel} table saved · ${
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
  const canAddMore = images.length < MAX_IMAGES;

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
        {/* 01 · Competition — picks which table (and shape) to expect.
            Only the domestic League chip is unconditional; UEFA chips
            appear only when the user is actually playing in that
            competition this season (participatingCompetitions). A save
            that never qualifies for Europe never sees CL/EL/ECL buttons
            cluttering the picker. */}
        <div className="panel">
          <div className="ph"><span className="pn">01</span><span className="pt">Competition</span></div>
          <div className="pc">
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {COMPETITIONS.filter((c) =>
                c.key == null || (participatingCompetitions ?? []).includes(c.key),
              ).map((c) => {
                const active = competition === c.key;
                return (
                  <button
                    key={c.label}
                    type="button"
                    onClick={() => handlePickCompetition(c.key)}
                    disabled={busy}
                    aria-pressed={active}
                    style={{
                      padding: '6px 12px',
                      borderRadius: 999,
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: busy ? 'not-allowed' : 'pointer',
                      border: active
                        ? '1px solid var(--team, var(--accent, #2563eb))'
                        : '1px solid var(--line)',
                      background: active
                        ? 'color-mix(in srgb, var(--team, var(--accent, #2563eb)) 18%, var(--surface))'
                        : 'var(--surface-2)',
                      color: active ? 'var(--team, var(--accent, #2563eb))' : 'var(--ink-2)',
                    }}
                  >
                    {c.label}
                  </button>
                );
              })}
            </div>
            <div className="hint" style={{ marginTop: 6 }}>
              {COMPETITIONS.find((c) => c.key === competition)?.hint ?? ''}
            </div>
          </div>
        </div>

        {/* 02 · Screenshots — accept 1-6; UEFA tables usually need 2+. */}
        <div className="panel">
          <div className="ph">
            <span className="pn">02</span>
            <span className="pt">
              Screenshots
              <span style={{ fontSize: 10, color: 'var(--ink-3)', marginLeft: 6, fontWeight: 700 }}>
                {images.length}/{MAX_IMAGES}
              </span>
            </span>
          </div>
          <div className="pc">
            {previews.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
                {previews.map((p, i) => (
                  <div
                    key={p.url}
                    style={{
                      position: 'relative',
                      width: 92,
                      aspectRatio: '16/9',
                      borderRadius: 8,
                      overflow: 'hidden',
                      border: '1px solid var(--line-soft)',
                      background: 'var(--surface-2)',
                    }}
                  >
                    <img
                      src={p.url}
                      alt={`Screenshot ${i + 1}`}
                      style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                    />
                    <button
                      type="button"
                      onClick={() => removeAt(i)}
                      disabled={busy}
                      aria-label={`Remove screenshot ${i + 1}`}
                      style={{
                        position: 'absolute',
                        top: 2,
                        right: 2,
                        width: 20,
                        height: 20,
                        borderRadius: 999,
                        border: 'none',
                        background: 'rgba(0,0,0,0.65)',
                        color: '#fff',
                        fontSize: 11,
                        cursor: busy ? 'not-allowed' : 'pointer',
                      }}
                    >
                      ✕
                    </button>
                    <span style={{
                      position: 'absolute',
                      bottom: 2,
                      left: 4,
                      fontSize: 9,
                      fontWeight: 800,
                      color: '#fff',
                      textShadow: '0 1px 1px rgba(0,0,0,0.8)',
                    }}>
                      {i + 1}
                    </span>
                  </div>
                ))}
              </div>
            )}
            {canAddMore && (
              <button
                type="button"
                className="dz vid"
                onClick={() => inputRef.current?.click()}
                disabled={busy}
              >
                <span className="ic">＋</span>
                <span className="dz-t">{images.length === 0 ? 'Add table' : 'Add another screenshot'}</span>
                <span className="dz-s">
                  {competition
                    ? 'top of the table, then middle / bottom if it scrolls'
                    : 'single full screenshot usually enough'}
                </span>
              </button>
            )}
            <input
              ref={inputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={(e) => {
                addFiles(e.target.files);
                e.target.value = '';
              }}
              className="hidden"
            />
          </div>
        </div>

        {/* 03 · Snapshot marker */}
        <div className="panel">
          <div className="ph"><span className="pn">03</span><span className="pt">Snapshot marker</span></div>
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
                  onChange={(e) => {
                    userEditedMatchesRef.current = true;
                    setMatchesPlayed(e.target.value);
                  }}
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
                  placeholder={competition ? 'League phase' : 'Regular phase'}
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
                <span>
                  {stage === 'compressing'
                    ? `Compressing ${images.length} image${images.length === 1 ? '' : 's'}…`
                    : `Reading with Claude… ${images.length === 1 ? '10–30s' : '20–60s'}`}
                </span>
                <span />
              </div>
            </div>
            <div className="reading">
              <span className="pulse" />
              <div>
                <div className="rt">{stage === 'compressing' ? 'Preparing images' : 'Reading standings'}</div>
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
