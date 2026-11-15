import * as React from 'react';
import { LINE } from '../lib/squadPositions';
import { FORM_KEYS, isValidFormation, parseBands, type Slot } from '../lib/bestXI';
import { playerDisplayName } from '../lib/playerDisplay';
import { pitchName } from '../lib/pitchName';
import { usePlayerPhotoSrc } from '../lib/playerPhotos';
import { countryToFlag } from '../lib/countryFlags';
import type { UseLineup } from '../hooks/useLineup';

/* ──────────────────────────────────────────────────────────────────────────
   BestXIPitch — the Best XI hero: a football pitch with auto-picked tokens, a
   formation picker (presets + free-text custom input) and the average-rating
   header. Tapping a token selects its slot (white ring); the swap sheet that
   opens for the selection is wired by the parent.
   ────────────────────────────────────────────────────────────────────── */

const STROKE = 'rgba(255,255,255,.45)';

function PitchToken({
  slot,
  onPick,
  active,
}: {
  slot: Slot;
  onPick?: (s: Slot) => void;
  active: boolean;
  key?: React.Key;
}) {
  const line = LINE[slot.line];
  const p = slot.player as NonNullable<Slot['player']>;
  const { photo, onError } = usePlayerPhotoSrc(p.id);
  const TOKEN = 34;
  // The number moves to a badge on the rim when there's a face to show. It
  // sits OUTSIDE the clipping circle, so the round crop doesn't eat its
  // corner the way it would if it were inside.
  const badge = 13;
  return (
    <button
      type="button"
      onClick={() => onPick?.(slot)}
      className="absolute text-center"
      style={{
        // position:absolute set inline so it can't be overridden by the
        // .fmx-press base rule (which forces position:relative).
        position: 'absolute',
        left: slot.x + '%',
        top: slot.y + '%',
        transform: 'translate(-50%,-50%)',
        width: 72,
        background: 'none',
        border: 'none',
        padding: 0,
        cursor: onPick ? 'pointer' : 'default',
        fontFamily: 'inherit',
      }}
    >
      <div className="relative mx-auto" style={{ width: TOKEN, height: TOKEN }}>
        <div
          className="fmx-exp fmx-num grid place-items-center"
          style={{
            width: TOKEN,
            height: TOKEN,
            borderRadius: '50%',
            overflow: 'hidden',
            // Behind a photo this is just the rim colour the crop can't cover;
            // with no photo it's the token itself, exactly as before.
            background: line.c,
            color: line.ink,
            fontWeight: 800,
            fontSize: 13,
            border: '2px solid rgba(255,255,255,.8)',
            boxShadow: active
              ? `0 0 0 3px ${line.c}, 0 0 0 5px rgba(255,255,255,.85)`
              : '0 3px 8px rgba(0,0,0,.32)',
          }}
        >
          {photo ? (
            <img
              src={photo}
              alt=""
              loading="lazy"
              decoding="async"
              onError={onError}
              style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
            />
          ) : p.shirt != null ? (
            p.shirt
          ) : (
            '–'
          )}
        </div>
        {photo && p.shirt != null && (
          <span
            className="fmx-exp fmx-num"
            style={{
              position: 'absolute',
              right: -2,
              bottom: -1,
              minWidth: badge,
              height: badge,
              padding: '0 2px',
              display: 'grid',
              placeItems: 'center',
              borderRadius: 999,
              background: line.c,
              color: '#fff',
              fontSize: 8.5,
              fontWeight: 800,
              lineHeight: 1,
              border: '1.5px solid rgba(255,255,255,.9)',
            }}
          >
            {p.shirt}
          </span>
        )}
      </div>
      <div
        className="flex items-center justify-center"
        style={{ marginTop: 3, gap: 4 }}
      >
        {p.nation ? (
          <span
            aria-hidden
            title={p.nation}
            // Small primary flag before the surname. Only the primary
            // (no second_nation) per the user's ask — the pitch token
            // is compact and a second flag would crowd the shirt name.
            style={{ fontSize: 11, lineHeight: 1, flexShrink: 0, filter: 'drop-shadow(0 1px 2px rgba(0,0,0,.55))' }}
          >
            {countryToFlag(p.nation)}
          </span>
        ) : null}
        <span
          className="truncate"
          // The surname alone — a full name was cut off with "…" under the token.
          title={playerDisplayName(p.name)}
          style={{ fontSize: 10.5, fontWeight: 700, color: '#fff', textShadow: '0 1px 3px rgba(0,0,0,.65)', minWidth: 0 }}
        >
          {pitchName(playerDisplayName(p.name))}
        </span>
      </div>
      <div className="fmx-num" style={{ fontSize: 9.5, fontWeight: 800, color: '#ffe8a3', textShadow: '0 1px 2px rgba(0,0,0,.65)' }}>
        {p.rating.toFixed(2)}
      </div>
    </button>
  );
}

