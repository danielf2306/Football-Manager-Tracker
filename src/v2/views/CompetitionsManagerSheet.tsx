import * as React from 'react';
import { Sheet, SheetTitle, SheetDescription } from '@/src/components/ui/Sheet';
import { useFetch } from '../hooks/useFetch';
import { useToast } from '../hooks/ToastProvider';
import { downscaleImage } from '../lib/imageDownscale';
import { TrophyImage } from '../components/TrophyImage';
import {
  trophyOverrideUrl,
  upsertTrophyOverride,
  removeTrophyOverride,
  useTrophyOverrideVersion,
} from '../lib/trophyImages';
import {
  competitionLogoUrl,
  upsertCompetitionLogo,
  removeCompetitionLogo,
  useCompetitionLogoVersion,
} from '../lib/competitionLogos';
import { competitionAccent } from '../lib/competitionColor';
import '../styles/sheets.css';

/* ──────────────────────────────────────────────────────────────────────────
   CompetitionsManagerSheet — the "which competitions still need art?"
   inbox. Lists every competition that appears anywhere in the user's
   matches or trophies rollup, with per-row upload buttons for a logo
   (compact badge) and a trophy image (cup on hero cards). Competitions
   still missing both images sort to the top so the list reads as a
   to-do backlog.

   Both uploads share the same 128px client-side downscale + 300 KB API
   cap as team logos / trophies. Deleting an image falls back to the
   emoji (trophy) or the coloured monogram tile (logo) automatically.
   ────────────────────────────────────────────────────────────────────── */

type ManagerRow = {
  competition: string;
  match_count: number;
  trophy_count: number;
  has_trophy: number | boolean;
  has_logo: number | boolean;
  fm_id: string | null;
};

type ManagerResponse = { competitions: ManagerRow[] };

type Filter = 'missing' | 'all';

export function CompetitionsManagerSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { data, loading, error, refetch } = useFetch<ManagerResponse>(
    open ? '/api/competitions/manager' : null,
  );
  const [filter, setFilter] = React.useState<Filter>('missing');
  useTrophyOverrideVersion();
  useCompetitionLogoVersion();

  const rows = data?.competitions ?? [];
  const shown = React.useMemo(() => {
    if (filter === 'all') return rows;
    return rows.filter((r) => !r.has_trophy || !r.has_logo);
  }, [rows, filter]);

  const missingBoth = rows.filter((r) => !r.has_trophy && !r.has_logo).length;
  const missingOne = rows.filter((r) => (!r.has_trophy || !r.has_logo) && !(!r.has_trophy && !r.has_logo)).length;
  const fullyDone = rows.length - missingBoth - missingOne;

  return (
    <Sheet
      open={open}
      onClose={onClose}
      desktopWidth={520}
      ariaLabel="Competitions art manager"
      header={
        <div className="min-w-0">
          <SheetTitle>Competitions</SheetTitle>
          <SheetDescription>
            {loading && !data && 'Loading…'}
            {!loading && data && `${missingBoth} missing everything · ${missingOne} half-done · ${fullyDone} done`}
          </SheetDescription>
        </div>
      }
    >
      <div className="bcast" style={{ gap: 12, padding: '14px 14px 32px' }}>
        <div style={{ display: 'flex', gap: 8 }}>
          <FilterChip label="Missing art" active={filter === 'missing'} onClick={() => setFilter('missing')} />
          <FilterChip label={`All (${rows.length})`} active={filter === 'all'} onClick={() => setFilter('all')} />
        </div>

        {error && (
          <div className="hint" style={{ padding: 12, color: 'var(--neg)' }}>
            Failed to load: {error}
          </div>
        )}

        {!loading && shown.length === 0 && (
          <div className="hint" style={{ padding: 20, textAlign: 'center' }}>
            {filter === 'missing'
              ? 'Every competition already has a logo and trophy image.'
              : 'No competitions on record yet — upload a match to get started.'}
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {shown.map((row) => (
            <CompetitionCard key={row.competition} row={row} onChanged={refetch} />
          ))}
        </div>
      </div>
    </Sheet>
  );
}

function FilterChip({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        padding: '6px 12px',
        borderRadius: 999,
        border: '1px solid ' + (active ? 'var(--accent)' : 'var(--line-soft)'),
        background: active ? 'color-mix(in srgb, var(--accent) 15%, transparent)' : 'var(--surface-2)',
        color: active ? 'var(--accent-strong, var(--accent))' : 'var(--ink-2)',
        fontSize: 11,
        fontWeight: 700,
        letterSpacing: '.06em',
        textTransform: 'uppercase',
        cursor: 'pointer',
      }}
    >
      {label}
    </button>
  );
}

