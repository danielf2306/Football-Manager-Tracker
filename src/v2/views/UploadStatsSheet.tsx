import * as React from 'react';
import {
  Sheet,
  SheetTitle,
  SheetDescription,
  SheetCloseButton,
} from '@/src/components/ui/Sheet';
import { DriveImagePickerSheet } from './DriveImagePickerSheet';
import { Select } from '@/src/components/ui/Select';
import { usePreferences } from '../hooks/PreferencesProvider';
import '../styles/sheets.css';

/* ──────────────────────────────────────────────────────────────────────────
   UploadStatsSheet — V10 entry point for adding matches via OCR.

   The user picks up to MAX_IMAGES Football Manager screenshots (and
   optionally pastes text), the images are compressed client-side, then
   POST'd to /api/upload-stats which calls Claude to extract structured
   match data and inserts into the DB. The sheet shows live progress and
   surfaces inserted counts / duplicates / ambiguous-name fallbacks on
   completion. Broadcast design — same props, logic and data flow.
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
  /** Shown beside "Claude OCR" in the Broadcast header ("Ligat Ha'Al 2026/27"). */
  seasonLabel?: string | null;
};

type Stage = 'idle' | 'compressing' | 'uploading' | 'done' | 'error';

type InsertedScorer = {
  name: string;
  minute: number | null;
  is_penalty: boolean;
  is_own_goal: boolean;
};

type InsertedMatch = {
  opponent: string;
  competition: string;
  score: string;
  matchId: number;
  playerCount: number;
  date: string | null;
  /** Richer summary shown in the success panel so the user can verify
   *  the OCR grabbed the right scorers, venue, headline stats and MOTM
   *  before closing the sheet. All fields are optional for backwards
   *  compatibility with older server versions. */
  venue?: 'home' | 'away' | 'neutral' | null;
  stadium?: string | null;
  xg?: number | null;
  possession?: number | null;
  scorers?: InsertedScorer[];
  motm?: { name: string; rating: number } | null;
  /** Diagnostics for the 0-player banner: what Claude actually extracted
   *  and why each dropped row dropped. All optional for older servers. */
  extractedPlayerCount?: number;
  extractedPlayersWithRating?: number;
  extractedPlayerSample?: string[];
  writeMisses?: Array<{ name: string; reason: string }>;
};

