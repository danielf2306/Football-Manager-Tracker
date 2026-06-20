import * as React from 'react';

/* ──────────────────────────────────────────────────────────────────────────
   PlayingStyleCard — the "tactical identity" redesign that replaces the old
   Playing-Style radar/tile-grid. Two stacked cards:

   A. Tactical identity banner — an eyebrow + up to three derived pill tags
      (Possession / Press / Finishing identity).
   B. Metric bars — Possession, xG/match, Conversion, Pressing, each a labelled
      value over a filled track with a one-line caption.

   Advanced (expected-stats) bits — the Press tag, the xG/match row and the
   Pressing row — are conditionally rendered when `advanced` is false, rather
   than CSS-hidden, so they leave no layout gaps.

   #7c5cff is the established Playing-Style category accent — kept literal
   (it is not the team color).
   ────────────────────────────────────────────────────────────────────── */

const STY = '#7c5cff';

export type PlayingStyleKpis = {
  /** Average possession, 0–100. */
  poss: number;
  /** Expected goals per match. */
  xgm: number;
  /** Shot conversion, 0–100 (%). */
  conv: number;
  /** OPPDA / PPDA — opponent passes per defensive action (lower = higher press). */
  oppda: number;
};

export type PlayingStyleCardProps = PlayingStyleKpis & {
  advanced: boolean;
  className?: string;
};

export function PlayingStyleCard({
  poss,
  xgm,
  conv,
  oppda,
  advanced,
  className,
}: PlayingStyleCardProps) {
  const tags = [
    {
      t: poss > 55 ? 'Possession-Dominant' : poss >= 45 ? 'Balanced Build-Up' : 'Counter-Attacking',
      adv: false,
    },
    { t: oppda <= 9 ? 'High Press' : oppda <= 14 ? 'Mid Block' : 'Low Block', adv: true },
    { t: conv >= 14 ? 'Clinical' : conv >= 10 ? 'Efficient' : 'Wasteful', adv: false },
  ].filter((tag) => advanced || !tag.adv);

  const metrics = [
    {
      label: 'Possession',
      val: Math.min(1, poss / 100),
      raw: `${poss}%`,
      note: poss > 55 ? 'Controls the ball' : poss >= 45 ? 'Shares the ball' : 'Cedes possession',
      adv: false,
    },
    {
      label: 'xG / match',
      val: Math.min(1, xgm / 4),
      raw: xgm.toFixed(2),
      note: 'Quality of chances created',
      adv: true,
    },
    {
      label: 'Conversion',
      val: Math.min(1, conv / 25),
      raw: `${conv}%`,
      note: 'Shots turned into goals',
      adv: false,
    },
    {
      label: 'Pressing',
      val: Math.max(0.05, 1 - oppda / 30),
      raw: `${oppda} PPDA`,
      note: 'Lower = presses higher',
      adv: true,
    },
  ].filter((m) => advanced || !m.adv);

  return (
    <div className={className}>
      {/* A. Tactical identity banner */}
      <div
        className="rounded-[14px] border bg-[var(--surface)] border-[color:var(--line-soft)] mb-2"
        style={{ borderLeft: `3px solid ${STY}`, padding: '15px 16px 14px' }}
      >
        <div
          className="uppercase text-[color:var(--ink-3)]"
          style={{ fontSize: 9.5, fontWeight: 800, letterSpacing: '0.12em' }}
        >
          Tactical identity
        </div>
        <div className="flex flex-wrap" style={{ gap: 7, marginTop: 10 }}>
          {tags.map((tag) => (
            <span
              key={tag.t}
              style={{
                fontSize: 12.5,
                fontWeight: 800,
                color: STY,
                background: `color-mix(in srgb, ${STY} 14%, transparent)`,
                borderRadius: 999,
                padding: '6px 13px',
              }}
            >
              {tag.t}
            </span>
          ))}
        </div>
      </div>

      {/* B. Metric bars */}
      <div className="rounded-[14px] border bg-[var(--surface)] border-[color:var(--line-soft)] overflow-hidden">
        {metrics.map((m, i) => (
          <div key={m.label}>
            {i > 0 && <div className="border-t border-[color:var(--line-soft)]" />}
            <div style={{ padding: '13px 15px' }}>
              <div className="flex items-baseline justify-between" style={{ marginBottom: 8 }}>
                <span style={{ fontSize: 12.5, fontWeight: 700 }}>{m.label}</span>
                <span
                  className="tabular-nums"
                  style={{ fontSize: 15, fontWeight: 800, color: STY }}
                >
                  {m.raw}
                </span>
              </div>
              <div
                style={{
                  height: 7,
                  borderRadius: 999,
                  background: 'var(--surface-3)',
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    height: '100%',
                    borderRadius: 999,
                    width: `${m.val * 100}%`,
                    background: STY,
                  }}
                />
              </div>
              <div
                className="text-[color:var(--ink-3)]"
                style={{ fontSize: 10, fontWeight: 600, marginTop: 6 }}
              >
                {m.note}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