export function Pitch({
  slots,
  onPick,
  activeIdx,
}: {
  slots: Slot[];
  onPick?: (s: Slot) => void;
  activeIdx: number | null;
}) {
  return (
    <div
      className="relative overflow-hidden"
      style={{ height: 392, borderRadius: 13, background: 'linear-gradient(160deg,#1f8a4c,#176b3b)' }}
    >
      {/* mow stripes */}
      <div className="absolute inset-0" style={{ background: 'repeating-linear-gradient(0deg,rgba(255,255,255,.05) 0 28px,transparent 28px 56px)' }} />
      {/* outer box */}
      <div className="absolute" style={{ inset: 8, border: `2px solid ${STROKE}`, borderRadius: 6 }} />
      {/* halfway line */}
      <div className="absolute" style={{ left: 8, right: 8, top: '50%', height: 2, background: STROKE }} />
      {/* centre circle + spot */}
      <div className="absolute" style={{ left: '50%', top: '50%', width: 74, height: 74, marginLeft: -37, marginTop: -37, border: `2px solid ${STROKE}`, borderRadius: '50%' }} />
      <div className="absolute" style={{ left: '50%', top: '50%', width: 6, height: 6, margin: '-3px 0 0 -3px', background: STROKE, borderRadius: '50%' }} />
      {/* penalty boxes */}
      <div className="absolute" style={{ left: '50%', top: 8, width: 120, height: 56, marginLeft: -60, borderLeft: `2px solid ${STROKE}`, borderRight: `2px solid ${STROKE}`, borderBottom: `2px solid ${STROKE}`, borderRadius: '0 0 5px 5px' }} />
      <div className="absolute" style={{ left: '50%', bottom: 8, width: 120, height: 56, marginLeft: -60, borderLeft: `2px solid ${STROKE}`, borderRight: `2px solid ${STROKE}`, borderTop: `2px solid ${STROKE}`, borderRadius: '5px 5px 0 0' }} />
      {slots.filter((s) => s.player).map((s) => (
        <PitchToken key={s.idx} slot={s} onPick={onPick} active={activeIdx === s.idx} />
      ))}
    </div>
  );
}

