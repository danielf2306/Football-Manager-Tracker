import * as React from 'react';
import {
  Sheet,
  SheetTitle,
  SheetDescription,
  SheetCloseButton,
} from '@/src/components/ui/Sheet';
import { KpiTile } from '@/src/components/ui/KpiTile';
import { LabelTiny } from '@/src/components/ui/LabelTiny';
import { useFetch } from '../hooks/useFetch';

/* ──────────────────────────────────────────────────────────────────────────
   AchievementsSheet — V9's achievements modal ported to V10.

   /api/seasons/:id/achievements already returns the full list (V9
   handler, unchanged): every achievement carries title / description /
   icon / unlocked flag / progress / target. We render unlocked ones
   first (gold tile), in-progress next (progress bar), and locked-no-
   progress at the bottom.
   ────────────────────────────────────────────────────────────────────── */

type Achievement = {
  id: string;
  title: string;
  description: string;
  icon: string;
  unlocked: boolean;
  progress?: number;
  target?: number;
  date?: string;
};

type Response = { achievements?: Achievement[] } | Achievement[];

export type AchievementsSheetProps = {
  open: boolean;
  seasonId: number | null;
  seasonName: string | null;
  onClose: () => void;
};

export function AchievementsSheet({
  open,
  seasonId,
  seasonName,
  onClose,
}: AchievementsSheetProps) {
  const url = open && seasonId != null ? `/api/seasons/${seasonId}/achievements` : null;
  const { data, loading } = useFetch<Response>(url, {
    persistKey: url ?? undefined,
  });
  const list = React.useMemo<Achievement[]>(() => {
    if (!data) return [];
    if (Array.isArray(data)) return data;
    return data.achievements ?? [];
  }, [data]);

  const unlocked = list.filter((a) => a.unlocked);
  const inProgress = list.filter((a) => !a.unlocked && (a.progress ?? 0) > 0);
  const locked = list.filter((a) => !a.unlocked && (a.progress ?? 0) === 0);

  return (
    <Sheet
      open={open}
      onClose={onClose}
      desktopWidth={500}
      ariaLabel="Achievements"
      header={
        <>
          <div className="min-w-0">
            <SheetTitle>Achievements</SheetTitle>
            <SheetDescription>
              {seasonName ?? 'Season'} ·{' '}
              {unlocked.length} / {list.length} unlocked
            </SheetDescription>
          </div>
          <SheetCloseButton>✕</SheetCloseButton>
        </>
      }
    >
      <div className="p-4 space-y-4">
        {loading && list.length === 0 ? (
          <p className="text-center text-[11px] text-[color:var(--ink-3)] py-6">Loading…</p>
        ) : list.length === 0 ? (
          <p className="text-center text-[11px] text-[color:var(--ink-3)] py-6">
            No achievements to track yet — upload matches to unlock the first.
          </p>
        ) : (
          <>
            {unlocked.length > 0 && (
              <Section label="Unlocked">
                {unlocked.map((a) => (
                  <Row key={a.id} achievement={a} />
                ))}
              </Section>
            )}
            {inProgress.length > 0 && (
              <Section label="In progress">
                {inProgress.map((a) => (
                  <Row key={a.id} achievement={a} />
                ))}
              </Section>
            )}
            {locked.length > 0 && (
              <Section label="Locked">
                {locked.map((a) => (
                  <Row key={a.id} achievement={a} />
                ))}
              </Section>
            )}
          </>
        )}
      </div>
    </Sheet>
  );
}

function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <section>
      <LabelTiny className="mb-2">{label}</LabelTiny>
      <KpiTile noPadding className="overflow-hidden">
        <ul className="divide-y divide-[#1f2030]">{children}</ul>
      </KpiTile>
    </section>
  );
}

function Row({ achievement }: { achievement: Achievement; key?: React.Key }) {
  const ratio =
    achievement.target && achievement.target > 0
      ? Math.min(1, (achievement.progress ?? 0) / achievement.target)
      : achievement.unlocked
        ? 1
        : 0;
  return (
    <li className="px-3 py-2.5">
      <div className="flex items-baseline justify-between gap-3">
        <div className="min-w-0">
          <p
            className={
              'text-sm font-bold truncate ' +
              (achievement.unlocked ? 'text-amber-300' : 'text-[color:var(--ink)]')
            }
          >
            {achievement.unlocked ? '🏆 ' : ''}
            {achievement.title}
          </p>
          <p className="text-[11px] text-[color:var(--ink-3)] truncate">
            {achievement.description}
          </p>
        </div>
        {achievement.target ? (
          <span className="text-[11px] text-[color:var(--ink-2)] tabular-nums shrink-0">
            {achievement.progress ?? 0} / {achievement.target}
          </span>
        ) : (
          <span
            className={
              'text-[11px] uppercase tracking-widest shrink-0 ' +
              (achievement.unlocked ? 'text-amber-300' : 'text-[color:var(--ink-3)]')
            }
          >
            {achievement.unlocked ? 'Unlocked' : 'Locked'}
          </span>
        )}
      </div>
      {!achievement.unlocked && achievement.target ? (
        <div className="mt-2 h-1 bg-white/[0.04] rounded-full overflow-hidden">
          <div
            className="h-full rounded-full team-bg"
            style={{ width: `${ratio * 100}%` }}
          />
        </div>
      ) : null}
    </li>
  );
}
