import * as React from 'react';
import { LabelTiny } from '@/src/components/ui/LabelTiny';
import { useFetch } from '../hooks/useFetch';
import { getTeamTheme, withAlpha } from '@/src/lib/theme';
import type { Save } from '../types/api';

/* ──────────────────────────────────────────────────────────────────────────
   SaveLanding — the cinematic splash for a save, modelled on V9's home
   screen. Shows the save name, big team badge, four headline career
   stats (matches / wins / trophies / goals), and two CTAs: "Open
   dashboard" (enters the in-save tabs) and "My Saves" (returns to the
   saves grid).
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
};

export function SaveLanding({ save, onEnter, onBackToSaves }: SaveLandingProps) {
  const { data: stats } = useFetch<SaveCareerStats>(`/api/saves/${save.id}/stats`);
  const theme = getTeamTheme(save.team_color);

  const initials = clubInitials(save.team_name ?? save.name);

  return (
    <main className="min-h-screen flex flex-col items-center justify-between px-5 py-6 text-center">
      {/* Top: save banner */}
      <div className="w-full max-w-sm">
        <div
          className="mx-auto inline-flex items-center px-4 py-1.5 rounded-full text-[10px] uppercase tracking-widest font-semibold border"
          style={{
            background: 'rgba(255,255,255,0.04)',
            borderColor: '#1f2030',
            color: '#cbd5e1',
          }}
        >
          {save.name}
        </div>
      </div>

      {/* Centre: badge + branding + KPIs */}
      <div className="w-full max-w-sm flex flex-col items-center gap-5">
        <div
          className="relative w-36 h-36 sm:w-44 sm:h-44 rounded-full flex items-center justify-center"
          style={{
            background: `radial-gradient(circle, ${withAlpha(theme.primary, 0.9)}, ${withAlpha(theme.primary, 0.6)})`,
            boxShadow: `0 0 0 4px ${withAlpha(theme.primary, 0.25)}, 0 12px 32px ${withAlpha(theme.primary, 0.4)}`,
          }}
        >
          <span className="text-3xl sm:text-4xl font-extrabold text-white tracking-wide">
            {initials}
          </span>
        </div>

        <div>
          <LabelTiny tone="team">Football Manager</LabelTiny>
          <h1 className="text-3xl font-bold leading-tight">
            <span className="text-white">Stats </span>
            <span className="team-text">Tracker</span>
          </h1>
          <p className="text-sm text-white font-semibold mt-2">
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
      <div className="w-full max-w-sm space-y-2">
        <button
          type="button"
          onClick={onEnter}
          className="w-full team-bg text-white text-sm font-bold py-3.5 rounded-2xl shadow-lg"
        >
          Open dashboard →
        </button>
        <button
          type="button"
          onClick={onBackToSaves}
          className="w-full bg-transparent border border-[#1f2030] text-gray-300 hover:text-white hover:border-[#2a2a3a] text-sm font-semibold py-3 rounded-2xl"
        >
          My Saves
        </button>
        <p className="text-[10px] uppercase tracking-widest text-gray-600 pt-2">
          FM Stats Tracker · V10 Beta
        </p>
      </div>
    </main>
  );
}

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
    <div className="rounded-xl border border-[#1f2030] bg-[#12121c]/60 px-2 py-3 backdrop-blur">
      <span className="text-base block leading-none mb-1">{icon}</span>
      <p
        className={
          'text-xl font-bold tabular-nums ' +
          (tone === 'team' ? 'team-text' : 'text-white')
        }
      >
        {value}
      </p>
      <p className="text-[9px] uppercase tracking-widest text-gray-500 mt-0.5">{label}</p>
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
