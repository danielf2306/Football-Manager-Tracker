import * as React from 'react';
import { LabelTiny } from '@/src/components/ui/LabelTiny';
import { EmptyState } from '@/src/components/ui/EmptyState';
import { getTeamTheme, withAlpha } from '@/src/lib/theme';
import type { Save } from '../types/api';
import { ClubFormSheet } from './ClubFormSheet';
import { useToast } from '../hooks/ToastProvider';

/* ──────────────────────────────────────────────────────────────────────────
   SavesHome — the opening screen of V10.

   A grid of save cards, each themed with its club's primary color.
   Tapping a card enters that save's Dashboard. This mirrors the V9
   entry flow (saves list first) in the new design language.
   ────────────────────────────────────────────────────────────────────── */

export type SavesHomeProps = {
  saves: Save[];
  onOpenSave: (id: number) => void;
  /**
   * Optional close-back handler. Rendered as a small "← Back" link when the
   * user reached SavesHome from a landing screen (so they can dismiss the
   * grid without choosing a different save). Omitted on the empty/first-run
   * state where there's nothing to go back to.
   */
  onBack?: () => void;
  onOpenSettings?: () => void;
};

export function SavesHome({ saves, onOpenSave, onBack, onOpenSettings }: SavesHomeProps) {
  const [creating, setCreating] = React.useState(false);
  const [importing, setImporting] = React.useState(false);
  const fileRef = React.useRef<HTMLInputElement>(null);
  const { showToast } = useToast();

  const handleImportFile = async (file: File) => {
    if (importing) return;
    setImporting(true);
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      const res = await fetch('/api/saves/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || `HTTP ${res.status}`);
      }
      const json = await res.json();
      showToast({ tone: 'success', message: 'Save imported' });
      if (json.saveId != null) onOpenSave(Number(json.saveId));
    } catch (e: any) {
      showToast({
        tone: 'error',
        message: e.message || 'Invalid save file',
      });
    } finally {
      setImporting(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <main className="max-w-6xl mx-auto px-3 md:px-6 py-6 md:py-8 pb-24">
      <header className="mb-5 md:mb-6 flex items-end justify-between gap-3">
        <div className="min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="text-xs text-[color:var(--ink-2)] hover:text-[color:var(--ink)] mb-3 inline-flex items-center gap-1"
            >
              ← Back
            </button>
          )}
          <LabelTiny>FM Tracker</LabelTiny>
          <h1 className="text-xl md:text-2xl font-bold text-[color:var(--ink)]">Your saves</h1>
          <p className="text-xs md:text-sm text-[color:var(--ink-3)] mt-1">
            Pick a career to open it.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="Settings"
              title="Settings"
              className="w-9 h-9 rounded-md bg-[#0a0a15] border border-[#1f2030] text-[color:var(--ink-2)] hover:text-[color:var(--ink)] hover:border-[#2a2a3a] flex items-center justify-center text-base"
            >
              ⚙
            </button>
          )}
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={importing}
            className="px-3 py-2 rounded-md bg-[#0a0a15] border border-[#1f2030] text-sm text-[color:var(--ink-2)] hover:text-[color:var(--ink)] hover:border-[#2a2a3a] font-semibold disabled:opacity-50"
          >
            {importing ? 'Importing…' : 'Import'}
          </button>
          <button
            type="button"
            onClick={() => setCreating(true)}
            className="px-3 py-2 rounded-md team-bg text-sm text-white font-semibold hover:opacity-90"
          >
            + New save
          </button>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handleImportFile(f);
          }}
        />
      </header>

      {saves.length === 0 ? (
        <EmptyState
          icon={<span>📁</span>}
          title="No saves yet"
          description="Create your first save to start tracking matches and players."
          cta={
            <button
              type="button"
              onClick={() => setCreating(true)}
              className="px-4 py-2 rounded-md team-bg text-sm text-white font-semibold"
            >
              + New save
            </button>
          }
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {saves.map((s) => (
            <SaveCard key={s.id} save={s} onOpen={() => onOpenSave(s.id)} />
          ))}
          <NewSaveTile onClick={() => setCreating(true)} />
        </div>
      )}

      <ClubFormSheet
        mode="new-save"
        open={creating}
        onClose={() => setCreating(false)}
        onCreated={(id) => {
          setCreating(false);
          onOpenSave(id);
          showToast({ tone: 'success', message: 'Save created' });
        }}
      />

    </main>
  );
}

function NewSaveTile({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="text-left rounded-2xl border-2 border-dashed border-[#1f2030] p-4 hover:border-[#2a2a3a] hover:bg-white/[0.02] transition-colors flex flex-col items-center justify-center gap-2 min-h-[140px] group"
    >
      <span className="w-10 h-10 rounded-xl bg-[#0a0a15] border border-[#1f2030] text-[color:var(--ink-2)] group-hover:text-[color:var(--ink)] text-2xl flex items-center justify-center leading-none">
        +
      </span>
      <span className="text-sm font-semibold text-[color:var(--ink-2)] group-hover:text-[color:var(--ink)]">
        New save
      </span>
      <span className="text-[11px] text-[color:var(--ink-3)] text-center">
        Start a new career
      </span>
    </button>
  );
}

// `key` appears in the prop type because this project has no @types/react —
// the compiler's fallback JSX typing doesn't strip React's reserved props.
function SaveCard({ save, onOpen }: { save: Save; onOpen: () => void; key?: React.Key }) {
  const theme = getTeamTheme(save.team_color);

  return (
    <button
      type="button"
      onClick={onOpen}
      className="text-left rounded-2xl border p-4 transition-transform hover:scale-[1.01] focus:outline-none"
      style={{
        background: `linear-gradient(135deg, ${withAlpha(theme.primary, 0.12)}, rgba(18,18,28,0.9) 65%)`,
        borderColor: theme.border,
      }}
    >
      <div className="flex items-center gap-3 mb-4">
        <div
          className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border"
          style={{ background: theme.soft, borderColor: theme.border }}
        >
          <div className="w-4 h-4 rounded-full" style={{ background: theme.primary }} />
        </div>
        <div className="min-w-0">
          <p className="text-base font-bold text-[color:var(--ink)] truncate">
            {save.team_name ?? save.name}
          </p>
          <p className="text-[11px] text-[color:var(--ink-3)] truncate">{save.name}</p>
        </div>
      </div>

      <div className="flex items-center justify-between text-[11px] text-[color:var(--ink-2)]">
        <span>
          {save.season_count} {save.season_count === 1 ? 'season' : 'seasons'}
        </span>
        {save.last_match_at && (
          <span className="text-[color:var(--ink-3)]">
            Last match {formatRelative(save.last_match_at)}
          </span>
        )}
      </div>

      <div
        className="mt-3 pt-3 border-t flex items-center justify-end gap-1 text-xs font-semibold"
        style={{ borderColor: withAlpha(theme.primary, 0.15), color: theme.primary }}
      >
        Open dashboard →
      </div>
    </button>
  );
}

function formatRelative(iso: string): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return '';
  const days = Math.floor((Date.now() - then) / 86_400_000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo ago`;
  return `${Math.floor(months / 12)}y ago`;
}
