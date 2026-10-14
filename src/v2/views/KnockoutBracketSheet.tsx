import * as React from 'react';
import {
  Sheet,
  SheetTitle,
  SheetDescription,
  SheetCloseButton,
} from '@/src/components/ui/Sheet';
import { useToast } from '../hooks/ToastProvider';
import { ClubCrest } from '../components/ClubCrest';
import { clubDisplayName } from '../lib/clubMetaOverrides';
import '../styles/sheets.css';

/* ──────────────────────────────────────────────────────────────────────────
   KnockoutBracketSheet — UEFA knockout bracket (R16 → QF → SF → Final,
   with optional post-league-phase playoff round).

   The user picks the UEFA competition, uploads one or more Football Manager
   screenshots of the bracket, and the server OCRs the ties. We then render
   a column-per-round tree showing every tie's aggregate and winner.

   Replaces the existing bracket per (season, competition) on each upload —
   brackets evolve as more rounds are drawn / played, not multiple snapshots.
   ────────────────────────────────────────────────────────────────────── */

const MAX_DIM = 1600;
const JPEG_QUALITY = 0.85;
const MAX_IMAGES = 4;

type RoundKey = 'playoff' | 'r16' | 'qf' | 'sf' | 'final';

const ROUND_META: Record<RoundKey, { label: string; order: number }> = {
  playoff: { label: 'Playoff', order: 0 },
  r16: { label: 'Round of 16', order: 1 },
  qf: { label: 'Quarter-Final', order: 2 },
  sf: { label: 'Semi-Final', order: 3 },
  final: { label: 'Final', order: 4 },
};

const COMPETITIONS = [
  { key: 'Champions League', label: 'Champions League' },
  { key: 'Europa League', label: 'Europa League' },
  { key: 'Conference League', label: 'Conference League' },
];

export type KnockoutTie = {
  id: number;
  bracket_id: number;
  round_key: RoundKey;
  slot: number;
  home_team: string | null;
  away_team: string | null;
  leg1_home_score: number | null;
  leg1_away_score: number | null;
  leg2_home_score: number | null;
  leg2_away_score: number | null;
  agg_home: number | null;
  agg_away: number | null;
  pens_home: number | null;
  pens_away: number | null;
  winner_team: string | null;
};

export type KnockoutBracket = {
  id: number;
  season_id: number;
  competition: string;
  label: string | null;
  uploaded_at: string;
  ties: KnockoutTie[];
};

export type KnockoutBracketSheetProps = {
  open: boolean;
  seasonId: number | null;
  /** Which UEFA competitions the user is actually playing in this season.
   *  Non-participants aren't offered. */
  participatingCompetitions: string[];
  /** Which competition's bracket to open by default (matches the toggle
   *  the user had active). Falls back to the first participating one. */
  defaultCompetition?: string | null;
  onClose: () => void;
};

type Stage = 'idle' | 'compressing' | 'uploading' | 'error';

