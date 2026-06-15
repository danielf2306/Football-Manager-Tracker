import * as React from 'react';
import { LabelTiny } from '@/src/components/ui/LabelTiny';
import { useFetch } from '../hooks/useFetch';
import { getTeamTheme, withAlpha } from '@/src/lib/theme';
import type { Save } from '../types/api';
import { ClubFormSheet } from './ClubFormSheet';
import { ConfirmDialog } from '@/src/components/ui/ConfirmDialog';
import { useToast } from '../hooks/ToastProvider';

/* ──────────────────────────────────────────────────────────────────────────
   SaveLanding — the cinematic splash for a save.

   Redesigned to feel alive instead of flat:
   - Ambient orbs in the background that breathe slowly in the team colour
   - A rotating conic-gradient halo around the badge
   - A glowing pulse pinned to the badge
   - Glassmorphism (backdrop-blur + translucent fill) on every surface
   - Gradient CTAs with a soft shine on hover
   ────────────────────────────────────────────────────────────────────── */

type SaveCareerStats = {
  total_matches?: number;
  wins?: number;
  goals_for?: number;
  trophies?: number;
};

export type SaveLandingProps = {
  save: Save;
  onEnter: () => void;
  onBackToSaves: () => void;
  /** Called after a successful "Switch club" so the parent can refetch /api/saves. */
  onClubSwitched?: () => void;
  /** Called after the save is deleted so the parent can refetch + route. */
  onSaveDeleted?: () => void;
  onOpenSettings?: () => void;
};