function FormationChips({ form, setForm }: { form: string; setForm: (f: string) => void }) {
  const [txt, setTxt] = React.useState('');
  const [err, setErr] = React.useState(false);
  const isPreset = (FORM_KEYS as readonly string[]).includes(form);
  const chips = isPreset ? [...FORM_KEYS] : [...FORM_KEYS, form];

  const apply = () => {
    const v = txt.trim();
    if (isValidFormation(v)) {
      setForm(parseBands(v).join('-'));
      setTxt('');
      setErr(false);
    } else {
      setErr(true);
    }
  };

  return (
    <div style={{ margin: '0 2px 11px' }}>
      <div className="flex flex-wrap" style={{ gap: 6 }}>
        {chips.map((k) => {
          const on = form === k;
          return (
            <button
              key={k}
              type="button"
              onClick={() => setForm(k)}
              className="fmx-press fmx-num"
              style={{
                flex: '1 1 0',
                minWidth: 58,
                height: 30,
                borderRadius: 9,
                cursor: 'pointer',
                fontFamily: 'inherit',
                fontWeight: 800,
                fontSize: 12,
                letterSpacing: '0.02em',
                border: '1px solid ' + (on ? 'transparent' : 'var(--line)'),
                background: on ? 'var(--accent-strong, var(--accent))' : 'var(--surface-2)',
                color: on ? 'var(--on-accent)' : 'var(--ink-2)',
              }}
            >
              {k}
            </button>
          );
        })}
      </div>
      <div className="flex items-center" style={{ gap: 6, marginTop: 7 }}>
        <input
          value={txt}
          onChange={(e) => {
            setTxt(e.target.value);
            setErr(false);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') apply();
          }}
          placeholder="Custom — e.g. 3-4-1-2"
          inputMode="numeric"
          className="fmx-num flex-1 min-w-0"
          style={{
            height: 34,
            fontSize: 13,
            padding: '0 12px',
            borderRadius: 10,
            background: 'var(--surface-2)',
            border: '1px solid ' + (err ? 'var(--neg)' : 'var(--line)'),
            color: 'var(--ink)',
            outline: 'none',
          }}
        />
        <button
          type="button"
          onClick={apply}
          className="fmx-press shrink-0"
          style={{ height: 34, padding: '0 16px', borderRadius: 10, border: 'none', background: 'var(--accent-strong, var(--accent))', color: 'var(--on-accent)', fontFamily: 'inherit', fontWeight: 700, fontSize: 13, cursor: 'pointer' }}
        >
          Set
        </button>
      </div>
      <div style={{ fontSize: 10, fontWeight: 600, color: err ? 'var(--neg)' : 'var(--ink-4)', marginTop: 5, marginLeft: 2 }}>
        {err
          ? 'Outfield numbers must add up to 10 (GK is automatic).'
          : 'GK is always 1 — type the 10 outfielders, e.g. 4-2-3-1.'}
      </div>
    </div>
  );
}

export function BestXICard({
  form, changeForm, lineup, picking, setPicking, avg, pickCount, resetPicks,
}: UseLineup & { avg: string }) {
  return (
    <div className="rounded-2xl border" style={{ background: 'var(--surface)', borderColor: 'var(--line-soft)', padding: 12 }}>
      <div className="flex items-start justify-between" style={{ margin: '2px 4px 11px' }}>
        <div>
          <div className="flex items-center" style={{ gap: 7 }}>
            <span style={{ fontSize: 9.5, fontWeight: 800, letterSpacing: '0.13em', color: 'var(--ink-3)' }}>BEST XI</span>
            {pickCount > 0 && (
              <span
                className="fmx-num"
                style={{
                  fontSize: 9, fontWeight: 800, letterSpacing: '.04em', padding: '1px 6px',
                  borderRadius: 999, background: 'var(--surface-3)', color: 'var(--ink-3)',
                }}
              >
                {pickCount} PICKED
              </span>
            )}
          </div>
          <div style={{ fontSize: 11, color: 'var(--ink-3)', fontWeight: 600, marginTop: 2 }}>
            {pickCount > 0 ? (
              <>
                Your picks are saved.{' '}
                <button
                  type="button"
                  onClick={resetPicks}
                  style={{
                    background: 'none', border: 'none', padding: 0, font: 'inherit',
                    color: 'var(--accent)', fontWeight: 700, cursor: 'pointer', textDecoration: 'underline',
                  }}
                >
                  Reset to auto
                </button>
              </>
            ) : (
              'Tap a number to swap a player'
            )}
          </div>
        </div>
        <div className="text-right">
          <div style={{ fontSize: 9.5, fontWeight: 800, letterSpacing: '0.1em', color: 'var(--ink-3)' }}>AVG RATING</div>
          <div className="fmx-exp fmx-num" style={{ fontSize: 18, fontWeight: 800, color: '#2faa72', marginTop: 1 }}>{avg}</div>
        </div>
      </div>
      <FormationChips form={form} setForm={changeForm} />
      <Pitch slots={lineup} onPick={(s) => setPicking(picking === s.idx ? null : s.idx)} activeIdx={picking} />
    </div>
  );
}