export function KnockoutBracketSheet({
  open,
  seasonId,
  participatingCompetitions,
  defaultCompetition,
  onClose,
}: KnockoutBracketSheetProps) {
  const availComps = React.useMemo(
    () => COMPETITIONS.filter((c) => participatingCompetitions.includes(c.key)),
    [participatingCompetitions],
  );
  const [competition, setCompetition] = React.useState<string | null>(null);
  const [bracket, setBracket] = React.useState<KnockoutBracket | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [images, setImages] = React.useState<File[]>([]);
  const [stage, setStage] = React.useState<Stage>('idle');
  const [error, setError] = React.useState<string | null>(null);
  const [uploadOpen, setUploadOpen] = React.useState(false);
  const { showToast } = useToast();
  const inputRef = React.useRef<HTMLInputElement>(null);

  // Keep stable blob: URLs per file for the thumbnail strip.
  const previews = React.useMemo(
    () => images.map((f) => ({ file: f, url: URL.createObjectURL(f) })),
    [images],
  );
  React.useEffect(() => {
    return () => { previews.forEach((p) => URL.revokeObjectURL(p.url)); };
  }, [previews]);

  const prevOpen = React.useRef(false);
  React.useEffect(() => {
    if (!open) {
      setImages([]);
      setStage('idle');
      setError(null);
      setBracket(null);
      setCompetition(null);
      setUploadOpen(false);
      prevOpen.current = false;
      return;
    }
    if (!prevOpen.current) {
      prevOpen.current = true;
      // Pick an initial competition: prefer the toggle the parent passed,
      // else the first one the user is participating in.
      const initial = (defaultCompetition && participatingCompetitions.includes(defaultCompetition))
        ? defaultCompetition
        : (availComps[0]?.key ?? null);
      setCompetition(initial);
    }
  }, [open, defaultCompetition, participatingCompetitions, availComps]);

  // Fetch bracket whenever competition changes.
  React.useEffect(() => {
    if (!open || seasonId === null || !competition) return;
    let cancelled = false;
    setLoading(true);
    setBracket(null);
    setError(null);
    fetch(`/api/seasons/${seasonId}/knockouts?competition=${encodeURIComponent(competition)}`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((json) => {
        if (cancelled) return;
        const b = Array.isArray(json.brackets) && json.brackets.length > 0 ? json.brackets[0] : null;
        setBracket(b);
        setLoading(false);
      })
      .catch((e) => {
        if (cancelled) return;
        setError(e.message || 'Failed to load bracket');
        setLoading(false);
      });
    return () => { cancelled = true; };
  }, [open, seasonId, competition]);

  const addFiles = (list: FileList | null) => {
    if (!list) return;
    const picked = Array.from(list).filter((f) => f.type.startsWith('image/'));
    if (picked.length === 0) return;
    setImages((prev) => {
      const next = [...prev, ...picked].slice(0, MAX_IMAGES);
      if (next.length === prev.length + picked.length) return next;
      showToast({ tone: 'info', message: `Only ${MAX_IMAGES} images per upload — extras dropped.` });
      return next;
    });
  };

  const removeAt = (idx: number) => {
    setImages((prev) => prev.filter((_, i) => i !== idx));
  };

  const canSubmit =
    seasonId !== null &&
    competition !== null &&
    images.length > 0 &&
    stage !== 'compressing' &&
    stage !== 'uploading';

  const handleSubmit = async () => {
    if (!canSubmit || seasonId === null || !competition || images.length === 0) return;
    setError(null);
    setStage('compressing');
    try {
      const compressed = await Promise.all(images.map((f) => compressImage(f)));
      setStage('uploading');
      const res = await fetch(`/api/seasons/${seasonId}/knockouts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ images: compressed, competition }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      showToast({
        tone: 'success',
        message: `${competition} bracket saved · ${(json.ties as unknown[])?.length ?? 0} ties`,
      });
      // Refetch to pull the saved bracket back in display order.
      const r2 = await fetch(`/api/seasons/${seasonId}/knockouts?competition=${encodeURIComponent(competition)}`);
      const j2 = await r2.json().catch(() => ({}));
      const b = Array.isArray(j2.brackets) && j2.brackets.length > 0 ? j2.brackets[0] : null;
      setBracket(b);
      setStage('idle');
      setImages([]);
      setUploadOpen(false);
    } catch (e: any) {
      setError(e.message || 'Upload failed');
      setStage('error');
    }
  };

  const handleDeleteBracket = async () => {
    if (!bracket || !seasonId) return;
    if (!window.confirm(`Delete the ${bracket.competition} bracket?`)) return;
    try {
      const r = await fetch(`/api/seasons/${seasonId}/knockouts/${bracket.id}`, { method: 'DELETE' });
      if (!r.ok) {
        const j = await r.json().catch(() => ({}));
        throw new Error(j.error || `HTTP ${r.status}`);
      }
      setBracket(null);
      showToast({ tone: 'success', message: 'Bracket deleted' });
    } catch (e: any) {
      showToast({ tone: 'error', message: e.message || 'Failed to delete' });
    }
  };

  const busy = stage === 'compressing' || stage === 'uploading';
  const canAddMore = images.length < MAX_IMAGES;

  return (
    <Sheet
      open={open}
      onClose={onClose}
      desktopWidth={780}
      ariaLabel="Knockout bracket"
      header={
        <>
          <div className="bc-head">
            <div className="min-w-0">
              <SheetTitle className="bc-title">Knockout Bracket</SheetTitle>
              <SheetDescription className="bc-desc">
                {competition ? competition : 'UEFA competition tree'}
              </SheetDescription>
            </div>
          </div>
          <SheetCloseButton><span className="bc-x" aria-hidden>✕</span></SheetCloseButton>
        </>
      }
    >
      <div className="bcast">
        {/* Competition picker (only if user plays in >1) */}
        {availComps.length === 0 ? (
          <div className="panel">
            <div className="pc">
              <div className="hint">
                No UEFA competition detected for this season. Play matches in the Champions League, Europa League, or Conference League to enable the bracket.
              </div>
            </div>
          </div>
        ) : availComps.length > 1 ? (
          <div className="panel">
            <div className="ph"><span className="pn">01</span><span className="pt">Competition</span></div>
            <div className="pc">
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {availComps.map((c) => {
                  const active = competition === c.key;
                  return (
                    <button
                      key={c.key}
                      type="button"
                      onClick={() => setCompetition(c.key)}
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
            </div>
          </div>
        ) : null}

        {/* Bracket display OR upload prompt */}
        {competition && (
          loading ? (
            <div className="panel"><div className="pc"><div className="hint">Loading bracket…</div></div></div>
          ) : bracket ? (
            <>
              <div className="panel" style={{ paddingBottom: 0 }}>
                <div className="pc" style={{ paddingBottom: 0 }}>
                  <BracketTree ties={bracket.ties} />
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'space-between', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setUploadOpen((v) => !v)}
                  style={{ flex: '1 1 auto' }}
                >
                  {uploadOpen ? 'Cancel upload' : 'Re-upload bracket'}
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={handleDeleteBracket}
                  style={{ flex: '0 0 auto', color: 'var(--neg, #dc2626)' }}
                >
                  Delete
                </button>
              </div>
            </>
          ) : (
            <div className="panel">
              <div className="pc">
                <div className="hint" style={{ marginBottom: 8 }}>
                  No bracket uploaded yet for {competition}. Upload screenshots of the knockout tree to render it here.
                </div>
                <button
                  type="button"
                  className="btn btn-pri"
                  onClick={() => setUploadOpen(true)}
                >
                  Upload bracket →
                </button>
              </div>
            </div>
          )
        )}

        {/* Upload form */}
        {competition && uploadOpen && (
          <>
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
                    <span className="dz-t">{images.length === 0 ? 'Add bracket screenshot' : 'Add another'}</span>
                    <span className="dz-s">
                      full bracket overview, or per-round shots
                    </span>
                  </button>
                )}
                <input
                  ref={inputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }}
                  className="hidden"
                />
              </div>
            </div>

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
                    : 'Upload bracket →'}
            </button>
          </>
        )}
      </div>
    </Sheet>
  );
}

/* ──────────────────────────────────────────────────────────────────────────
   BracketTree — renders ties as columns, one per round (playoff → final).
   Each tie is a small card with crest + name + score for both sides, with
   the winner emphasised. Horizontal scroll on narrow screens.
   ────────────────────────────────────────────────────────────────────── */

function BracketTree({ ties }: { ties: KnockoutTie[] }) {
  // Group ties by round, sorted by slot.
  const byRound = React.useMemo<Record<RoundKey, KnockoutTie[]>>(() => {
    const map: Record<RoundKey, KnockoutTie[]> = {
      playoff: [], r16: [], qf: [], sf: [], final: [],
    };
    for (const t of ties) {
      if (map[t.round_key]) map[t.round_key].push(t);
    }
    for (const k of Object.keys(map) as RoundKey[]) {
      map[k].sort((a, b) => a.slot - b.slot);
    }
    return map;
  }, [ties]);

  const activeRounds: RoundKey[] = (['playoff', 'r16', 'qf', 'sf', 'final'] as RoundKey[])
    .filter((k) => byRound[k].length > 0);

  if (activeRounds.length === 0) {
    return <div className="hint">Bracket is empty.</div>;
  }

  return (
    <div
      style={{
        display: 'flex',
        gap: 10,
        overflowX: 'auto',
        paddingBottom: 12,
        alignItems: 'stretch',
      }}
    >
      {activeRounds.map((round) => (
        <div
          key={round}
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
            minWidth: 160,
            flex: '0 0 auto',
          }}
        >
          <div
            style={{
              fontSize: 10,
              fontWeight: 800,
              textTransform: 'uppercase',
              letterSpacing: 0.6,
              color: 'var(--ink-3)',
              textAlign: 'center',
              paddingBottom: 4,
              borderBottom: '1px solid var(--line-soft)',
            }}
          >
            {ROUND_META[round].label}
          </div>
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
              justifyContent: 'space-around',
              flex: 1,
            }}
          >
            {byRound[round].map((tie: KnockoutTie) => (
              <TieCard key={tie.id} tie={tie} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function TieCard({ tie }: { tie: KnockoutTie; key?: React.Key }) {
  const homeWon = tie.winner_team && tie.home_team && tie.winner_team === tie.home_team;
  const awayWon = tie.winner_team && tie.away_team && tie.winner_team === tie.away_team;
  return (
    <div
      style={{
        border: '1px solid var(--line)',
        borderRadius: 8,
        overflow: 'hidden',
        background: 'var(--surface)',
      }}
    >
      <TieSide
        team={tie.home_team}
        agg={tie.agg_home}
        pens={tie.pens_home}
        won={!!homeWon}
        lost={!!awayWon}
      />
      <div style={{ height: 1, background: 'var(--line-soft)' }} />
      <TieSide
        team={tie.away_team}
        agg={tie.agg_away}
        pens={tie.pens_away}
        won={!!awayWon}
        lost={!!homeWon}
      />
    </div>
  );
}

function TieSide({
  team,
  agg,
  pens,
  won,
  lost,
}: {
  team: string | null;
  agg: number | null;
  pens: number | null;
  won: boolean;
  lost: boolean;
}) {
  const display = team ? clubDisplayName(team) : 'TBD';
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        padding: '6px 8px',
        background: won ? 'color-mix(in srgb, var(--pos, #16a34a) 10%, var(--surface))' : 'var(--surface)',
        opacity: lost ? 0.55 : 1,
      }}
    >
      <div style={{ flex: '0 0 auto', width: 20, height: 20 }}>
        {team ? <ClubCrest name={team} size={20} /> : null}
      </div>
      <div
        style={{
          flex: 1,
          minWidth: 0,
          fontSize: 12,
          fontWeight: won ? 800 : 600,
          color: won ? 'var(--ink)' : 'var(--ink-2)',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
        title={team ?? 'TBD'}
      >
        {display}
      </div>
      <div
        style={{
          flex: '0 0 auto',
          fontSize: 13,
          fontWeight: 800,
          fontVariantNumeric: 'tabular-nums',
          color: won ? 'var(--pos, #16a34a)' : 'var(--ink-2)',
          minWidth: 24,
          textAlign: 'right',
        }}
      >
        {agg != null ? String(agg) : '—'}
        {pens != null ? (
          <span style={{ fontSize: 9, color: 'var(--ink-3)', marginLeft: 2 }}>
            ({pens})
          </span>
        ) : null}
      </div>
    </div>
  );
}

/* ─── Client-side compression (shared pattern) ─────────────────────────── */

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
