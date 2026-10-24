import * as React from 'react';
import { useFetch } from '../hooks/useFetch';
import { clubColorVars } from '@/src/lib/theme';
import type { Save, SaveLandingSummary } from '../types/api';
import { ClubFormSheet } from './ClubFormSheet';
import { ConfirmDialog } from '@/src/components/ui/ConfirmDialog';
import { useToast } from '../hooks/ToastProvider';
import { ClubCrest } from '../components/ClubCrest';
import { Sheet } from '@/src/components/ui/Sheet';
import { ShortNamePanel, DisplayNamePanel, LogoPanel } from './TeamProfileSheet';
import { playerDisplayName } from '../lib/playerDisplay';
import '../styles/sheets.css';
import { usePreferences } from '../hooks/PreferencesProvider';
import { gameVersionOf } from '@/src/gameVersion';
import { Settings as SettingsIcon, LayoutGrid, Pencil } from 'lucide-react';
import '../styles/saves.css';
import '../styles/home.css';

/* ──────────────────────────────────────────────────────────────────────────
   SaveLanding — the cinematic "broadcast" splash for a save.

   A night-stadium stage backdrop, a TV lower-third strip (Position / Points /
   Form) over the club identity, the LAST result, and an adaptive top-scorer
   medallion (the club's secondary colour on dark, primary on light). Wired to
   the server's per-save landing summary.
   ────────────────────────────────────────────────────────────────────── */

type SaveStats = {
  total_matches?: number;
  wins?: number;
  goals_for?: number;
  trophies?: number;
  landing?: SaveLandingSummary | null;
};