function CompetitionCard({ row, onChanged }: { row: ManagerRow; onChanged: () => void; key?: React.Key }) {
  const accent = competitionAccent(row.competition);
  const hasTrophy = !!row.has_trophy;
  const hasLogo = !!row.has_logo;
  return (
    <div
      className="panel"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
        padding: 12,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <span
          aria-hidden
          style={{
            width: 4,
            alignSelf: 'stretch',
            background: accent,
            borderRadius: 3,
            flexShrink: 0,
          }}
        />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 13.5, fontWeight: 800, color: 'var(--ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {row.competition}
          </div>
          <div style={{ fontSize: 10, color: 'var(--ink-3)', fontWeight: 700, marginTop: 2 }}>
            {row.match_count} match{row.match_count === 1 ? '' : 'es'}
            {row.trophy_count > 0 && ` · ${row.trophy_count} title record${row.trophy_count === 1 ? '' : 's'}`}
          </div>
        </div>
        <StatusPill filled={hasLogo} label="Logo" />
        <StatusPill filled={hasTrophy} label="Trophy" />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <LogoUploader competition={row.competition} onChanged={onChanged} />
        <TrophyUploaderInline competition={row.competition} onChanged={onChanged} />
      </div>

      <FmIdField competition={row.competition} initial={row.fm_id ?? ''} onChanged={onChanged} />
    </div>
  );
}

/** Text input for the FM identifier the user reads out of their FM
 *  graphics folder (e.g. "12" for a competition whose face file is
 *  competitions\12.png). Save on blur when the value has actually
 *  changed — no per-keystroke request. Empty string clears the row. */
