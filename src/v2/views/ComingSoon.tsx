import * as React from 'react';
import { KpiTile } from '@/src/components/ui/KpiTile';
import { EmptyState } from '@/src/components/ui/EmptyState';

/* ──────────────────────────────────────────────────────────────────────────
   ComingSoon — generic placeholder used by tabs that don't have their
   real view built yet. Each screen will replace this in its own PR.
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
    <div className="max-w-6xl mx-auto px-3 md:px-6 py-8 md:py-10">
      <KpiTile>
        <EmptyState icon={icon ?? <span>🚧</span>} title={title} description={description} />
      </KpiTile>
    </div>
  );
}