type SuccessSummary = {
  matchesInserted: number;
  duplicates: number;
  playersWithoutPosition: string[];
  /** Per-match roster count. Any zero here is a Claude miss and the UI
   *  should surface it — the match itself saved fine but has no
   *  individual player stats. */
  insertedMatches: InsertedMatch[];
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
  seasonLabel,
}: UploadStatsSheetProps) {
  const legacyUi = usePreferences().legacy;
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
        insertedMatches: (json.insertedMatches as InsertedMatch[]) || [],
      });
      setStage('done');
      if ((Number(json.matchesInserted) || 0) > 0) {
        // Nudge PushCenter to refetch immediately — a fresh upload can
        // fire hattrick / streak / goal_fest / rival_derby /
        // missing_opponent_formation pushes on the server, and on web
        // (no FCM) that refresh is the only path to a live pop banner.
        try {
          window.dispatchEvent(new CustomEvent('fm-match-updated', {
            detail: { source: 'upload-stats' },
          }));
        } catch { /* SSR — nothing to do */ }
        onUploaded();
      }
    } catch (e: any) {
      setError(e.message || 'Upload failed');
      setStage('error');
    }
  };

  const busy = stage === 'compressing' || stage === 'uploading';
  const compressPct = images.length ? Math.round((compressDone / images.length) * 100) : 100;
  // The Claude OCR step after a finished byte-upload has no measurable
  // progress, so the bar goes indeterminate (shimmer) there.
  const reading = stage === 'uploading' && uploadPct >= 100;
  const pct = stage === 'compressing' ? compressPct : uploadPct;

  return (
    <>
      <Sheet
        open={open}
        onClose={onClose}
        desktopWidth={520}
        ariaLabel="Upload match stats"
        header={
          <>
            <div className="bc-head">
              <div className="min-w-0">
                <SheetTitle className="bc-title">Upload Match</SheetTitle>
                <SheetDescription className="bc-desc">Claude OCR{!legacyUi && seasonLabel ? ` · ${seasonLabel}` : ''}</SheetDescription>
              </div>
            </div>
            <SheetCloseButton><span className="bc-x" aria-hidden>✕</span></SheetCloseButton>
          </>
        }
      >
        <div className="bcast">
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
              {/* 01 · Screenshots */}
              <div className="panel">
                <div className="ph">
                  <span className="pn">01</span>
                  <span className="pt">Screenshots<span className="ct">{images.length}/{MAX_IMAGES}</span></span>
                </div>
                <div className="pc">
                  <ImagePicker
                    images={images}
                    onPick={handlePick}
                    onRemove={removeImage}
                    disabled={busy}
                    compressing={stage === 'compressing'}
                    compressDone={compressDone}
                    onPickFromDrive={() => setDriveOpen(true)}
                  />
                </div>
              </div>

              {/* 02 · Notes */}
              <div className="panel">
                <div className="ph">
                  <span className="pn">02</span>
                  <span className="pt">Notes<span className="ct">optional</span></span>
                </div>
                <div className="pc">
                  <textarea
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    rows={3}
                    placeholder="opponent, formation, hints…"
                    className="field"
                    disabled={busy}
                  />
                </div>
              </div>

              {error && (
                <div className="note err"><span className="i">✕</span><span>{error}</span></div>
              )}

              <button type="button" className="btn btn-pri" onClick={handleSubmit} disabled={!canSubmit}>
                {stage === 'compressing'
                  ? `Compressing… ${compressDone}/${images.length || 1}`
                  : stage === 'uploading'
                    ? (uploadPct < 100 ? `Uploading… ${uploadPct}%` : 'Reading with Claude…')
                    : stage === 'error'
                      ? 'Try again'
                      : 'Upload →'}
              </button>

              {busy && (
                <>
                  <div className="stage-tags">
                    <span className={'stg ' + (stage === 'compressing' ? 'now' : 'done')}>Compress</span>
                    <span className={'stg ' + (stage === 'uploading' && !reading ? 'now' : reading ? 'done' : '')}>Upload</span>
                    <span className={'stg ' + (reading ? 'now' : '')}>Read</span>
                  </div>
                  <div className="prog-wrap">
                    <div className={'prog' + (reading ? ' shim' : '')}>
                      <i style={reading ? undefined : { width: `${pct}%` }} />
                    </div>
                    <div className="prog-cap">
                      <span>
                        {stage === 'compressing'
                          ? `Compressing ${compressDone} / ${images.length || 1} images`
                          : reading
                            ? "Reading with Claude… don't close the sheet"
                            : 'Uploading screenshots'}
                      </span>
                      <span className="num">{reading ? '' : `${pct}%`}</span>
                    </div>
                  </div>
                  {reading && (
                    <div className="reading">
                      <span className="pulse" />
                      <div>
                        <div className="rt">Extracting match data</div>
                        <div className="rs">{images.length} screenshots · don't close the sheet</div>
                      </div>
                    </div>
                  )}
                </>
              )}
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
  compressing,
  compressDone,
  onPickFromDrive,
}: {
  images: File[];
  onPick: (files: FileList | null) => void;
  onRemove: (idx: number) => void;
  disabled: boolean;
  compressing: boolean;
  compressDone: number;
  onPickFromDrive?: () => void;
}) {
  const inputRef = React.useRef<HTMLInputElement>(null);
  const legacyUi = usePreferences().legacy;
  const previews = React.useMemo(() => images.map((f) => URL.createObjectURL(f)), [images]);
  React.useEffect(() => {
    return () => {
      for (const url of previews) URL.revokeObjectURL(url);
    };
  }, [previews]);

  return (
    <>
      <div className="thumbs">
        {previews.map((src, i) => (
          <div className="thumb" key={src}>
            <img src={src} alt={`Screenshot ${i + 1}`} />
            {compressing ? (
              <span className={'badge' + (i < compressDone ? '' : ' wait')}>{i < compressDone ? '✓' : '⋯'}</span>
            ) : (
              <button type="button" className="rm" onClick={() => onRemove(i)} disabled={disabled} aria-label="Remove screenshot">✕</button>
            )}
          </div>
        ))}
        {!compressing && images.length < MAX_IMAGES && (
          <button type="button" className="thumb add" onClick={() => inputRef.current?.click()} disabled={disabled}>
            <span className="pl">+</span>
            <span className="pt2">Add</span>
          </button>
        )}
      </div>
      {onPickFromDrive && images.length < MAX_IMAGES && (
        <button type="button" className="btn btn-ghost btn-sm" onClick={onPickFromDrive} disabled={disabled}>
          <span aria-hidden>📁</span> Google Drive
        </button>
      )}
      {!legacyUi && (
        <p className="text-[11.5px] mt-2" style={{ color: 'var(--ink-3)' }}>
          Full-Time Report, Player Ratings and Match Stats tabs work best. Images are resized here before upload.
        </p>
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
    </>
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
    <>
      <div className="success">
        <div className="big num">{summary.matchesInserted}</div>
        <div className="cap">{summary.matchesInserted === 1 ? 'Match Added' : 'Matches Added'}</div>
      </div>

      {/* Per-match breakdown — one card per inserted match showing the
         score, the scorers (with minute + penalty / own-goal tags), the
         venue + stadium, the headline xG/possession and the MOTM. The
         fields degrade gracefully: a basic-mode upload (just the
         scoreline) still renders a card, just without the extras. */}
      {summary.insertedMatches.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {summary.insertedMatches.map((m) => (
            <MatchSummaryCard key={m.matchId} match={m} />
          ))}
        </div>
      )}

      {summary.duplicates > 0 && (
        <div className="note amber">
          <span className="i">⚠</span>
          <span>
            Skipped {summary.duplicates} duplicate {summary.duplicates === 1 ? 'match' : 'matches'} already in this season.
          </span>
        </div>
      )}

      {summary.playersWithoutPosition.length > 0 && (
        <div className="note info">
          <span className="i">ℹ</span>
          <span>
            {summary.playersWithoutPosition.length}{' '}
            {summary.playersWithoutPosition.length === 1 ? 'player has' : 'players have'} no position set — set them later from the squad list.
          </span>
        </div>
      )}

      {/* No-roster warning — the OCR sometimes saves a match without any
         per-player stats (e.g. the uploaded screenshots didn't show the
         ratings panel). Surface it explicitly so the user doesn't have
         to browse to the match to find PLAYERS · 0. */}
      {summary.insertedMatches.some((m) => m.playerCount === 0) && (
        <div className="note amber">
          <span className="i">⚠</span>
          <span style={{ flex: 1, minWidth: 0 }}>
            {(() => {
              const emptyList = summary.insertedMatches.filter((m) => m.playerCount === 0);
              return (
                <>
                  <strong>
                    {emptyList.length} {emptyList.length === 1 ? 'match' : 'matches'} saved with 0 player stats.
                  </strong>{' '}
                  Include the FM "Player Ratings" tab or the "Full-Time Report" sidebar (the column with Rat / Gls / Ast) in the screenshots so the roster can be extracted. You can also add players manually from the match page.
                  <div style={{ marginTop: 6, fontSize: 11, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {emptyList.map((m) => (
                      <ZeroPlayersDiagnostic key={m.matchId} match={m} />
                    ))}
                  </div>
                </>
              );
            })()}
          </span>
        </div>
      )}

      <button type="button" className="btn btn-pri" onClick={onClose}>Done</button>
    </>
  );
}

/** Per-match diagnostic row inside the "0 player stats" amber banner.
 *  Shows the scoreline, how many names Claude actually extracted, how
 *  many of those had a rating, a sample of the names it saw, and the
 *  first few rejection reasons from the write loop. Lets the user tell
 *  AT A GLANCE whether the problem is "Claude didn't see the ratings
 *  panel at all" vs "it saw them but every row had rating=0" vs "names
 *  conflicted with an existing player". */
function ZeroPlayersDiagnostic({ match }: { match: InsertedMatch; key?: React.Key }) {
  const header = `${match.opponent} ${match.score}${match.date ? ` (${match.date})` : ''}`;
  const extracted = match.extractedPlayerCount ?? 0;
  const withRating = match.extractedPlayersWithRating ?? 0;
  const sample = match.extractedPlayerSample ?? [];
  const misses = match.writeMisses ?? [];
  const uniqueReasons = Array.from(
    new Map(misses.map((m) => [m.reason, m])).values(),
  ).slice(0, 3);
  const diagnosis: string | null =
    extracted === 0
      ? 'Claude saw no player ratings panel in these screenshots.'
      : withRating === 0
        ? `Claude extracted ${extracted} player row${extracted === 1 ? '' : 's'} but none had a numeric rating — the Rat column was blank or unreadable.`
        : null;
  return (
    <div style={{
      padding: '6px 8px',
      borderRadius: 6,
      background: 'rgba(0,0,0,0.14)',
      fontFamily: 'var(--font-mono, monospace)',
      lineHeight: 1.4,
    }}>
      <div style={{ fontWeight: 700 }}>{header}</div>
      <div style={{ color: 'var(--ink-3)' }}>
        Claude extracted <strong style={{ color: 'var(--ink-2)' }}>{extracted}</strong> player row{extracted === 1 ? '' : 's'}
        {extracted > 0 && (
          <> · <strong style={{ color: 'var(--ink-2)' }}>{withRating}</strong> with a rating</>
        )}
      </div>
      {diagnosis && (
        <div style={{ marginTop: 2, color: 'var(--ink-2)' }}>{diagnosis}</div>
      )}
      {sample.length > 0 && (
        <div style={{ marginTop: 2, color: 'var(--ink-3)' }}>
          Names seen: {sample.join(', ')}{(extracted > sample.length) ? ` …+${extracted - sample.length}` : ''}
        </div>
      )}
      {uniqueReasons.length > 0 && (
        <div style={{ marginTop: 2, color: 'var(--ink-3)' }}>
          Dropped: {uniqueReasons.map((r) => r.reason).join(' · ')}
        </div>
      )}
    </div>
  );
}

/** One inserted-match card in the success panel.
 *  Shows the scoreline, scorers with minute + penalty/OG tags, venue +
 *  stadium, headline xG / possession, and the MOTM — everything the
 *  user needs to confirm the OCR grabbed the right match before closing.
 *  Every extended field is optional so older server responses (without
 *  the extras) still render a slim card. */
function MatchSummaryCard({ match }: { match: InsertedMatch; key?: React.Key }) {
  const scoreParts = match.score.split('-');
  const scoreFor = Number(scoreParts[0]);
  const scoreAgainst = Number(scoreParts[1]);
  const result =
    Number.isFinite(scoreFor) && Number.isFinite(scoreAgainst)
      ? scoreFor > scoreAgainst
        ? 'W'
        : scoreFor === scoreAgainst
          ? 'D'
          : 'L'
      : null;
  const tone =
    result === 'W' ? 'var(--pos, #10b981)' : result === 'L' ? 'var(--neg, #ef4444)' : 'var(--ink-3)';
  const venueLabel =
    match.venue === 'home' ? 'Home' : match.venue === 'away' ? 'Away' : match.venue === 'neutral' ? 'Neutral' : null;
  // Collapse scorers by player so a hat-trick reads "Gabay 52', 69', 81'"
  // on one line instead of three — matches the FM match-summary layout
  // the user already recognises.
  const groupedScorers = React.useMemo(() => {
    const scorers = match.scorers ?? [];
    const groups = new Map<string, { name: string; events: InsertedScorer[] }>();
    for (const s of scorers) {
      const key = (s.is_own_goal ? '(OG) ' : '') + s.name;
      const g = groups.get(key);
      if (g) g.events.push(s);
      else groups.set(key, { name: key, events: [s] });
    }
    return Array.from(groups.values());
  }, [match.scorers]);

  return (
    <div
      style={{
        padding: '10px 12px',
        borderRadius: 10,
        background: 'var(--surface-2, var(--surface))',
        border: '1px solid var(--line-soft)',
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
        <strong style={{ fontSize: 13, color: 'var(--ink)' }}>vs {match.opponent}</strong>
        <span style={{ fontSize: 15, fontWeight: 800, color: tone, fontFamily: 'var(--font-mono, monospace)' }}>
          {match.score}
        </span>
        {result && (
          <span
            style={{
              fontSize: 9,
              fontWeight: 800,
              textTransform: 'uppercase',
              letterSpacing: '0.08em',
              padding: '2px 6px',
              borderRadius: 6,
              background: `color-mix(in srgb, ${tone} 18%, transparent)`,
              color: tone,
            }}
          >
            {result === 'W' ? 'Won' : result === 'D' ? 'Draw' : 'Lost'}
          </span>
        )}
      </div>

      <div style={{ fontSize: 11, color: 'var(--ink-3)', display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {match.competition && <span>{match.competition}</span>}
        {match.date && <span>· {match.date}</span>}
        {venueLabel && <span>· {venueLabel}</span>}
        {match.stadium && <span>· {match.stadium}</span>}
      </div>

      {groupedScorers.length > 0 && (
        <div style={{ fontSize: 11.5, color: 'var(--ink-2)', lineHeight: 1.5 }}>
          <span style={{ fontSize: 9, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--ink-3)', marginRight: 6 }}>
            Scorers
          </span>
          {groupedScorers.map((g, i) => (
            <span key={g.name}>
              {i > 0 && <span style={{ color: 'var(--ink-4)' }}> · </span>}
              <strong style={{ color: 'var(--ink)' }}>{g.name}</strong>{' '}
              <span style={{ color: 'var(--ink-3)' }}>
                {g.events
                  .map((e) => `${e.minute != null ? e.minute + "'" : '—'}${e.is_penalty ? ' (pen)' : ''}`)
                  .join(', ')}
              </span>
            </span>
          ))}
        </div>
      )}

      {(match.xg != null || match.possession != null || match.motm) && (
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', fontSize: 11, color: 'var(--ink-3)' }}>
          {match.xg != null && (
            <span>
              <strong style={{ color: 'var(--ink)' }}>{match.xg.toFixed(2)}</strong> xG
            </span>
          )}
          {match.possession != null && (
            <span>
              <strong style={{ color: 'var(--ink)' }}>{Math.round(match.possession)}%</strong> poss
            </span>
          )}
          {match.motm && (
            <span>
              ⭐ <strong style={{ color: 'var(--ink)' }}>{match.motm.name}</strong>{' '}
              <span style={{ color: 'var(--ink-3)' }}>{match.motm.rating.toFixed(2)}</span>
            </span>
          )}
        </div>
      )}

      <div style={{ fontSize: 10.5, color: 'var(--ink-4)' }}>
        {match.playerCount} player{match.playerCount === 1 ? '' : 's'} with stats
      </div>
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
  // Per-row "Don't ask again" — default ON so the common path is remember.
  // Server upserts these into player_name_resolutions and applies them
  // automatically on future uploads.
  const [remember, setRemember] = React.useState<Record<string, boolean>>(() => {
    const out: Record<string, boolean> = {};
    for (const n of names) out[n] = true;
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
          rememberResolutions: remember,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      if (json.needsResolution) {
        // Shouldn't usually happen, but guard against new ambiguity.
        throw new Error('Server still reports ambiguous names — try again.');
      }
      if ((Number(json.matchesInserted) || 0) > 0) {
        try {
          window.dispatchEvent(new CustomEvent('fm-match-updated', {
            detail: { source: 'upload-stats-resolved' },
          }));
        } catch { /* SSR */ }
      }
      onResolved({
        matchesInserted: Number(json.matchesInserted) || 0,
        duplicates: (json.duplicateMatches?.length as number) || 0,
        playersWithoutPosition: (json.playersWithoutPosition as string[]) || [],
        insertedMatches: (json.insertedMatches as InsertedMatch[]) || [],
      });
    } catch (e: any) {
      setError(e.message || 'Resolution failed');
      setSubmitting(false);
    }
  };

  return (
    <>
      <div className="panel gold">
        <div className="ph">
          <span className="pn">!</span>
          <span className="pt">Confirm {names.length} {names.length === 1 ? 'name' : 'names'}</span>
        </div>
        <div className="pc">
          {names.map((ocrName) => {
            const options = summary.ambiguousNames[ocrName] ?? [];
            return (
              <div className="uin" key={ocrName}>
                <span className="ul">OCR read · {ocrName}</span>
                <Select
                  className="field w-full"
                  value={choices[ocrName] ?? ''}
                  onChange={(next) => setChoices((prev) => ({ ...prev, [ocrName]: next }))}
                  options={options.map((o) => ({ value: o, label: o }))}
                />
                <label
                  className="flex items-center gap-2 mt-1.5 text-[11.5px] cursor-pointer select-none"
                  style={{ color: 'var(--ink-3)' }}
                >
                  <input
                    type="checkbox"
                    checked={!!remember[ocrName]}
                    onChange={(e) => setRemember((prev) => ({ ...prev, [ocrName]: e.target.checked }))}
                    style={{ accentColor: 'var(--accent)' }}
                  />
                  Don't ask about "{ocrName}" again
                </label>
              </div>
            );
          })}
        </div>
      </div>

      {error && (
        <div className="note err"><span className="i">✕</span><span>{error}</span></div>
      )}

      <div className="row">
        <button type="button" className="btn btn-ghost btn-sm" style={{ flex: 1 }} onClick={onCancel}>
          Start over
        </button>
        <button type="button" className="btn btn-pri btn-sm" style={{ flex: 1 }} onClick={handleSubmit} disabled={!allChosen || submitting}>
          {submitting ? 'Saving…' : 'Confirm & save'}
        </button>
      </div>
    </>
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