export type SaveLandingProps = {
  save: Save;
  onEnter: () => void;
  onBackToSaves: () => void;
  onClubSwitched?: () => void;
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
  const { data: stats, refetch: refetchStats } = useFetch<SaveStats>(
    `/api/saves/${save.id}/stats`,
    { persistKey: `landing:${save.id}` },
  );
  const L = stats?.landing ?? null;
  const initials = clubInitials(save.team_name ?? save.name);
  const [switching, setSwitching] = React.useState(false);
  const [customizing, setCustomizing] = React.useState(false);
  const [confirmingDelete, setConfirmingDelete] = React.useState(false);
  const [deleting, setDeleting] = React.useState(false);
  const [exporting, setExporting] = React.useState(false);
  const { showToast } = useToast();
  const { legacy } = usePreferences();

  const rootStyle = {
    ...clubColorVars(save.team_color, save.team_color_2),
    ['--stage-accent' as any]: 'var(--c)',
  } as React.CSSProperties;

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
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const slug = (save.team_name ?? save.name).replace(/[^a-z0-9]+/gi, '_').toLowerCase();
      link.download = `${slug}_save.json`;
      link.href = url;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 200);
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

  const saveName = save.name && save.name !== save.team_name ? save.name : null;
  const leagueLine = [saveName, L?.league_name ?? save.league_name, L?.season_name].filter(Boolean).join(' · ') || save.name;
  const last = L?.last_result ?? null;
  const resultWord = last ? (last.result === 'W' ? 'Won' : last.result === 'L' ? 'Lost' : 'Drew') : '';

  return (
    <div className={'fmsaves' + (legacy ? '' : ' ld-b')} style={rootStyle}>
      <div className="stage" aria-hidden />
      <div className="scr">
        <div className="ld-top">
          <span className="eyebrow">Save loaded</span>
          <div style={{ display: 'flex', gap: 8 }}>
            {onOpenSettings && (
              <button type="button" className="iconbtn" onClick={onOpenSettings} aria-label="Settings" title="Settings">{legacy ? '⚙' : <SettingsIcon size={17} />}</button>
            )}
            <button type="button" className="iconbtn" onClick={onBackToSaves} aria-label="Switch save" title="My Saves">{legacy ? '⊞' : <LayoutGrid size={17} />}</button>
          </div>
        </div>

        <div className="ld-wrap rise">
          <button
            type="button"
            className="ident ident-edit"
            onClick={() => setCustomizing(true)}
            aria-label="Edit crest, tile label and display name"
            title="Edit crest"
          >
            <ClubCrest name={save.team_name ?? save.name} size={74} radius={18} fontSize={20} />
            <div className="min-w-0">
              <div className="nm">{save.team_name ?? save.name}</div>
              <div className="sb">{!legacy && <span className="gv-chip">{gameVersionOf(save)}</span>}{leagueLine}</div>
            </div>
            <span aria-hidden className="ident-pencil">{legacy ? '✎' : <Pencil size={14} />}</span>
          </button>

          <div className="lower">
            <div className="accentbar" />
            <div className="bar">
              <div className="seg">
                <div className="k">Position</div>
                <div className="big">{L?.position != null ? ordinalParts(L.position) : '—'}</div>
              </div>
              <div className="seg">
                <div className="k">Points</div>
                <div className="big num" style={{ color: 'var(--c)' }}>{L?.points ?? '—'}</div>
              </div>
              <div className="seg formseg">
                <div>
                  <div className="k" style={{ marginBottom: 6 }}>Form</div>
                  <div className="form-row">
                    {(L?.form ?? []).length > 0
                      ? L!.form.map((r, i) => <span key={i} className={`fdot ${r}`}>{r}</span>)
                      : <span className="sb">No matches yet</span>}
                  </div>
                </div>
              </div>
            </div>
            {(L && (L.goals_for > 0 || (L.played ?? 0) > 0)) && (
              <div className="lower-sub">
                <span><b className="num">{L.goals_for}</b> goals</span>
                <span><b className="num">{L.win_rate}</b>% win rate</span>
                {L.played > 0 && <span><b className="num">{L.played}</b> played</span>}
              </div>
            )}
          </div>

          <div className={legacy ? 'contents' : 'ld-pair'}>
          {last && (
            <div className="fixture glass">
              <span className={`tag ${last.result}`}>Last</span>
              <div className="mid">
                <div className="opp">{last.venue === 'home' ? 'vs' : last.venue === 'neutral' ? 'v' : '@'} {last.opponent}</div>
                <div className="meta">{[last.stadium, resultWord].filter(Boolean).join(' · ')}</div>
              </div>
              <div className="day">
                <div className="d exp">{last.goals_for}<span className="sep">–</span>{last.goals_against}</div>
                <div className="t">{formatDate(last.match_date)}</div>
              </div>
            </div>
          )}

          {L?.top_scorer && (
            <div className="star">
              <div className="sh">{L.top_scorer.shirt != null ? L.top_scorer.shirt : '★'}</div>
              <div className="info">
                <div className="r">Top scorer</div>
                <div className="n">{playerDisplayName(L.top_scorer.name)}</div>
              </div>
              <div className="num2">
                <div className="g num">{L.top_scorer.goals}</div>
                <div className="gl">Goals</div>
              </div>
            </div>
          )}
          </div>
        </div>

        <div className="ld-cta">
          <button type="button" className="btn-primary" onClick={onEnter}>
            Enter save
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
          </button>
          <button type="button" className="btn-ghost" onClick={onBackToSaves}>Saves</button>
        </div>

        <div className="ld-foot">
          <button type="button" onClick={() => setCustomizing(true)}>Edit crest →</button>
          <span aria-hidden>·</span>
          <button type="button" onClick={() => setSwitching(true)}>Switch club →</button>
          <span aria-hidden>·</span>
          <button type="button" onClick={handleExport} disabled={exporting}>{exporting ? 'Exporting…' : 'Export save'}</button>
          <span aria-hidden>·</span>
          <button type="button" className="danger" onClick={() => setConfirmingDelete(true)}>Delete save</button>
        </div>
      </div>

      <ClubFormSheet
        mode="switch-club"
        open={switching}
        saveId={save.id}
        currentTeamName={save.team_name}
        currentTeamColor={save.team_color}
        currentTeamColor2={save.team_color_2}
        onClose={() => setSwitching(false)}
        onUpdated={() => {
          setSwitching(false);
          refetchStats();
          onClubSwitched?.();
          showToast({ tone: 'success', message: 'Club switched' });
        }}
      />

      <Sheet
        open={customizing}
        onClose={() => setCustomizing(false)}
        ariaLabel="Edit crest"
        header={
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <ClubCrest name={save.team_name ?? save.name} size={32} radius={9} fontSize={12} />
            <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
              <span style={{ fontWeight: 800, fontSize: 15, lineHeight: 1.1, color: 'var(--ink)' }}>
                Edit crest
              </span>
              <span style={{ fontSize: 11, color: 'var(--ink-3)', lineHeight: 1.2 }}>
                {save.team_name ?? save.name}
              </span>
            </div>
          </div>
        }
      >
        <div className="bcast" style={{ padding: '10px 0' }}>
          {save.team_name && <LogoPanel teamName={save.team_name} />}
          {save.team_name && <DisplayNamePanel teamName={save.team_name} />}
          {save.team_name && <ShortNamePanel teamName={save.team_name} />}
        </div>
      </Sheet>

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
    </div>
  );
}

/** "1st" / "2nd" with the ordinal suffix dimmed, matching the broadcast mock. */
function ordinalParts(n: number): React.ReactNode {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  const suffix = s[(v - 20) % 10] || s[v] || s[0];
  return (
    <>
      {n}
      <span style={{ fontSize: 13, color: 'var(--ink-3)' }}>{suffix.toUpperCase()}</span>
    </>
  );
}

function formatDate(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { weekday: 'short', day: '2-digit', month: 'short' });
}

function clubInitials(name: string): string {
  if (!name) return '?';
  const words = name.split(/\s+/).filter(Boolean);
  if (words.length === 1) return words[0].slice(0, 4).toUpperCase();
  return words.map((w) => w[0]).join('').slice(0, 4).toUpperCase();
}
