import * as React from 'react';
import '../styles/sheets.css';

/* ──────────────────────────────────────────────────────────────────────────
   ComingSoon — generic placeholder used by tabs that don't have their real
   view built yet, in the Broadcast empty-state layout (64px icon tile +
   title + description).
   ────────────────────────────────────────────────────────────────────── */

export function ComingSoon({
  title,
  description,
  icon,
}: {
  title: string;
  description: string;
  icon?: React.ReactNode;
}) {
  return (
    <div className="bcast max-w-md mx-auto" style={{ padding: '28px 20px' }}>
      <div className="empty">
        <div className="ei" aria-hidden>{icon ?? '🚧'}</div>
        <div className="et">{title}</div>
        <div className="ed">{description}</div>
      </div>
    </div>
  );
}
