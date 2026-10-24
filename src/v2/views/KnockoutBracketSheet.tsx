import * as React from 'react';
import {
  Sheet,
  SheetTitle,
  SheetDescription,
  SheetCloseButton,
} from '@/src/components/ui/Sheet';
import { useToast } from '../hooks/ToastProvider';
import { onDataChanged } from '../hooks/useFetch';
import { ClubCrest } from '../components/ClubCrest';
import '../styles/sheets.css';
import { alignFeeders, alignCupRound } from '../lib/bracketFeeders';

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

type RoundKey = 'r32' | 'playoff' | 'r16' | 'qf' | 'sf' | 'final';

const ROUND_META: Record<RoundKey, { label: string; order: number }> = {
  r32: { label: 'Round of 32', order: -1 },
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
  /** The user's own club name. Ties involving this team get a team-colour
   *  highlight (card border + path colour from Playoff through to the Final)
   *  so the user's road to the trophy is one glance to pick out. */
  userTeamName?: string | null;
  onClose: () => void;
};

type Stage = 'idle' | 'compressing' | 'uploading' | 'error';

export function KnockoutBracketSheet({
  open,
  seasonId,
  participatingCompetitions,
  defaultCompetition,
  userTeamName,
  onClose,
}: KnockoutBracketSheetProps) {
  const availComps = COMPETITIONS.filter((c) => participatingCompetitions.includes(c.key));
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

  // What the in-game plugin sends re-loads the open bracket in place.
  const [reloads, setReloads] = React.useState(0);
  React.useEffect(() => (open ? onDataChanged(() => setReloads((n) => n + 1)) : undefined), [open]);
  const shownFor = React.useRef<string | null>(null);

  // Fetch bracket whenever competition changes.
  React.useEffect(() => {
    if (!open || seasonId === null || !competition) return;
    let cancelled = false;
    const key = `${seasonId}|${competition}`;
    // A reload of the bracket on screen keeps it there until the fresh one lands.
    if (shownFor.current !== key) {
      setLoading(true);
      setBracket(null);
      setError(null);
    }
    shownFor.current = key;
    fetch(`/api/seasons/${seasonId}/knockouts?competition=${encodeURIComponent(competition)}`)
      .then((r) => r.json())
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
  }, [open, seasonId, competition, reloads]);

  React.useEffect(() => { if (!open) shownFor.current = null; }, [open]);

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
      desktopWidth={1020}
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
                  <BracketTree ties={bracket.ties} userTeamName={userTeamName ?? null} />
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

/* ──────────────────────────────────────────────────────────────────────────
   Layout constants for the tournament tree. Playoff and R16 share the
   same vertical rhythm (one Playoff tie feeds one R16 slot), QF doubles
   it (two R16 ties converge to one QF), SF doubles again, Final is one
   card centred on the SF midpoint. Column widths are fixed so the SVG
   connector paths line up to the exact pixel.
   ────────────────────────────────────────────────────────────────────── */
const CARD_W = 180;
const CARD_H = 48;
const COL_GUTTER = 22;
const COL_SPAN = CARD_W + COL_GUTTER;
const BASE_STEP = 88;
const TOP_PAD = 18;
const HEADER_H = 28;

/** A column: its round, how many cards, and its depth — a card at level L
 *  sits on the midpoint of the two level-(L-1) cards feeding it. */
type LayoutRound = { key: RoundKey; label: string; col: number; slots: number; level: number };

/** UEFA: the play-off feeds the R16 one-to-one, then halves. */
const UEFA_LAYOUT: LayoutRound[] = [
  { key: 'playoff', label: 'Playoff', col: 0, slots: 8, level: 0 },
  { key: 'r16', label: 'Round of 16', col: 1, slots: 8, level: 0 },
  { key: 'qf', label: 'Quarter-Final', col: 2, slots: 4, level: 1 },
  { key: 'sf', label: 'Semi-Final', col: 3, slots: 2, level: 2 },
  { key: 'final', label: 'Final', col: 4, slots: 1, level: 3 },
];

/** A domestic cup from its 32-team round: every round halves. */
const CUP_LAYOUT: LayoutRound[] = [
  { key: 'r32', label: 'Round of 32', col: 0, slots: 16, level: 0 },
  { key: 'r16', label: 'Round of 16', col: 1, slots: 8, level: 1 },
  { key: 'qf', label: 'Quarter-Final', col: 2, slots: 4, level: 2 },
  { key: 'sf', label: 'Semi-Final', col: 3, slots: 2, level: 3 },
  { key: 'final', label: 'Final', col: 4, slots: 1, level: 4 },
];

/** A cup tree from its first round with ties — the State Cup from its
 *  32-team round, the Toto Cup (no groups for us) from its semi-finals —
 *  so no empty columns lead into it. */
function cupLayoutFrom(ties: KnockoutTie[]): LayoutRound[] {
  const has = new Set(ties.map((t) => t.round_key));
  const start = Math.max(0, CUP_LAYOUT.findIndex((r) => has.has(r.key)));
  return CUP_LAYOUT.slice(start).map((r, i) => ({ ...r, col: i, level: r.level - CUP_LAYOUT[start].level }));
}

/** Y of a card's TOP at (level, slot): the midpoint of the 2^level
 *  first-column rows it covers. Centre of card = this + CARD_H/2. */
function yOf(level: number, slot: number): number {
  const span = 2 ** level;
  return TOP_PAD + (slot * span + (span - 1) / 2) * BASE_STEP;
}

function xOf(col: number): number {
  return col * COL_SPAN;
}

/** Classic bracket connector: step from (xA, yA) to (xB, yB). Horizontal
 *  then vertical then horizontal, meeting at the midpoint — degenerates
 *  to a flat line when yA == yB. */
function stepPath(xA: number, yA: number, xB: number, yB: number): string {
  const xMid = (xA + xB) / 2;
  return `M ${xA} ${yA} L ${xMid} ${yA} L ${xMid} ${yB} L ${xB} ${yB}`;
}

type ConnectorColour = 'default' | 'won' | 'user';

export function BracketTree({
  ties,
  userTeamName,
  fit = false,
  variant = 'uefa',
}: {
  ties: KnockoutTie[];
  userTeamName: string | null;
  /** Zoomed out: the whole tree scaled down to the container's width
   *  instead of scrolling sideways. */
  fit?: boolean;
  /** 'cup': a domestic cup from its 32-team round (State Cup). */
  variant?: 'uefa' | 'cup';
}) {
  const layout = React.useMemo(() => (variant === 'cup' ? cupLayoutFrom(ties) : UEFA_LAYOUT), [variant, ties]);
  const totalW = layout.length * COL_SPAN - COL_GUTTER;
  const totalH = TOP_PAD + layout[0].slots * BASE_STEP;
  const boxRef = React.useRef<HTMLDivElement>(null);
  const [boxW, setBoxW] = React.useState(0);
  React.useEffect(() => {
    const el = boxRef.current;
    if (!fit || !el) return;
    const ro = new ResizeObserver(() => setBoxW(el.clientWidth));
    ro.observe(el);
    setBoxW(el.clientWidth);
    return () => ro.disconnect();
  }, [fit]);
  const scale = fit && boxW > 0 ? Math.min(1, boxW / totalW) : 1;
  // Group ties by round, sorted by slot.
  const byRound = React.useMemo<Record<RoundKey, KnockoutTie[]>>(() => {
    const map: Record<RoundKey, KnockoutTie[]> = {
      r32: [], playoff: [], r16: [], qf: [], sf: [], final: [],
    };
    for (const t of ties) {
      if (map[t.round_key]) map[t.round_key].push(t);
    }
    for (const k of Object.keys(map) as RoundKey[]) {
      map[k].sort((a, b) => a.slot - b.slot);
    }
    return map;
  }, [ties]);
  // Each column's cards in display order, and which rows get a connector
  // (src/v2/lib/bracketFeeders.ts). UEFA: the play-off follows the R16 draw
  // (each tie beside the one its winner reached); the rest go by slot. Cup:
  // every round is drawn anew, so each lines up with the next, from the
  // final back.
  const arranged = React.useMemo(() => {
    const slots = {} as Record<RoundKey, Array<KnockoutTie | null>>;
    const linked = {} as Record<RoundKey, boolean[]>;
    const bySlot = (r: LayoutRound) => {
      slots[r.key] = Array.from({ length: r.slots }, (_, i) => byRound[r.key][i] ?? null);
      linked[r.key] = Array.from({ length: r.slots }, () => true);
    };
    if (variant === 'cup') {
      for (let i = layout.length - 1; i >= 0; i--) {
        const r = layout[i];
        if (i === layout.length - 1) { bySlot(r); continue; }
        const a = alignCupRound<KnockoutTie>(byRound[r.key], slots[layout[i + 1].key], r.slots);
        slots[r.key] = a.slots;
        linked[r.key] = a.linked;
      }
    } else {
      for (const r of layout) bySlot(r);
      const feed = alignFeeders<KnockoutTie>(byRound.playoff, byRound.r16, layout[0].slots);
      slots.playoff = feed.slots;
      linked.playoff = feed.linked;
    }
    return { slots, linked };
  }, [byRound, layout, variant]);

  if (ties.length === 0) {
    return <div className="hint">Bracket is empty.</div>;
  }

  // Does any tie contain the user's team? Walked through to colour the
  // user's path from the earliest round that tie appears in.
  const isUserTie = React.useCallback(
    (t: KnockoutTie | undefined) => {
      if (!t || !userTeamName) return false;
      return t.home_team === userTeamName || t.away_team === userTeamName;
    },
    [userTeamName],
  );

  // Build the connector list. One line per (round i, slot i → round i+1
  // slot i/2 or same). The line's colour reflects winner state of the
  // SOURCE tie: default (not played), won (resolved), user (user's team).
  const connectors = React.useMemo(() => {
    const paths: Array<{ d: string; colour: ConnectorColour }> = [];

    for (let i = 0; i + 1 < layout.length; i++) {
      const fromInfo = layout[i];
      const toInfo = layout[i + 1];
      const converges = fromInfo.slots > toInfo.slots; // 2:1 (slot/2); UEFA play-off→R16 is 1:1
      for (let s = 0; s < fromInfo.slots; s++) {
        if (!arranged.linked[fromInfo.key][s]) continue;
        const sourceTie = arranged.slots[fromInfo.key][s] ?? undefined;
        const targetSlot = converges ? Math.floor(s / 2) : s;
        const yA = yOf(fromInfo.level, s) + CARD_H / 2;
        const yB = yOf(toInfo.level, targetSlot) + CARD_H / 2;
        const xA = xOf(fromInfo.col) + CARD_W;
        const xB = xOf(toInfo.col);
        const colour: ConnectorColour =
          sourceTie && isUserTie(sourceTie)
            ? 'user'
            : sourceTie?.winner_team
              ? 'won'
              : 'default';
        paths.push({ d: stepPath(xA, yA, xB, yB), colour });
      }
    }

    return paths;
  }, [arranged, layout, isUserTie]);

  const stroke = (c: ConnectorColour) =>
    c === 'user'
      ? 'var(--team, var(--accent, #2563eb))'
      : c === 'won'
        ? 'color-mix(in srgb, var(--pos, #16a34a) 55%, var(--line))'
        : 'var(--line)';
  const strokeWidth = (c: ConnectorColour) => (c === 'default' ? 1.2 : 1.8);

  const treeH = totalH + HEADER_H + 8;
  return (
    <div
      ref={boxRef}
      style={{ overflowX: fit ? 'hidden' : 'auto', paddingBottom: 12 }}
    >
      <div
        style={{
          position: 'relative',
          width: totalW,
          height: treeH,
          margin: scale < 1 ? 0 : '0 auto',
          // zoom (not transform) shrinks the layout box too, so the zoomed-out
          // tree leaves no blank full-size area to scroll into.
          zoom: scale < 1 ? scale : undefined,
        }}
      >
        {/* Round headers across the top */}
        {layout.map((r) => (
          <div
            key={`head-${r.key}`}
            style={{
              position: 'absolute',
              left: xOf(r.col),
              top: 0,
              width: CARD_W,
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
            {r.label}
          </div>
        ))}

        {/* SVG connectors behind the cards */}
        <svg
          style={{
            position: 'absolute',
            left: 0,
            top: HEADER_H,
            width: totalW,
            height: totalH,
            pointerEvents: 'none',
          }}
          viewBox={`0 0 ${totalW} ${totalH}`}
          preserveAspectRatio="none"
          aria-hidden
        >
          {connectors.map((p, i) => (
            <path
              key={i}
              d={p.d}
              fill="none"
              stroke={stroke(p.colour)}
              strokeWidth={strokeWidth(p.colour)}
            />
          ))}
        </svg>

        {/* Real + ghost tie cards, absolute-positioned by (round, slot) */}
        {layout.map((r) =>
          Array.from({ length: r.slots }).map((_, slot) => {
            const tie = arranged.slots[r.key][slot] ?? undefined;
            const left = xOf(r.col);
            const top = HEADER_H + yOf(r.level, slot);
            return (
              <div
                key={`${r.key}-${slot}`}
                style={{ position: 'absolute', left, top, width: CARD_W }}
              >
                {tie ? (
                  <TieCard tie={tie} userTeamName={userTeamName} />
                ) : (
                  <GhostTieCard />
                )}
              </div>
            );
          }),
        )}

        {/* Trophy marker under the Final */}
        <div
          style={{
            position: 'absolute',
            left: xOf(layout[layout.length - 1].col),
            top: HEADER_H + yOf(layout[layout.length - 1].level, 0) + CARD_H + 8,
            width: CARD_W,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 2,
            color: 'var(--gold, #e2b43c)',
            pointerEvents: 'none',
          }}
        >
          <span style={{ fontSize: 22 }} aria-hidden>🏆</span>
          <span
            style={{
              fontSize: 9,
              fontWeight: 800,
              letterSpacing: 0.6,
              textTransform: 'uppercase',
              color: 'var(--ink-3)',
            }}
          >
            Champion
          </span>
        </div>
      </div>
    </div>
  );
}

function TieCard({
  tie,
  userTeamName,
  key: _key,
}: {
  tie: KnockoutTie;
  userTeamName: string | null;
  key?: React.Key;
}) {
  const homeWon = tie.winner_team && tie.home_team && tie.winner_team === tie.home_team;
  const awayWon = tie.winner_team && tie.away_team && tie.winner_team === tie.away_team;
  const homeIsUser = !!userTeamName && tie.home_team === userTeamName;
  const awayIsUser = !!userTeamName && tie.away_team === userTeamName;
  const anyUser = homeIsUser || awayIsUser;
  return (
    <div
      style={{
        border: anyUser
          ? '1px solid var(--team, var(--accent, #2563eb))'
          : '1px solid var(--line)',
        borderRadius: 7,
        overflow: 'hidden',
        background: 'var(--surface-2)',
        boxShadow: anyUser
          ? '0 0 0 1px color-mix(in srgb, var(--team, var(--accent, #2563eb)) 55%, transparent), 0 2px 6px color-mix(in srgb, var(--team, var(--accent, #2563eb)) 35%, transparent)'
          : '0 1px 2px rgba(0,0,0,0.2)',
      }}
    >
      <TieSide
        team={tie.home_team}
        agg={tie.agg_home}
        pens={tie.pens_home}
        won={!!homeWon}
        lost={!!awayWon}
        isUser={homeIsUser}
      />
      <div style={{ height: 1, background: 'var(--line-soft)' }} />
      <TieSide
        team={tie.away_team}
        agg={tie.agg_away}
        pens={tie.pens_away}
        won={!!awayWon}
        lost={!!homeWon}
        isUser={awayIsUser}
      />
    </div>
  );
}

function GhostTieCard() {
  return (
    <div
      style={{
        height: CARD_H,
        border: '1px dashed var(--line)',
        borderRadius: 7,
        background: 'transparent',
        opacity: 0.55,
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, color: 'var(--ink-3)', fontStyle: 'italic' }}>
        TBD
      </div>
    </div>
  );
}

function TieSide({
  team,
  agg,
  pens,
  won,
  lost,
  isUser,
  key: _key,
}: {
  team: string | null;
  agg: number | null;
  pens: number | null;
  won: boolean;
  lost: boolean;
  isUser: boolean;
  key?: React.Key;
}) {
  // The full name, not the app-wide first word: a bracket holds Man City and
  // Man Utd (both "Manchester"), SL Benfica ("SL"), Club Brugge ("Club").
  const display = team ?? 'TBD';
  const background = isUser
    ? 'color-mix(in srgb, var(--team, var(--accent, #2563eb)) 22%, var(--surface-2))'
    : won
      ? 'color-mix(in srgb, var(--pos, #16a34a) 14%, var(--surface-2))'
      : 'var(--surface-2)';
  const nameColour = isUser
    ? 'var(--team, var(--accent, #2563eb))'
    : won
      ? 'var(--ink)'
      : 'var(--ink-2)';
  const nameWeight = isUser || won ? 800 : 600;
  const scoreColour = won
    ? 'var(--pos, #16a34a)'
    : isUser
      ? 'var(--team, var(--accent, #2563eb))'
      : 'var(--ink-2)';
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        padding: '5px 7px',
        minHeight: 22,
        background,
        opacity: lost ? 0.5 : 1,
      }}
    >
      <div style={{ flex: '0 0 auto', width: 18, height: 18 }}>
        {team ? <ClubCrest name={team} size={18} /> : null}
      </div>
      <div
        style={{
          flex: 1,
          minWidth: 0,
          fontSize: 11.5,
          fontWeight: nameWeight,
          color: nameColour,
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
          fontSize: 12,
          fontWeight: 800,
          fontVariantNumeric: 'tabular-nums',
          color: scoreColour,
          minWidth: 20,
          textAlign: 'right',
        }}
      >
        {agg != null ? String(agg) : '—'}
        {pens != null ? (
          <span style={{ fontSize: 9, color: 'var(--ink-3)', marginLeft: 2, fontWeight: 700 }}>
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
