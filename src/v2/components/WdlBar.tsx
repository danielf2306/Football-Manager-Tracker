import * as React from 'react';
import '../styles/home.css';

/** Won / drawn / lost proportions as one bar (Broadcast sheets). */
export function WdlBar({ w, d, l, mini }: { w: number; d: number; l: number; mini?: boolean }) {
  if (w + d + l === 0) return null;
  return (
    <div className={'tp-wdl' + (mini ? ' mini' : '')} role="img" aria-label={`${w} won, ${d} drawn, ${l} lost`}>
      {w > 0 && <span style={{ flex: w, background: 'var(--pos)' }} />}
      {d > 0 && <span style={{ flex: d, background: 'var(--ink-4)' }} />}
      {l > 0 && <span style={{ flex: l, background: 'var(--neg)' }} />}
    </div>
  );
}
