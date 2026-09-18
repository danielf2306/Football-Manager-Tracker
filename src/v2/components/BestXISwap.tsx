import * as React from 'react';
import { X } from 'lucide-react';
import { LINE, lineOf } from '../lib/squadPositions';
import { swapRank, APP_GATE, type Slot, type XIPlayer } from '../lib/bestXI';
import { ShirtBadge, RatingChip, U21Badge } from './SquadBits';
import { playerDisplayName } from '../lib/playerDisplay';
import { countryToFlag } from '../lib/countryFlags';

/* ──────────────────────────────────────────────────────────────────────────
   BestXISwap — the "Change Player" sheet for a selected pitch slot. Lists every
   player who can fill the slot, ranked natural → secondary (role · 2nd) → cover,
   regulars first then by rating. Choosing swaps/replaces via the parent's
   `choose`; the header average updates live.
   ────────────────────────────────────────────────────────────────────── */

export function SwapCard({
  slot,
  squad,
  lineup,
  onChoose,
  onClose,
}: {
  slot: Slot;
  squad: XIPlayer[];
  lineup: Slot[];
  onChoose: (slotIdx: number, player: XIPlayer) => void;
  onClose: () => void;
}) {
  const line = LINE[slot.line];
  const onPitch = React.useMemo(
    () => new Set(lineup.filter((s) => s.player).map((s) => (s.player as XIPlayer).name)),
    [lineup]
  );
  const cands = React.useMemo(
    () =>
      squad
        .filter((p) => swapRank(p, slot) < 3)
        .sort(
          (a, b) =>
            swapRank(a, slot) - swapRank(b, slot) ||
            Number(b.apps >= APP_GATE) - Number(a.apps >= APP_GATE) ||
            b.rating - a.rating
        ),
    [squad, slot]
  );
  const cur = slot.player ? slot.player.name : null;

  return (
    <div className="rounded-2xl overflow-hidden" style={{ background: 'var(--surface)', border: `1.5px solid ${line.c}`, boxShadow: '0 14px 34px -16px rgba(0,0,0,.3)' }}>
      <div className="flex items-center" style={{ gap: 9, padding: '12px 14px', borderBottom: '1px solid var(--line-soft)' }}>
        <i style={{ width: 9, height: 9, borderRadius: 3, background: line.c }} />
        <div className="flex-1 min-w-0">
          <div style={{ fontSize: 9.5, fontWeight: 800, letterSpacing: '0.1em', color: 'var(--ink-3)' }}>CHANGE PLAYER</div>
          <div style={{ fontWeight: 800, fontSize: 14 }}>
            {line.full} · <span style={{ color: line.c }}>{slot.role}</span>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="fmx-press grid place-items-center shrink-0"
          style={{ width: 30, height: 30, borderRadius: 9, background: 'var(--surface-2)', border: '1px solid var(--line)', color: 'var(--ink-2)', cursor: 'pointer' }}
          aria-label="Close"
        >
          <X size={16} />
        </button>
      </div>
      <div style={{ maxHeight: 296, overflowY: 'auto' }}>
        {cands.map((p, i) => {
          const isCur = p.name === cur;
          const elsewhere = !isCur && onPitch.has(p.name);
          const r = swapRank(p, slot);
          const tag = r === 0 ? null : r === 1 ? `${slot.role} · 2nd` : 'cover';
          const tagCol = r === 1 ? { background: line.soft, color: line.c } : { background: 'var(--surface-3)', color: 'var(--ink-3)' };
          const pLine = lineOf(p.pos) ?? slot.line;
          return (
            <button
              key={p.name}
              type="button"
              onClick={() => onChoose(slot.idx, p)}
              className="fmx-press flex items-center w-full text-left"
              style={{
                gap: 11,
                padding: '10px 14px',
                background: isCur ? line.soft : 'transparent',
                border: 'none',
                borderTop: i ? '1px solid var(--line-soft)' : 'none',
                cursor: 'pointer',
                fontFamily: 'inherit',
              }}
            >
              <ShirtBadge shirt={p.shirt} line={pLine} size={30} playerId={p.id} />
              <div className="flex-1 min-w-0">
                <div className="flex items-center" style={{ gap: 6 }}>
                  {p.nation ? (
                    <span aria-hidden title={p.nation} style={{ fontSize: 13, lineHeight: 1, flexShrink: 0 }}>
                      {countryToFlag(p.nation)}
                    </span>
                  ) : null}
                  <span style={{ fontWeight: 700, fontSize: 13.5 }}>{playerDisplayName(p.name)}</span>
                  {p.youth && <U21Badge />}
                  {tag && (
                    <span className="inline-grid place-items-center font-bold" style={{ height: 16, padding: '0 6px', fontSize: 9, borderRadius: 999, ...tagCol }}>
                      {tag}
                    </span>
                  )}
                  {elsewhere && (
                    <span className="inline-grid place-items-center font-bold" style={{ height: 16, padding: '0 6px', fontSize: 9, borderRadius: 999, background: 'var(--surface-3)', color: 'var(--ink-3)' }}>
                      on pitch
                    </span>
                  )}
                </div>
                <div style={{ fontSize: 10.5, color: 'var(--ink-3)', fontWeight: 700, marginTop: 2 }}>
                  <span style={{ color: LINE[pLine].c }}>{p.pos ?? '–'}</span> · {p.apps} apps
                </div>
              </div>
              {isCur ? (
                <span className="inline-grid place-items-center font-bold shrink-0" style={{ height: 22, padding: '0 9px', borderRadius: 999, background: line.soft, color: line.c, fontSize: 11 }}>
                  Current
                </span>
              ) : (
                <RatingChip r={p.rating} />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