export function SaveLanding({
  save,
  onEnter,
  onBackToSaves,
  onClubSwitched,
  onSaveDeleted,
  onOpenSettings,
}: SaveLandingProps) {
  const {
    data: stats,
    refetch: refetchStats,
  } = useFetch<SaveCareerStats>(`/api/saves/${save.id}/stats`, {
    persistKey: `landing:${save.id}`,
  });
  const theme = getTeamTheme(save.team_color);
  const initials = clubInitials(save.team_name ?? save.name);
  const [switching, setSwitching] = React.useState(false);
  const [confirmingDelete, setConfirmingDelete] = React.useState(false);
  const [deleting, setDeleting] = React.useState(false);
  const [exporting, setExporting] = React.useState(false);
  const { showToast } = useToast();

  const handleExport = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const res = await fetch(`/api/saves/${save.id}/export`);
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || `HTTP ${res.status}`);
      }
      const data = await res.json();
      const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const slug = (save.team_name ?? save.name)
        .replace(/[^a-z0-9]+/gi, '_')
        .toLowerCase();
      link.download = `${slug}_save.json`;
      link.href = url;
      link.click();
      URL.revokeObjectURL(url);
      showToast({ tone: 'success', message: 'Save exported' });
    } catch (e: any) {
      showToast({ tone: 'error', message: e.message || 'Export failed' });
    } finally {
      setExporting(false);
    }
  };

  const handleDelete = async () => {
    if (deleting) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/saves/${save.id}`, { method: 'DELETE' });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || `HTTP ${res.status}`);
      }
      setConfirmingDelete(false);
      onSaveDeleted?.();
      onBackToSaves();
      showToast({ tone: 'success', message: 'Save deleted' });
    } catch (e: any) {
      showToast({ tone: 'error', message: e.message || 'Delete failed' });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <main className="relative min-h-screen flex flex-col items-center justify-between px-5 py-6 text-center overflow-hidden">
      {/* Ambient backdrop — slowly drifting team-colour orbs. */}
      <AmbientBackdrop primary={theme.primary} />

      {onOpenSettings && (
        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="Settings"
          title="Settings"
          className="absolute top-4 right-4 z-20 w-9 h-9 rounded-md bg-white/[0.04] backdrop-blur-md border border-white/10 text-[color:var(--ink-2)] hover:text-[color:var(--ink)] hover:bg-white/[0.08] flex items-center justify-center text-base"
        >
          ⚙
        </button>
      )}

      {/* Top: save banner */}
      <div className="relative z-10 w-full max-w-sm">
        <div
          className="mx-auto inline-flex items-center px-4 py-1.5 rounded-full text-[10px] uppercase tracking-widest font-semibold border backdrop-blur-md"
          style={{
            background: 'rgba(255,255,255,0.06)',
            borderColor: withAlpha(theme.primary, 0.35),
            color: 'var(--ink-2)',
          }}
        >
          <span
            aria-hidden="true"
            className="inline-block w-1.5 h-1.5 rounded-full mr-2 animate-pulse"
            style={{ background: theme.primary, boxShadow: `0 0 8px ${theme.primary}` }}
          />
          {save.name}
        </div>
      </div>

      {/* Centre: badge + branding + KPIs */}
      <div className="relative z-10 w-full max-w-sm flex flex-col items-center gap-6">
        <BadgeMedallion primary={theme.primary} initials={initials} />

        <div>
          <LabelTiny tone="team">Football Manager</LabelTiny>
          <h1 className="text-3xl font-bold leading-tight">
            <span className="text-[color:var(--ink)]">Stats </span>
            <span className="team-text">Tracker</span>
          </h1>
          <p className="text-base text-[color:var(--ink)] font-semibold mt-2 tracking-wide">
            {save.team_name ?? save.name}
          </p>
        </div>

        <div className="grid grid-cols-4 gap-2 w-full">
          <HeroStat icon="⚽" value={stats?.total_matches ?? 0} label="Matches" />
          <HeroStat icon="✅" value={stats?.wins ?? 0} label="Wins" tone="team" />
          <HeroStat icon="🏆" value={stats?.trophies ?? 0} label="Trophies" />
          <HeroStat icon="🎯" value={stats?.goals_for ?? 0} label="Goals" tone="team" />
        </div>
      </div>

      {/* Bottom: CTAs */}
      <div className="relative z-10 w-full max-w-sm space-y-2">
        <button
          type="button"
          onClick={onEnter}
          className="group relative w-full overflow-hidden text-[color:var(--ink)] text-sm font-bold py-3.5 rounded-2xl shadow-lg transition-transform active:scale-[0.98]"
          style={{
            background: `linear-gradient(135deg, ${theme.primary} 0%, ${withAlpha(theme.primary, 0.7)} 100%)`,
            boxShadow: `0 12px 32px ${withAlpha(theme.primary, 0.4)}`,
          }}
        >
          <span
            aria-hidden="true"
            className="absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/20 to-transparent group-hover:translate-x-full transition-transform duration-700 ease-out"
          />
          <span className="relative">Open dashboard →</span>
        </button>
        <button
          type="button"
          onClick={onBackToSaves}
          className="w-full bg-white/[0.03] backdrop-blur-sm border border-white/10 text-[color:var(--ink-2)] hover:text-[color:var(--ink)] hover:bg-white/[0.06] text-sm font-semibold py-3 rounded-2xl transition-colors"
        >
          My Saves
        </button>
        <div className="flex items-center justify-center gap-3 pt-1 flex-wrap">
          <button
            type="button"
            onClick={() => setSwitching(true)}
            className="text-[11px] text-[color:var(--ink-3)] hover:text-[color:var(--ink)] transition-colors"
          >
            Switch club →
          </button>
          <span aria-hidden="true" className="text-[color:var(--ink-4)] text-[10px]">·</span>
          <button
            type="button"
            onClick={handleExport}
            disabled={exporting}
            className="text-[11px] text-[color:var(--ink-3)] hover:text-[color:var(--ink)] transition-colors disabled:opacity-50"
          >
            {exporting ? 'Exporting…' : 'Export save'}
          </button>
          <span aria-hidden="true" className="text-[color:var(--ink-4)] text-[10px]">·</span>
          <button
            type="button"
            onClick={() => setConfirmingDelete(true)}
            className="text-[11px] text-[color:var(--neg)] hover:text-rose-300 transition-colors"
          >
            Delete save
          </button>
        </div>
        <p className="text-[10px] uppercase tracking-widest text-[color:var(--ink-4)] pt-1">
          FM Stats Tracker · V10 Beta
        </p>
      </div>

      <ClubFormSheet
        mode="switch-club"
        open={switching}
        saveId={save.id}
        currentTeamName={save.team_name}
        currentTeamColor={save.team_color}
        onClose={() => setSwitching(false)}
        onUpdated={() => {
          setSwitching(false);
          refetchStats();
          onClubSwitched?.();
          showToast({ tone: 'success', message: 'Club switched' });
        }}
      />

      <ConfirmDialog
        open={confirmingDelete}
        onClose={() => setConfirmingDelete(false)}
        onConfirm={handleDelete}
        tone="destructive"
        icon="🗑"
        title={`Delete ${save.team_name ?? save.name}?`}
        description="This deletes every season, match, player stat, transfer, and trophy attached to the save. There is no undo."
        confirmLabel={deleting ? 'Deleting…' : 'Delete save'}
      />
    </main>
  );
}

/* ─── Background ──────────────────────────────────────────────────────── */

function AmbientBackdrop({ primary }: { primary: string }) {
  return (
    <div aria-hidden="true" className="absolute inset-0 overflow-hidden pointer-events-none">
      {/* Far-corner glows. Two complementary blobs so the eye never sits on a
          flat black field. */}
      <div
        className="absolute -top-32 -left-32 w-[420px] h-[420px] rounded-full opacity-60 blur-3xl will-change-transform"
        style={{
          background: `radial-gradient(circle, ${withAlpha(primary, 0.5)} 0%, transparent 70%)`,
          animation: 'fm-drift-a 18s ease-in-out infinite',
        }}
      />
      <div
        className="absolute -bottom-40 -right-24 w-[480px] h-[480px] rounded-full opacity-50 blur-3xl will-change-transform"
        style={{
          background: `radial-gradient(circle, ${withAlpha(primary, 0.35)} 0%, transparent 70%)`,
          animation: 'fm-drift-b 24s ease-in-out infinite',
        }}
      />
      {/* Faint grid so the dark area still feels textured. */}
      <div
        className="absolute inset-0 opacity-[0.04]"
        style={{
          backgroundImage:
            'linear-gradient(rgba(255,255,255,0.4) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.4) 1px, transparent 1px)',
          backgroundSize: '32px 32px',
        }}
      />
    </div>
  );
}

/* ─── Badge ───────────────────────────────────────────────────────────── */

function BadgeMedallion({
  primary,
  initials,
}: {
  primary: string;
  initials: string;
}) {
  return (
    <div className="relative w-44 h-44 sm:w-48 sm:h-48 flex items-center justify-center">
      {/* Outer rotating conic ring — only the conic gradient spins; the inner
          disc stays still. */}
      <div
        aria-hidden="true"
        className="absolute inset-0 rounded-full will-change-transform"
        style={{
          background: `conic-gradient(from 0deg, ${primary}, transparent 35%, ${withAlpha(primary, 0.6)} 70%, ${primary})`,
          animation: 'fm-spin-slow 14s linear infinite',
          mask: 'radial-gradient(circle, transparent 58%, black 60%)',
          WebkitMask: 'radial-gradient(circle, transparent 58%, black 60%)',
        }}
      />
      {/* Soft outer halo. */}
      <div
        aria-hidden="true"
        className="absolute inset-0 rounded-full blur-2xl"
        style={{ background: withAlpha(primary, 0.35) }}
      />
      {/* Inner disc — the part with the initials. */}
      <div
        className="relative w-[78%] h-[78%] rounded-full flex items-center justify-center"
        style={{
          background: `radial-gradient(circle at 30% 30%, ${withAlpha(primary, 0.9)} 0%, ${withAlpha(
            primary,
            0.55,
          )} 70%)`,
          boxShadow: `inset 0 0 24px ${withAlpha(primary, 0.6)}, 0 12px 36px ${withAlpha(
            primary,
            0.45,
          )}`,
        }}
      >
        <span className="text-4xl font-extrabold text-[color:var(--ink)] tracking-wide drop-shadow-lg">
          {initials}
        </span>
      </div>
    </div>
  );
}

/* ─── KPI tile ────────────────────────────────────────────────────────── */

function HeroStat({
  icon,
  value,
  label,
  tone = 'default',
}: {
  icon: string;
  value: number;
  label: string;
  tone?: 'default' | 'team';
}) {
  return (
    <div
      className="rounded-xl border px-2 py-3 backdrop-blur-md transition-colors"
      style={{
        background:
          tone === 'team'
            ? 'linear-gradient(180deg, rgba(255,255,255,0.06) 0%, rgba(255,255,255,0.02) 100%)'
            : 'linear-gradient(180deg, rgba(255,255,255,0.04) 0%, rgba(255,255,255,0.01) 100%)',
        borderColor: tone === 'team' ? 'var(--team-border)' : '#1f2030',
      }}
    >
      <span className="text-base block leading-none mb-1">{icon}</span>
      <p
        className={
          'text-xl font-bold tabular-nums ' +
          (tone === 'team' ? 'team-text' : 'text-[color:var(--ink)]')
        }
      >
        {value}
      </p>
      <p className="text-[9px] uppercase tracking-widest text-[color:var(--ink-3)] mt-0.5">{label}</p>
    </div>
  );
}

function clubInitials(name: string): string {
  if (!name) return '?';
  const words = name.split(/\s+/).filter(Boolean);
  if (words.length === 1) return words[0].slice(0, 4).toUpperCase();
  // Keep it tight: pull initials and cap at 4 chars total.
  return words.map((w) => w[0]).join('').slice(0, 4).toUpperCase();
}