function FmIdField({ competition, initial, onChanged }: { competition: string; initial: string; onChanged: () => void }) {
  const [value, setValue] = React.useState(initial);
  const [saving, setSaving] = React.useState(false);
  const { showToast } = useToast();

  React.useEffect(() => { setValue(initial); }, [initial]);

  const save = async () => {
    const trimmed = value.trim();
    if (trimmed === (initial ?? '').trim()) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/competitions/${encodeURIComponent(competition)}/fm-id`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fm_id: trimmed || null }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Save failed');
      showToast({ tone: 'success', message: trimmed ? 'FM ID saved' : 'FM ID cleared' });
      onChanged();
    } catch (e: any) {
      showToast({ tone: 'error', message: e.message || 'Save failed' });
      setValue(initial);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <span style={{ fontSize: 9, letterSpacing: '.14em', textTransform: 'uppercase', color: 'var(--ink-3)', fontWeight: 800, flexShrink: 0 }}>
        FM ID
      </span>
      <input
        type="text"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => { if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur(); }}
        disabled={saving}
        placeholder="e.g. 12 · from FM graphics folder"
        style={{
          flex: 1, minWidth: 0,
          background: 'var(--field)', border: '1px solid var(--line-soft)',
          borderRadius: 8, padding: '6px 10px', fontSize: 12,
          color: 'var(--ink)', fontFamily: 'inherit',
        }}
      />
    </div>
  );
}

function StatusPill({ filled, label }: { filled: boolean; label: string }) {
  return (
    <span
      style={{
        fontSize: 9,
        letterSpacing: '.14em',
        textTransform: 'uppercase',
        fontWeight: 800,
        padding: '3px 7px',
        borderRadius: 999,
        background: filled ? 'color-mix(in srgb, var(--pos) 18%, transparent)' : 'var(--surface-2)',
        color: filled ? 'var(--pos)' : 'var(--ink-4)',
        border: '1px solid ' + (filled ? 'color-mix(in srgb, var(--pos) 35%, transparent)' : 'var(--line-soft)'),
        whiteSpace: 'nowrap',
      }}
    >
      {filled ? '✓ ' : '· '}{label}
    </span>
  );
}

function LogoUploader({ competition, onChanged }: { competition: string; onChanged: () => void }) {
  useCompetitionLogoVersion();
  const current = competitionLogoUrl(competition);
  const [busy, setBusy] = React.useState(false);
  const fileRef = React.useRef<HTMLInputElement | null>(null);
  const { showToast } = useToast();

  const handleFile = async (file: File | null) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) return;
    setBusy(true);
    try {
      const dataUrl = await downscaleImage(file, 128);
      const res = await fetch(`/api/competitions/${encodeURIComponent(competition)}/logo`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ logo_data_url: dataUrl }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Upload failed');
      upsertCompetitionLogo(competition, new Date().toISOString());
      showToast({ tone: 'success', message: 'Logo updated' });
      onChanged();
    } catch (e: any) {
      showToast({ tone: 'error', message: e.message || 'Upload failed' });
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const clear = async () => {
    setBusy(true);
    try {
      const res = await fetch(`/api/competitions/${encodeURIComponent(competition)}/logo`, { method: 'DELETE' });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Delete failed');
      removeCompetitionLogo(competition);
      showToast({ tone: 'success', message: 'Logo cleared' });
      onChanged();
    } catch (e: any) {
      showToast({ tone: 'error', message: e.message || 'Delete failed' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <SlotCard
      label="Logo"
      preview={
        current ? (
          <img src={current} alt="" style={{ width: 40, height: 40, objectFit: 'contain' }} draggable={false} />
        ) : (
          <span style={{ fontSize: 22 }} aria-hidden>🏅</span>
        )
      }
      busy={busy}
      hasImage={!!current}
      onPick={() => fileRef.current?.click()}
      onClear={clear}
      inputRef={fileRef}
      onFile={handleFile}
    />
  );
}

function TrophyUploaderInline({ competition, onChanged }: { competition: string; onChanged: () => void }) {
  useTrophyOverrideVersion();
  const current = trophyOverrideUrl(competition);
  const [busy, setBusy] = React.useState(false);
  const fileRef = React.useRef<HTMLInputElement | null>(null);
  const { showToast } = useToast();

  const handleFile = async (file: File | null) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) return;
    setBusy(true);
    try {
      const dataUrl = await downscaleImage(file, 128);
      const res = await fetch(`/api/competitions/${encodeURIComponent(competition)}/trophy`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trophy_data_url: dataUrl }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Upload failed');
      upsertTrophyOverride(competition, new Date().toISOString());
      showToast({ tone: 'success', message: 'Trophy image updated' });
      onChanged();
    } catch (e: any) {
      showToast({ tone: 'error', message: e.message || 'Upload failed' });
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const clear = async () => {
    setBusy(true);
    try {
      const res = await fetch(`/api/competitions/${encodeURIComponent(competition)}/trophy`, { method: 'DELETE' });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Delete failed');
      removeTrophyOverride(competition);
      showToast({ tone: 'success', message: 'Trophy image cleared' });
      onChanged();
    } catch (e: any) {
      showToast({ tone: 'error', message: e.message || 'Delete failed' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <SlotCard
      label="Trophy"
      preview={<TrophyImage competition={competition} size={40} />}
      busy={busy}
      hasImage={!!current}
      onPick={() => fileRef.current?.click()}
      onClear={clear}
      inputRef={fileRef}
      onFile={handleFile}
    />
  );
}

function SlotCard({
  label, preview, busy, hasImage, onPick, onClear, inputRef, onFile,
}: {
  label: string;
  preview: React.ReactNode;
  busy: boolean;
  hasImage: boolean;
  onPick: () => void;
  onClear: () => Promise<void>;
  inputRef: React.RefObject<HTMLInputElement | null>;
  onFile: (f: File | null) => Promise<void>;
}) {
  return (
    <div
      style={{
        background: 'var(--surface-2)',
        border: '1px solid var(--line-soft)',
        borderRadius: 10,
        padding: 10,
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        alignItems: 'center',
        minWidth: 0,
      }}
    >
      <div style={{ fontSize: 9, letterSpacing: '.14em', textTransform: 'uppercase', color: 'var(--ink-3)', fontWeight: 800 }}>
        {label}
      </div>
      <div
        style={{
          width: 56, height: 56, borderRadius: 12,
          background: 'var(--field)',
          border: '1px solid var(--line-soft)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          overflow: 'hidden',
        }}
      >
        {preview}
      </div>
      <div style={{ display: 'flex', gap: 6, width: '100%' }}>
        <button
          type="button" onClick={onPick} disabled={busy}
          style={{
            flex: 1, height: 30, padding: '0 8px', borderRadius: 8,
            border: 'none', background: 'var(--team, #2563eb)',
            color: '#fff', fontWeight: 700, fontSize: 11,
            cursor: busy ? 'not-allowed' : 'pointer', opacity: busy ? 0.5 : 1,
          }}
        >
          {busy ? '…' : hasImage ? 'Replace' : 'Upload'}
        </button>
        {hasImage && (
          <button
            type="button" onClick={onClear} disabled={busy}
            style={{
              height: 30, padding: '0 8px', borderRadius: 8,
              border: '1px solid color-mix(in srgb, var(--neg, #ef4444) 30%, transparent)',
              background: 'color-mix(in srgb, var(--neg, #ef4444) 12%, transparent)',
              color: 'var(--neg, #ef4444)', fontWeight: 700, fontSize: 11,
              cursor: busy ? 'not-allowed' : 'pointer', opacity: busy ? 0.5 : 1,
            }}
            title="Remove"
          >
            ✕
          </button>
        )}
      </div>
      <input
        ref={inputRef} type="file" accept="image/*"
        onChange={(e) => void onFile(e.target.files?.[0] ?? null)}
        style={{ display: 'none' }}
      />
    </div>
  );
}
