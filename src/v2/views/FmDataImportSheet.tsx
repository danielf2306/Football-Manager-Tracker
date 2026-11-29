import * as React from 'react';
import { Sheet, SheetTitle, SheetDescription } from '@/src/components/ui/Sheet';
import { useToast } from '../hooks/ToastProvider';
import { upsertPlayerPhoto, setAllPlayerPhotos } from '../lib/playerPhotos';
import { fitImageToBudget } from '../lib/fitImage';
import { facepackFileId } from '../lib/facepackFileId';
import '../styles/sheets.css';

/* ──────────────────────────────────────────────────────────────────────────
   FmDataImportSheet — bulk import from Football Manager's Squad export
   and from a facepack folder.

   Two independent flows:

   1. FM IDs — user pastes rows of "Name<tab>UID" (that's the format
      you get when you paste FM's clipboard export of a squad view
      with the Unique ID column visible). We POST them to
      /api/admin/import-fm-ids, which name-matches to our players
      and stores each fm_id.

   3. Stadium photos — same idea for grounds, but a stadium has no UID
      in this app, so those files are matched on their *name*
      ("Old Trafford.jpg") via src/stadiumNameMatch.ts.

   2. Photos — user picks multiple image files off a facepack folder.
      Each file is expected to be named "<fm_id>.png" (or .jpg / .webp).
      We downsize each on the fly to 96 px WEBP, then POST the batch
      to /api/admin/import-photos-by-fm-id, which finds the tracker
      player with that fm_id and stores the photo.

   Both flows are safe to re-run: existing photos are never
   overwritten (server-side ON CONFLICT DO NOTHING).
   ────────────────────────────────────────────────────────────────────── */

type IdMapResult = {
  matched: Array<{ name: string; fm_id: number; player_id: number }>;
  unmatched: Array<{ name: string; fm_id: number; reason: string }>;
};

type PhotoResult = {
  imported: Array<{ player_id: number; fm_id: number }>;
  skipped_existing: number[];
  unmapped: number[];
  failed: Array<{ fm_id: number; reason: string }>;
};

export function FmDataImportSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} ariaLabel="Import from FM">
      <div className="bcast" style={{ padding: '10px 14px 20px' }}>
        <SheetTitle>Import from FM</SheetTitle>
        <SheetDescription>
          One-time setup so photos from your Football Manager facepack land on the right players.
        </SheetDescription>
        <FullNamePanel />
        <SortedSheetPanel />
        <IdMapperPanel />
        <UnmatchedCleanupPanel />
        <PhotoUploaderPanel />
        <PhotoSearchPromptPanel />
        <StadiumPhotoUploaderPanel />
        <PlayerMaintenancePanel />
        <QuickCommandsPanel />
      </div>
    </Sheet>
  );
}

/* ── Quick commands — PowerShell snippets you'll want to copy-paste ────── */

function QuickCommandsPanel() {
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://fm-tracker.onrender.com';

  const commands: Array<{ title: string; description: string; code: string }> = [
    {
      title: 'Enable script execution (once per shell)',
      description:
        'If PowerShell refuses to run a downloaded .ps1 with "not digitally signed", run this once — it only affects the current window.',
      code: [
        'Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass -Force',
        'Unblock-File -Path .\\upload_facepack.ps1',
        'Unblock-File -Path .\\fetch_photos_from_wikipedia.ps1',
      ].join('\n'),
    },
    {
      title: 'Upload photos from your local FM facepack',
      description:
        'Walks graphics (faces + club packs like MHFC_FM26 — <fm_id>.png, mhfc_face_<fm_id>.png or a config.xml), resizes, uploads. Re-runnable — only touches players who still need a photo.',
      code: [
        'cd C:\\Users\\USER\\Downloads',
        '',
        '.\\upload_facepack.ps1 `',
        '  -FacepackDir "C:\\Users\\USER\\OneDrive\\Documents\\Sports Interactive\\Football Manager 26\\graphics" `',
        `  -ApiUrl "${origin}" \``,
        '  -Password "<APP_PASSWORD>"',
      ].join('\n'),
    },
    {
      title: 'Fetch remaining photos from Wikipedia',
      description:
        'For notable players your facepack does not cover — searches Wikipedia (en → he), pulls the page lead image, uploads. Add -DryRun at the end to preview.',
      code: [
        'cd C:\\Users\\USER\\Downloads',
        '',
        '.\\fetch_photos_from_wikipedia.ps1 `',
        `  -ApiUrl "${origin}" \``,
        '  -Password "<APP_PASSWORD>" `',
        '  -FromApi',
      ].join('\n'),
    },
    {
      title: 'Log in for ad-hoc API calls',
      description:
        'Sets $s to a session cookie so subsequent Invoke-RestMethod calls hit /api/admin/*. Only needed when APP_PASSWORD is set.',
      code: [
        '$s = New-Object Microsoft.PowerShell.Commands.WebRequestSession',
        'Invoke-RestMethod `',
        `  -Uri "${origin}/api/auth/login" \``,
        '  -Method Post `',
        '  -Body (@{ password = "<APP_PASSWORD>" } | ConvertTo-Json) `',
        '  -ContentType "application/json" `',
        '  -WebSession $s',
      ].join('\n'),
    },
  ];

  return (
    <div className="panel" style={{ marginTop: 12 }}>
      <div className="ph"><span className="pt">Quick commands<span className="ct">PowerShell snippets</span></span></div>
      <div style={{ padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ fontSize: 11, color: 'var(--ink-3)', lineHeight: 1.4 }}>
          Handy PowerShell one-liners for the utilities that live
          outside the app. Each URL is pre-filled with this instance's
          origin. Replace <code>&lt;APP_PASSWORD&gt;</code> with your
          own before running.
        </div>
        {commands.map((c) => (
          <CommandCard key={c.title} title={c.title} description={c.description} code={c.code} />
        ))}
      </div>
    </div>
  );
}

function CommandCard({ title, description, code }: { key?: React.Key; title: string; description: string; code: string }) {
  const { showToast } = useToast();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      showToast({ tone: 'success', message: 'Copied to clipboard' });
    } catch {
      showToast({ tone: 'error', message: 'Clipboard blocked — select the block manually' });
    }
  };
  return (
    <div style={{
      border: '1px solid var(--line-soft)', borderRadius: 10,
      padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 6,
    }}>
      <div className="flex items-center" style={{ gap: 6 }}>
        <div style={{ fontSize: 12, fontWeight: 800, color: 'var(--ink)' }}>{title}</div>
        <button
          type="button"
          onClick={copy}
          className="ml-auto"
          style={{
            height: 26, padding: '0 10px', borderRadius: 8,
            border: '1px solid var(--line)', background: 'var(--surface-2)',
            color: 'var(--ink-2)', fontWeight: 700, fontSize: 11,
            cursor: 'pointer',
          }}
        >
          Copy
        </button>
      </div>
      <div style={{ fontSize: 11, color: 'var(--ink-3)', lineHeight: 1.4 }}>{description}</div>
      <pre
        style={{
          margin: 0, padding: 10, borderRadius: 8,
          background: 'var(--surface-3)', color: 'var(--ink-2)',
          fontSize: 11, lineHeight: 1.5,
          fontFamily: 'var(--font-mono, ui-monospace, monospace)',
          whiteSpace: 'pre-wrap', wordBreak: 'break-word',
          border: '1px solid var(--line-soft)',
        }}
      >
        {code}
      </pre>
    </div>
  );
}

/* ── Player maintenance — search / merge duplicates / conditional split ─── */

type LookupPlayer = {
  id: number;
  name: string;
  full_name: string | null;
  fm_id: number | null;
  position: string | null;
  shirt_number: number | null;
  retired: number;
  is_regen: number;
  nation: string | null;
  apps: number;
  goals: number;
  assists: number;
  has_photo: number;
  in_hof: number;
  nameLength: number;
  nameCodepoints: string[];
};

type SplitCondition = { seasonNameLike: string; teamName: string };

function PlayerMaintenancePanel() {
  const { showToast } = useToast();
  const [q, setQ] = React.useState('');
  const [rows, setRows] = React.useState<LookupPlayer[] | null>(null);
  const [busy, setBusy] = React.useState(false);

  const search = async () => {
    const query = q.trim();
    if (query.length < 2) {
      showToast({ tone: 'error', message: 'Search needs at least 2 characters' });
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/lookup-players-by-name-like?q=${encodeURIComponent(query)}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = await res.json();
      setRows(body.players ?? []);
    } catch (err: unknown) {
      showToast({ tone: 'error', message: err instanceof Error ? err.message : 'Search failed' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="panel" style={{ marginTop: 12 }}>
      <div className="ph"><span className="pt">Player maintenance<span className="ct">search · merge · conditional split</span></span></div>
      <div style={{ padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ fontSize: 11, color: 'var(--ink-3)', lineHeight: 1.4 }}>
          Search across every <code>players</code> row (including
          zero-app HoF stubs). Use the ids from the results to run a
          duplicate merge or a season-conditional split — the same
          admin endpoints the PowerShell workflow calls.
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <input
            type="text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && search()}
            placeholder="Name contains…  (e.g. halaili)"
            style={{
              flex: 1, height: 36, padding: '0 10px', borderRadius: 10,
              border: '1px solid var(--line)', background: 'var(--field, var(--surface-2))',
              color: 'var(--ink)', fontSize: 13,
            }}
          />
          <button
            type="button"
            onClick={search}
            disabled={busy}
            style={{
              height: 36, padding: '0 14px', borderRadius: 10,
              border: 'none', background: 'var(--team, #2563eb)',
              color: '#fff', fontWeight: 700,
              cursor: busy ? 'not-allowed' : 'pointer', opacity: busy ? 0.5 : 1,
            }}
          >
            {busy ? 'Searching…' : 'Search'}
          </button>
        </div>
        {rows && rows.length === 0 && (
          <div style={{ fontSize: 12, color: 'var(--ink-3)', padding: '6px 0' }}>
            No players match that pattern.
          </div>
        )}
        {rows && rows.length > 0 && (
          <PlayerLookupResults rows={rows} />
        )}
        <MergePanel />
        <ConditionalSplitPanel />
      </div>
    </div>
  );
}

function PlayerLookupResults({ rows }: { rows: LookupPlayer[] }) {
  // Sort in a "prominent-first" order so real players sit above HoF stubs.
  const sorted = React.useMemo(
    () => [...rows].sort((a, b) => b.apps - a.apps || a.name.localeCompare(b.name)),
    [rows],
  );
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--ink-2)' }}>
        {rows.length} row{rows.length === 1 ? '' : 's'} — pick two ids for a merge, or a source name for a split.
      </div>
      <div
        style={{
          border: '1px solid var(--line-soft)', borderRadius: 10,
          background: 'var(--surface-2)', overflow: 'hidden',
        }}
      >
        {sorted.map((r, i) => (
          <div
            key={r.id}
            style={{
              display: 'flex', alignItems: 'center', gap: 10,
              padding: '9px 12px', fontSize: 12,
              borderTop: i ? '1px solid var(--line-soft)' : 'none',
              color: 'var(--ink-2)',
            }}
          >
            <span className="fmx-num" style={{ minWidth: 44, color: 'var(--ink-4)', fontWeight: 700 }}>#{r.id}</span>
            <span style={{ fontWeight: 800, color: 'var(--ink)', minWidth: 160 }}>
              {r.name}
              {r.full_name && r.full_name !== r.name ? (
                <span style={{ fontWeight: 600, color: 'var(--ink-3)', marginLeft: 6 }}>
                  ({r.full_name})
                </span>
              ) : null}
            </span>
            <span className="fmx-num" style={{ color: 'var(--ink-3)', minWidth: 60 }}>{r.apps}A · {r.goals}G · {r.assists}Ast</span>
            {r.position && <span style={{ color: 'var(--ink-3)' }}>{r.position}</span>}
            {r.shirt_number != null && <span style={{ color: 'var(--ink-3)' }}>#{r.shirt_number}</span>}
            {r.nation && <span style={{ color: 'var(--ink-3)' }}>· {r.nation}</span>}
            {r.fm_id != null && <span className="fmx-num" style={{ color: 'var(--ink-3)' }}>· FM {r.fm_id}</span>}
            <span style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
              {r.has_photo ? <Chip>📷</Chip> : null}
              {r.in_hof ? <Chip>HoF</Chip> : null}
              {r.retired ? <Chip>Retired</Chip> : null}
              {r.is_regen ? <Chip>Regen</Chip> : null}
              <Chip title={`${r.nameLength} chars · ${r.nameCodepoints.join(' ')}`}>{r.nameLength}c</Chip>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Chip({ children, title }: { children: React.ReactNode; title?: string }) {
  return (
    <span
      title={title}
      style={{
        fontSize: 10, fontWeight: 700, letterSpacing: '.02em',
        padding: '2px 6px', borderRadius: 999,
        background: 'var(--surface-3)', color: 'var(--ink-3)',
        border: '1px solid var(--line-soft)',
      }}
    >
      {children}
    </span>
  );
}

function MergePanel() {
  const { showToast } = useToast();
  const [keeperId, setKeeperId] = React.useState('');
  const [duplicateId, setDuplicateId] = React.useState('');
  const [preview, setPreview] = React.useState<any | null>(null);
  const [busy, setBusy] = React.useState(false);

  const run = async (previewOnly: boolean) => {
    const k = Number(keeperId);
    const d = Number(duplicateId);
    if (!Number.isInteger(k) || !Number.isInteger(d) || k === d) {
      showToast({ tone: 'error', message: 'Keeper and duplicate must be distinct ids' });
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/admin/player-merge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ keeperId: k, duplicateId: d, previewOnly }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Merge failed');
      setPreview(body);
      showToast({
        tone: 'success',
        message: previewOnly ? 'Preview loaded — review below' : 'Merged successfully. Refresh (Ctrl+Shift+R) to see it.',
      });
    } catch (err: unknown) {
      showToast({ tone: 'error', message: err instanceof Error ? err.message : 'Merge failed' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{
      border: '1px solid var(--line-soft)', borderRadius: 10,
      padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 8,
    }}>
      <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--ink-2)' }}>Merge duplicate</div>
      <div style={{ fontSize: 11, color: 'var(--ink-3)', lineHeight: 1.4 }}>
        Fold every match, goal, assist, transfer, photo and HoF entry
        from the duplicate onto the keeper, then delete the duplicate.
      </div>
      <div style={{ display: 'flex', gap: 6 }}>
        <NumInput placeholder="Keeper id" value={keeperId} onChange={setKeeperId} />
        <NumInput placeholder="Duplicate id" value={duplicateId} onChange={setDuplicateId} />
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <SmallBtn onClick={() => run(true)} disabled={busy}>Preview</SmallBtn>
        <SmallBtn onClick={() => run(false)} disabled={busy} primary>Execute merge</SmallBtn>
      </div>
      {preview && (
        <pre style={{
          fontSize: 10.5, lineHeight: 1.4, background: 'var(--surface-3)',
          borderRadius: 6, padding: 8, color: 'var(--ink-2)',
          maxHeight: 200, overflow: 'auto',
        }}>{JSON.stringify(preview, null, 2)}</pre>
      )}
    </div>
  );
}

function ConditionalSplitPanel() {
  const { showToast } = useToast();
  const [sourceName, setSourceName] = React.useState('');
  const [targetName, setTargetName] = React.useState('');
  const [renameSourceTo, setRenameSourceTo] = React.useState('');
  const [conditions, setConditions] = React.useState<SplitCondition[]>([{ seasonNameLike: '', teamName: '' }]);
  const [preview, setPreview] = React.useState<any | null>(null);
  const [busy, setBusy] = React.useState(false);

  const setCondition = (i: number, patch: Partial<SplitCondition>) => {
    setConditions((cs) => cs.map((c, idx) => (idx === i ? { ...c, ...patch } : c)));
  };

  const run = async (previewOnly: boolean) => {
    if (!sourceName.trim() || !targetName.trim()) {
      showToast({ tone: 'error', message: 'Source and target name are required' });
      return;
    }
    const valid = conditions
      .map((c) => ({ seasonNameLike: c.seasonNameLike.trim(), teamName: c.teamName.trim() }))
      .filter((c) => c.seasonNameLike.length > 0);
    if (valid.length === 0) {
      showToast({ tone: 'error', message: 'At least one condition with a season pattern is required' });
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/admin/player-split-conditional', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceName: sourceName.trim(),
          targetName: targetName.trim(),
          renameSourceTo: renameSourceTo.trim() || undefined,
          conditions: valid,
          previewOnly,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Split failed');
      setPreview(body);
      showToast({
        tone: 'success',
        message: previewOnly
          ? `Preview: would move ${body.wouldMove ?? 0} match${body.wouldMove === 1 ? '' : 'es'}`
          : `Split complete — moved ${body.matchesMoved ?? 0} match${body.matchesMoved === 1 ? '' : 'es'}`,
      });
    } catch (err: unknown) {
      showToast({ tone: 'error', message: err instanceof Error ? err.message : 'Split failed' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{
      border: '1px solid var(--line-soft)', borderRadius: 10,
      padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 8,
    }}>
      <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--ink-2)' }}>Conditional split</div>
      <div style={{ fontSize: 11, color: 'var(--ink-3)', lineHeight: 1.4 }}>
        Move every match that lives in a season matching one of the
        conditions from source → target. Optionally rename the source
        row (typical: turn an OCR last name into the full name of who
        stays behind).
      </div>
      <NameInput placeholder="Source name (existing player)" value={sourceName} onChange={setSourceName} />
      <NameInput placeholder="Target name (new player, will be created)" value={targetName} onChange={setTargetName} />
      <NameInput placeholder="Rename source to (optional)" value={renameSourceTo} onChange={setRenameSourceTo} />
      <div style={{ fontSize: 10.5, color: 'var(--ink-3)', marginTop: 2 }}>Conditions (any match):</div>
      {conditions.map((c, i) => (
        <div key={i} style={{ display: 'flex', gap: 6 }}>
          <NameInput
            placeholder='Season name contains…  (e.g. "25/26")'
            value={c.seasonNameLike}
            onChange={(v) => setCondition(i, { seasonNameLike: v })}
          />
          <NameInput
            placeholder="Team name (optional)"
            value={c.teamName}
            onChange={(v) => setCondition(i, { teamName: v })}
          />
          {conditions.length > 1 && (
            <SmallBtn onClick={() => setConditions((cs) => cs.filter((_, idx) => idx !== i))}>×</SmallBtn>
          )}
        </div>
      ))}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <SmallBtn onClick={() => setConditions((cs) => [...cs, { seasonNameLike: '', teamName: '' }])}>+ Add condition</SmallBtn>
        <SmallBtn onClick={() => run(true)} disabled={busy}>Preview</SmallBtn>
        <SmallBtn onClick={() => run(false)} disabled={busy} primary>Execute split</SmallBtn>
      </div>
      {preview && (
        <pre style={{
          fontSize: 10.5, lineHeight: 1.4, background: 'var(--surface-3)',
          borderRadius: 6, padding: 8, color: 'var(--ink-2)',
          maxHeight: 240, overflow: 'auto',
        }}>{JSON.stringify(preview, null, 2)}</pre>
      )}
    </div>
  );
}

function NumInput({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <input
      type="number"
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, ''))}
      placeholder={placeholder}
      style={{
        flex: 1, height: 34, padding: '0 10px', borderRadius: 8,
        border: '1px solid var(--line)', background: 'var(--field, var(--surface-2))',
        color: 'var(--ink)', fontSize: 12, fontFamily: 'var(--font-mono, monospace)',
      }}
    />
  );
}

function NameInput({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <input
      type="text"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      style={{
        flex: 1, height: 34, padding: '0 10px', borderRadius: 8,
        border: '1px solid var(--line)', background: 'var(--field, var(--surface-2))',
        color: 'var(--ink)', fontSize: 12,
      }}
    />
  );
}

function SmallBtn({
  children, onClick, disabled, primary,
}: { children: React.ReactNode; onClick: () => void; disabled?: boolean; primary?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      style={{
        height: 30, padding: '0 10px', borderRadius: 8, fontWeight: 700, fontSize: 11.5,
        border: primary ? 'none' : '1px solid var(--line)',
        background: primary ? 'var(--team, #2563eb)' : 'var(--surface-2)',
        color: primary ? '#fff' : 'var(--ink)',
        cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.5 : 1,
      }}
    >
      {children}
    </button>
  );
}

/* ── Step 0.5 ─ Paste the sorted TSV (id/full_name/status) ──────────── */
function SortedSheetPanel() {
  const { showToast } = useToast();
  const [text, setText] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [result, setResult] = React.useState<{ updated: number; not_found: number[] } | null>(null);

  const parseRows = (raw: string): Array<{ id: number; full_name: string; status: string }> => {
    const rows: Array<{ id: number; full_name: string; status: string }> = [];
    const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    for (const line of lines) {
      const parts = line.split(/\t|\s{2,}|,(?=\s|"|[A-Z])/).map((s) => s.trim());
      if (parts.length < 2) continue;
      // First cell is the id (numeric); skip header row.
      const id = Number(parts[0]);
      if (!Number.isInteger(id) || id <= 0) continue;
      // Sorted export from the analysis script has columns
      //   id  ocr_name  full_name  status  main_team  note
      // but we're forgiving: pull the status token from any cell that
      // matches REAL/REGEN (case-insensitive), and use the last
      // non-status text-like cell before it as the full name.
      let status = '';
      let statusIdx = -1;
      for (let i = 0; i < parts.length; i += 1) {
        if (/^(real|regen)$/i.test(parts[i])) { status = parts[i].toUpperCase(); statusIdx = i; break; }
      }
      // Best full-name guess: cell before the status token (columns 2 in
      // the sorted export). If the status token is missing, take the
      // third cell (idx 2) if present.
      let fullName = '';
      if (statusIdx > 1) fullName = parts[statusIdx - 1];
      else if (parts.length >= 3) fullName = parts[2];
      rows.push({ id, full_name: fullName, status });
    }
    return rows;
  };

  const run = async () => {
    const rows = parseRows(text);
    if (rows.length === 0) {
      showToast({ tone: 'error', message: 'No rows parsed — paste the sorted TSV (id + full_name + status)' });
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/admin/update-players-from-sheet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rows }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Update failed');
      const j = (await res.json()) as { updated: number; not_found: number[] };
      setResult(j);
      showToast({ tone: 'success', message: `${j.updated} players updated` });
    } catch (err: unknown) {
      showToast({ tone: 'error', message: err instanceof Error ? err.message : 'Update failed' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="panel" style={{ marginTop: 12 }}>
      <div className="ph"><span className="pt">Step 0.5<span className="ct">apply sorted sheet</span></span></div>
      <div style={{ padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ fontSize: 11, color: 'var(--ink-3)', lineHeight: 1.4 }}>
          Paste the sorted spreadsheet (columns: id, ocr_name, full_name,
          status, main_team, note). Every row updates the player at that
          exact id — full_name is set, and status = REGEN flips is_regen
          so the player is excluded from the photo-search prompt on
          the next pass.
        </div>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="123	Borgersen	Aleksander Borgersen	REAL	Maccabi Haifa
415	Dappa	Daniel Dappa	REAL	Maccabi Haifa
7	Antonio		REGEN	Maccabi Haifa
…"
          rows={10}
          style={{
            width: '100%', padding: 10, borderRadius: 10,
            border: '1px solid var(--line)', background: 'var(--field, var(--surface-2))',
            color: 'var(--ink)', font: '13px/1.4 var(--font-mono, monospace)',
            resize: 'vertical',
          }}
        />
        <button
          type="button"
          onClick={run}
          disabled={busy || !text.trim()}
          style={{
            height: 38, padding: '0 12px', borderRadius: 10,
            border: 'none', background: 'var(--team, #2563eb)',
            color: '#fff', fontWeight: 700,
            cursor: busy ? 'not-allowed' : 'pointer',
            opacity: busy || !text.trim() ? 0.5 : 1,
          }}
        >
          {busy ? 'Applying…' : 'Apply sheet'}
        </button>
        {result && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
            <div style={{ color: 'var(--pos)' }}>Updated: {result.updated}</div>
            {result.not_found.length > 0 && (
              <details style={{ color: 'var(--neg)' }}>
                <summary>Not found (ids no longer in DB): {result.not_found.length}</summary>
                <div style={{ marginTop: 6, color: 'var(--ink-3)', fontFamily: 'var(--font-mono, monospace)' }}>
                  {result.not_found.join(', ')}
                </div>
              </details>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/* ── Step 0 ─ Paste an FM Squad HTML export to enrich full names ────── */
function FullNamePanel() {
  const { showToast } = useToast();
  const [text, setText] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [result, setResult] = React.useState<{
    matched: Array<{ full_name: string; player_id: number }>;
    unmatched: Array<{ full_name: string; reason: string }>;
  } | null>(null);

  const parseFullNames = (raw: string): string[] => {
    // FM's Squad HTML export lays each player out as one <tr> with a
    // fixed set of <td> cells; the "Player" cell (the third) holds
    // the full name. We accept either the raw HTML (paste the file
    // contents), or a plain-text list (one full name per line).
    const stripped: string[] = [];
    if (/<tr[\s>]/i.test(raw)) {
      // HTML mode — walk each <tr>, take the "Player" cell.
      const trRe = /<tr[\s\S]*?<\/tr>/gi;
      const tdRe = /<td[^>]*>([\s\S]*?)<\/td>/gi;
      const rows = raw.match(trRe) ?? [];
      // First row is usually the header; detect and skip.
      for (const trHtml of rows) {
        const cells: string[] = [];
        for (const m of trHtml.matchAll(tdRe)) {
          const inner = m[1]
            .replace(/<br\s*\/?>/gi, ' ')
            .replace(/<[^>]+>/g, '')
            .replace(/&nbsp;/gi, ' ')
            .replace(/&amp;/gi, '&')
            .replace(/&#39;/gi, "'")
            .replace(/&quot;/gi, '"')
            .replace(/&lt;/gi, '<')
            .replace(/&gt;/gi, '>')
            .replace(/\s+/g, ' ')
            .trim();
          cells.push(inner);
        }
        if (cells.length === 0) continue;
        // The FM Squad export has columns roughly:
        // Picked | Inf | Player | Position | ... — but every export
        // is customisable, so pick the FIRST cell that reads like a
        // real full name (two or more words, mostly letters).
        const nameCell = cells.find((c) =>
          /^[\p{L}][\p{L}\p{M}'.\- ]{1,}\s+[\p{L}][\p{L}\p{M}'.\- ]{1,}$/u.test(c)
        );
        if (nameCell) stripped.push(nameCell);
      }
    } else {
      for (const line of raw.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        // Ignore lines that clearly aren't a name (header, "S1", etc.)
        if (/^[A-Za-z]{1,4}\s*\(?\d*\)?$/.test(trimmed)) continue;
        stripped.push(trimmed);
      }
    }
    return Array.from(new Set(stripped));
  };

  const run = async () => {
    const names = parseFullNames(text);
    if (names.length === 0) {
      showToast({ tone: 'error', message: 'No full names found — paste the FM Squad HTML export' });
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/admin/import-player-full-names', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rows: names.map((n) => ({ full_name: n })) }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Import failed');
      const j = (await res.json()) as typeof result;
      setResult(j);
      showToast({
        tone: 'success',
        message: `${j!.matched.length} matched, ${j!.unmatched.length} skipped`,
      });
    } catch (err: unknown) {
      showToast({ tone: 'error', message: err instanceof Error ? err.message : 'Import failed' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="panel" style={{ marginTop: 12 }}>
      <div className="ph"><span className="pt">Step 0<span className="ct">full names</span></span></div>
      <div style={{ padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ fontSize: 11, color: 'var(--ink-3)', lineHeight: 1.4 }}>
          Open the FM Squad HTML you exported and paste its contents
          below. Each player's full name (e.g. "Cédric Don") replaces
          the last-name-only value OCR captured, so photo-search LLM
          prompts get a much cleaner identifier. Plain-text mode is
          fine too — one full name per line.
        </div>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Paste the FM Squad export HTML here, or one full name per line."
          rows={8}
          style={{
            width: '100%', padding: 10, borderRadius: 10,
            border: '1px solid var(--line)', background: 'var(--field, var(--surface-2))',
            color: 'var(--ink)', font: '13px/1.4 var(--font-mono, monospace)',
            resize: 'vertical',
          }}
        />
        <button
          type="button"
          onClick={run}
          disabled={busy || !text.trim()}
          style={{
            height: 38, padding: '0 12px', borderRadius: 10,
            border: 'none', background: 'var(--team, #2563eb)',
            color: '#fff', fontWeight: 700,
            cursor: busy ? 'not-allowed' : 'pointer',
            opacity: busy || !text.trim() ? 0.5 : 1,
          }}
        >
          {busy ? 'Matching…' : 'Match and save full names'}
        </button>
        {result && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
            <div style={{ color: 'var(--pos)' }}>Matched: {result.matched.length}</div>
            {result.unmatched.length > 0 && (
              <details style={{ color: 'var(--neg)' }}>
                <summary>Unmatched: {result.unmatched.length}</summary>
                <ul style={{ marginTop: 6, paddingLeft: 18, color: 'var(--ink-3)' }}>
                  {result.unmatched.slice(0, 30).map((u, i) => (
                    <li key={i}>{u.full_name} — {u.reason}</li>
                  ))}
                  {result.unmatched.length > 30 && <li>…and {result.unmatched.length - 30} more.</li>}
                </ul>
              </details>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/* ── Step 1 ─ Paste a Squad export from FM (Name + UID) ─────────────── */
function IdMapperPanel() {
  const { showToast } = useToast();
  const [text, setText] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [result, setResult] = React.useState<IdMapResult | null>(null);

  const parseRows = (raw: string): Array<{ name: string; fm_id: number }> => {
    const rows: Array<{ name: string; fm_id: number }> = [];
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      // Split on tab first (FM's clipboard format), then fall back to any
      // whitespace ≥ 2 chars, then comma.
      const parts = /\t/.test(trimmed)
        ? trimmed.split('\t').map((s) => s.trim()).filter(Boolean)
        : trimmed.includes(',')
          ? trimmed.split(',').map((s) => s.trim()).filter(Boolean)
          : trimmed.split(/\s{2,}/).map((s) => s.trim()).filter(Boolean);
      if (parts.length < 2) continue;
      // Pick the one part that's a pure integer (the UID) and treat every
      // other cell that looks like a name as a candidate.
      const numericIdx = parts.findIndex((p) => /^\d{4,}$/.test(p));
      if (numericIdx < 0) continue;
      const fmId = Number(parts[numericIdx]);
      // The most name-like cell is the longest non-numeric one.
      const name = parts
        .filter((_, i) => i !== numericIdx)
        .filter((p) => !/^\d+$/.test(p))
        .sort((a, b) => b.length - a.length)[0];
      if (!name) continue;
      rows.push({ name, fm_id: fmId });
    }
    return rows;
  };

  const run = async () => {
    const rows = parseRows(text);
    if (rows.length === 0) {
      showToast({ tone: 'error', message: 'Could not parse any rows — paste FM squad export with UID column' });
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/admin/import-fm-ids', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rows }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Import failed');
      const j = (await res.json()) as IdMapResult;
      setResult(j);
      showToast({ tone: 'success', message: `${j.matched.length} matched, ${j.unmatched.length} skipped` });
    } catch (err: unknown) {
      showToast({ tone: 'error', message: err instanceof Error ? err.message : 'Import failed' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="panel" style={{ marginTop: 12 }}>
      <div className="ph"><span className="pt">Step 1<span className="ct">FM ID mapping</span></span></div>
      <div style={{ padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ fontSize: 11, color: 'var(--ink-3)', lineHeight: 1.4 }}>
          In FM: open Squad → add a "Unique ID" column via the column
          picker → Ctrl+A → Ctrl+C → paste below. We keep only two
          cells per row (name + numeric UID) and match to your tracker
          players by name.
        </div>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Yildiz	19012345&#10;Trossard	158761&#10;…"
          rows={8}
          style={{
            width: '100%', padding: 10, borderRadius: 10,
            border: '1px solid var(--line)', background: 'var(--field, var(--surface-2))',
            color: 'var(--ink)', font: '13px/1.4 var(--font-mono, monospace)',
            resize: 'vertical',
          }}
        />
        <button
          type="button"
          onClick={run}
          disabled={busy || !text.trim()}
          style={{
            height: 38, padding: '0 12px', borderRadius: 10,
            border: 'none', background: 'var(--team, #2563eb)',
            color: '#fff', fontWeight: 700,
            cursor: busy ? 'not-allowed' : 'pointer',
            opacity: busy || !text.trim() ? 0.5 : 1,
          }}
        >
          {busy ? 'Matching…' : 'Match and save FM IDs'}
        </button>
        {result && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
            <div style={{ color: 'var(--pos)' }}>
              Matched: {result.matched.length}
            </div>
            {result.unmatched.length > 0 && (
              <details style={{ color: 'var(--neg)' }}>
                <summary>Unmatched: {result.unmatched.length}</summary>
                <ul style={{ marginTop: 6, paddingLeft: 18, color: 'var(--ink-3)' }}>
                  {result.unmatched.slice(0, 30).map((u, i) => (
                    <li key={i}>{u.name} — {u.reason}</li>
                  ))}
                  {result.unmatched.length > 30 && <li>…and {result.unmatched.length - 30} more.</li>}
                </ul>
              </details>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/* ── Step 1.5 ─ Handle Unmatched rows: create as new players or mark as regen ── */
type CreateResult = {
  created: Array<{ name: string; full_name: string; fm_id: number; player_id: number }>;
  enriched: Array<{ full_name: string; player_id: number; method: string }>;
  skipped_existing: Array<{ full_name: string; reason: string }>;
  failed: Array<{ full_name: string; reason: string }>;
};
type ApplyRegensResult = {
  marked: Array<{ full_name: string; player_id: number }>;
  created: Array<{ name: string; full_name: string; fm_id: number; player_id: number }>;
  unmatched: Array<{ full_name: string; reason: string }>;
};

function UnmatchedCleanupPanel() {
  const { showToast } = useToast();
  const [createText, setCreateText] = React.useState('');
  const [regenText, setRegenText] = React.useState('');
  const [busyCreate, setBusyCreate] = React.useState(false);
  const [busyRegen, setBusyRegen] = React.useState(false);
  const [createResult, setCreateResult] = React.useState<CreateResult | null>(null);
  const [regenResult, setRegenResult] = React.useState<ApplyRegensResult | null>(null);

  // Same parser as Step 1 — grabs a name-like cell and a numeric UID
  // per row, plus an optional third cell as the FM position.
  const parseCreateRows = (raw: string): Array<{ full_name: string; fm_id: number; position?: string }> => {
    const rows: Array<{ full_name: string; fm_id: number; position?: string }> = [];
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const parts = /\t/.test(trimmed)
        ? trimmed.split('\t').map((s) => s.trim()).filter(Boolean)
        : trimmed.includes(',')
          ? trimmed.split(',').map((s) => s.trim()).filter(Boolean)
          : trimmed.split(/\s{2,}/).map((s) => s.trim()).filter(Boolean);
      if (parts.length < 2) continue;
      const numericIdx = parts.findIndex((p) => /^\d{4,}$/.test(p));
      if (numericIdx < 0) continue;
      const fmId = Number(parts[numericIdx]);
      const nameCandidates = parts.filter((_, i) => i !== numericIdx);
      const fullName = nameCandidates
        .filter((p) => !/^\d+$/.test(p))
        .sort((a, b) => b.length - a.length)[0];
      if (!fullName) continue;
      // Position: pick a cell that looks like an FM position code (letters + / + spaces + RLC), not a number.
      const position = parts.find(
        (p) => p !== fullName && !/^\d+$/.test(p) && /^[A-Z/AMDLCRSGKTWFB\s]+$/.test(p) && p.length <= 20,
      );
      rows.push(position ? { full_name: fullName, fm_id: fmId, position } : { full_name: fullName, fm_id: fmId });
    }
    return rows;
  };

  const runCreate = async () => {
    const rows = parseCreateRows(createText);
    if (rows.length === 0) {
      showToast({ tone: 'error', message: 'No rows parsed — paste Name<TAB>UID rows (position optional)' });
      return;
    }
    setBusyCreate(true);
    setCreateResult(null);
    try {
      const res = await fetch('/api/admin/create-missing-players', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rows }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Create failed');
      const j = (await res.json()) as CreateResult;
      setCreateResult(j);
      showToast({
        tone: 'success',
        message: `${j.created.length} created, ${j.enriched?.length ?? 0} enriched, ${j.skipped_existing.length} kept, ${j.failed.length} failed`,
      });
    } catch (err: unknown) {
      showToast({ tone: 'error', message: err instanceof Error ? err.message : 'Create failed' });
    } finally {
      setBusyCreate(false);
    }
  };

  const runRegen = async () => {
    // Rich rows first (name<TAB>UID<TAB>position); fall back to a plain
    // list of names so the panel still supports the old flow.
    const rich = parseCreateRows(regenText);
    let rows: Array<{ full_name: string; fm_id?: number; position?: string }> = [];
    if (rich.length > 0) {
      rows = rich;
    } else {
      rows = regenText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
        .map((full_name) => ({ full_name }));
    }
    if (rows.length === 0) {
      showToast({ tone: 'error', message: 'Paste Name<TAB>UID<TAB>Position rows (or one name per line)' });
      return;
    }
    setBusyRegen(true);
    setRegenResult(null);
    try {
      const res = await fetch('/api/admin/apply-regens', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rows }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Mark failed');
      const j = (await res.json()) as ApplyRegensResult;
      setRegenResult(j);
      showToast({
        tone: 'success',
        message: `${j.marked.length} marked, ${j.created.length} created, ${j.unmatched.length} unmatched`,
      });
    } catch (err: unknown) {
      showToast({ tone: 'error', message: err instanceof Error ? err.message : 'Mark failed' });
    } finally {
      setBusyRegen(false);
    }
  };

  return (
    <div className="panel" style={{ marginTop: 12 }}>
      <div className="ph"><span className="pt">Step 1.5<span className="ct">unmatched cleanup</span></span></div>
      <div style={{ padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ fontSize: 11, color: 'var(--ink-3)', lineHeight: 1.4 }}>
          When Step 1 leaves rows Unmatched, they're usually one of two things:
          real players who haven't played a captured match yet, or regens FM
          generated. Paste the corresponding block below and click.
        </div>

        {/* Coverage check */}
        <CoverageCheckSubsection />

        {/* Create as new players */}
        <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--ink-2)' }}>Create as new players (real)</div>
        <textarea
          value={createText}
          onChange={(e) => setCreateText(e.target.value)}
          placeholder={`Adam Grimberg\t2002047449\tST\nAdi Zur\t2000332868\tDM/M C\n…`}
          rows={6}
          style={{
            width: '100%', padding: 10, borderRadius: 10,
            border: '1px solid var(--line)', background: 'var(--field, var(--surface-2))',
            color: 'var(--ink)', font: '13px/1.4 var(--font-mono, monospace)',
            resize: 'vertical',
          }}
        />
        <button
          type="button"
          onClick={runCreate}
          disabled={busyCreate || !createText.trim()}
          style={{
            height: 36, padding: '0 12px', borderRadius: 10, border: 'none',
            background: 'var(--team, #2563eb)', color: '#fff', fontWeight: 700,
            cursor: busyCreate ? 'not-allowed' : 'pointer', opacity: busyCreate || !createText.trim() ? 0.5 : 1,
          }}
        >
          {busyCreate ? 'Creating…' : 'Create these players'}
        </button>
        {createResult && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
            <div style={{ color: 'var(--pos)' }}>Created: {createResult.created.length}</div>
            {createResult.enriched && createResult.enriched.length > 0 && (
              <details style={{ color: 'var(--pos)' }}>
                <summary>Enriched existing: {createResult.enriched.length}</summary>
                <ul style={{ marginTop: 6, paddingLeft: 18, color: 'var(--ink-3)' }}>
                  {createResult.enriched.map((e, i) => (
                    <li key={i}>{e.full_name} — matched by {e.method}</li>
                  ))}
                </ul>
              </details>
            )}
            {createResult.skipped_existing.length > 0 && (
              <details style={{ color: 'var(--ink-3)' }}>
                <summary>Kept existing: {createResult.skipped_existing.length}</summary>
                <ul style={{ marginTop: 6, paddingLeft: 18 }}>
                  {createResult.skipped_existing.map((s, i) => (
                    <li key={i}>{s.full_name} — {s.reason}</li>
                  ))}
                </ul>
              </details>
            )}
            {createResult.failed.length > 0 && (
              <details style={{ color: 'var(--neg)' }}>
                <summary>Failed: {createResult.failed.length}</summary>
                <ul style={{ marginTop: 6, paddingLeft: 18 }}>
                  {createResult.failed.map((f, i) => (
                    <li key={i}>{f.full_name} — {f.reason}</li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}

        <div style={{ height: 1, background: 'var(--line-soft)', margin: '4px 0' }} />

        {/* Mark as regens */}
        <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--ink-2)' }}>Mark as regens</div>
        <textarea
          value={regenText}
          onChange={(e) => setRegenText(e.target.value)}
          placeholder={`Bohdan Ivanenko\t2000000001\tD C\nEmil Bertelmann\t2000000002\tAM L\n…`}
          rows={5}
          style={{
            width: '100%', padding: 10, borderRadius: 10,
            border: '1px solid var(--line)', background: 'var(--field, var(--surface-2))',
            color: 'var(--ink)', font: '13px/1.4 var(--font-mono, monospace)',
            resize: 'vertical',
          }}
        />
        <button
          type="button"
          onClick={runRegen}
          disabled={busyRegen || !regenText.trim()}
          style={{
            height: 36, padding: '0 12px', borderRadius: 10, border: 'none',
            background: 'var(--team, #2563eb)', color: '#fff', fontWeight: 700,
            cursor: busyRegen ? 'not-allowed' : 'pointer', opacity: busyRegen || !regenText.trim() ? 0.5 : 1,
          }}
        >
          {busyRegen ? 'Marking…' : 'Mark these as regens'}
        </button>
        {regenResult && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
            <div style={{ color: 'var(--pos)' }}>Marked: {regenResult.marked.length}</div>
            {regenResult.created.length > 0 && (
              <div style={{ color: 'var(--pos)' }}>Created: {regenResult.created.length}</div>
            )}
            {regenResult.unmatched.length > 0 && (
              <details style={{ color: 'var(--neg)' }}>
                <summary>Not found: {regenResult.unmatched.length}</summary>
                <ul style={{ marginTop: 6, paddingLeft: 18, color: 'var(--ink-3)' }}>
                  {regenResult.unmatched.map((u, i) => (
                    <li key={i}>{u.full_name} — {u.reason}</li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}

        <div style={{ height: 1, background: 'var(--line-soft)', margin: '4px 0' }} />

        {/* Merge duplicate rows */}
        <MergeDuplicatesSubsection />
      </div>
    </div>
  );
}

type MergeResult = {
  merged: Array<{ source: string; target: string; target_id: number }>;
  failed: Array<{ source: string; target: string; reason: string }>;
};

function CoverageCheckSubsection() {
  const { showToast } = useToast();
  const [busy, setBusy] = React.useState(false);
  const [tsv, setTsv] = React.useState<string | null>(null);
  const [count, setCount] = React.useState<number | null>(null);
  // Suppresses the toast on the auto-fire so a silent sheet-open doesn't
  // pop two toasts across the two coverage subsections. Manual button-tap
  // runs still toast normally.
  const run = React.useCallback(async (opts: { silent?: boolean } = {}) => {
    setBusy(true);
    try {
      const res = await fetch('/api/admin/players-missing-fm-id');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.text()).trim();
      const lines = body.split(/\n/);
      // First line is a header; every data line means one player who
      // still needs an fm_id.
      const rows = lines.length > 0 && lines[0].startsWith('name\t') ? lines.slice(1) : lines;
      const n = rows.filter(Boolean).length;
      setTsv(body);
      setCount(n);
      if (!opts.silent) {
        showToast({
          tone: 'success',
          message: n === 0 ? 'Every real player has an fm_id. 🎉' : `${n} real players are still missing fm_id`,
        });
      }
    } catch (err: unknown) {
      if (!opts.silent) {
        showToast({ tone: 'error', message: err instanceof Error ? err.message : 'Coverage check failed' });
      }
    } finally {
      setBusy(false);
    }
  }, [showToast]);
  // Auto-fire on mount so the list is visible without the user having to
  // discover the "Check coverage" button first. Silent run — manual refreshes
  // still toast.
  React.useEffect(() => { void run({ silent: true }); }, [run]);

  return (
    <>
      <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--ink-2)' }}>Coverage check</div>
      <div style={{ fontSize: 11, color: 'var(--ink-3)', lineHeight: 1.4 }}>
        Lists real (non-regen, non-retired) players who still have no
        fm_id — the ones who won't get a photo through Step 2. Legend-
        only rows with zero apps are hidden.
      </div>
      <button
        type="button"
        onClick={() => void run()}
        disabled={busy}
        style={{
          height: 36, padding: '0 12px', borderRadius: 10,
          border: '1px solid var(--line)', background: 'var(--surface-2)',
          color: 'var(--ink)', fontWeight: 700,
          cursor: busy ? 'not-allowed' : 'pointer', opacity: busy ? 0.5 : 1,
        }}
      >
        {busy ? 'Checking…' : tsv === null ? 'Check coverage' : `Refresh${count != null ? ` (${count})` : ''}`}
      </button>
      {tsv !== null && (
        <details open={count !== null && count > 0}>
          <summary style={{ fontSize: 12, color: count === 0 ? 'var(--pos)' : 'var(--ink-2)', cursor: 'pointer' }}>
            {count === 0 ? 'All real players have an fm_id.' : `${count} players missing fm_id`}
          </summary>
          {count != null && count > 0 ? (
            <textarea
              value={tsv}
              readOnly
              rows={Math.min(12, Math.max(4, count + 1))}
              onFocus={(e) => e.currentTarget.select()}
              style={{
                width: '100%', marginTop: 6, padding: 10, borderRadius: 10,
                border: '1px solid var(--line)', background: 'var(--field, var(--surface-2))',
                color: 'var(--ink)', font: '12px/1.4 var(--font-mono, monospace)',
                resize: 'vertical',
              }}
            />
          ) : null}
        </details>
      )}
      <div style={{ height: 1, background: 'var(--line-soft)', margin: '4px 0' }} />
    </>
  );
}

function MergeDuplicatesSubsection() {
  const { showToast } = useToast();
  const [text, setText] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [scanning, setScanning] = React.useState(false);
  const [result, setResult] = React.useState<MergeResult | null>(null);

  const scan = async () => {
    setScanning(true);
    try {
      const res = await fetch('/api/admin/find-duplicates');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.text()).trim();
      if (!body) {
        showToast({ tone: 'success', message: 'No duplicate rows found — nothing to merge.' });
        setText('');
        return;
      }
      setText(body);
      const count = body.split(/\n/).length;
      showToast({ tone: 'success', message: `Loaded ${count} duplicate pair${count === 1 ? '' : 's'}` });
    } catch (err: unknown) {
      showToast({ tone: 'error', message: err instanceof Error ? err.message : 'Scan failed' });
    } finally {
      setScanning(false);
    }
  };

  const run = async () => {
    const pairs: Array<{ source: string; target: string }> = [];
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const parts = trimmed.split(/\t|,|→|->/).map((s) => s.trim()).filter(Boolean);
      if (parts.length < 2) continue;
      pairs.push({ source: parts[0], target: parts[1] });
    }
    if (pairs.length === 0) {
      showToast({ tone: 'error', message: 'Paste one pair per line: source<TAB>target' });
      return;
    }
    setBusy(true);
    setResult(null);
    try {
      const res = await fetch('/api/admin/merge-duplicate-rows', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pairs }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Merge failed');
      const j = (await res.json()) as MergeResult;
      setResult(j);
      showToast({ tone: 'success', message: `${j.merged.length} merged, ${j.failed.length} failed` });
    } catch (err: unknown) {
      showToast({ tone: 'error', message: err instanceof Error ? err.message : 'Merge failed' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--ink-2)' }}>Merge duplicate rows</div>
      <div style={{ fontSize: 11, color: 'var(--ink-3)', lineHeight: 1.4 }}>
        Cleanup for duplicates created before the enrichment fix.
        Each line pairs the extra row with the original one. The extra
        row's fm_id / full_name / position / is_regen is carried over,
        its match stats & goals are moved, then the extra row is deleted.
      </div>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={`Kerim Alajbegović\tAlajbegović\n…`}
        rows={3}
        style={{
          width: '100%', padding: 10, borderRadius: 10,
          border: '1px solid var(--line)', background: 'var(--field, var(--surface-2))',
          color: 'var(--ink)', font: '13px/1.4 var(--font-mono, monospace)',
          resize: 'vertical',
        }}
      />
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button
          type="button"
          onClick={scan}
          disabled={scanning}
          style={{
            height: 36, padding: '0 12px', borderRadius: 10,
            border: '1px solid var(--line)', background: 'var(--surface-2)',
            color: 'var(--ink)', fontWeight: 700,
            cursor: scanning ? 'not-allowed' : 'pointer', opacity: scanning ? 0.5 : 1,
          }}
        >
          {scanning ? 'Scanning…' : '1. Find duplicates'}
        </button>
        <button
          type="button"
          onClick={run}
          disabled={busy || !text.trim()}
          style={{
            height: 36, padding: '0 12px', borderRadius: 10, border: 'none',
            background: 'var(--team, #2563eb)', color: '#fff', fontWeight: 700,
            cursor: busy ? 'not-allowed' : 'pointer', opacity: busy || !text.trim() ? 0.5 : 1,
          }}
        >
          {busy ? 'Merging…' : '2. Merge these pairs'}
        </button>
      </div>
      {result && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
          <div style={{ color: 'var(--pos)' }}>Merged: {result.merged.length}</div>
          {result.failed.length > 0 && (
            <details style={{ color: 'var(--neg)' }}>
              <summary>Failed: {result.failed.length}</summary>
              <ul style={{ marginTop: 6, paddingLeft: 18, color: 'var(--ink-3)' }}>
                {result.failed.map((f, i) => (
                  <li key={i}>{f.source} → {f.target} — {f.reason}</li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </>
  );
}

/* ── Step 2 ─ Pick photos from a facepack (files named <fm_id>.png) ─── */
function PhotoUploaderPanel() {
  const { showToast } = useToast();
  const [busy, setBusy] = React.useState(false);
  const [progress, setProgress] = React.useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = React.useState<PhotoResult | null>(null);
  const fileRef = React.useRef<HTMLInputElement | null>(null);

  const run = async (files: File[]) => {
    if (files.length === 0) return;
    setResult(null);
    setBusy(true);
    setProgress({ done: 0, total: files.length });
    const photos: Array<{ fm_id: number; photo_data_url: string }> = [];
    for (const [i, file] of files.entries()) {
      setProgress({ done: i, total: files.length });
      const fmId = facepackFileId(file.name);
      if (fmId == null) continue;
      try {
        const dataUrl = await downsizeToWebp(file, 96);
        photos.push({ fm_id: fmId, photo_data_url: dataUrl });
      } catch { /* skip broken files silently */ }
    }
    setProgress({ done: files.length, total: files.length });
    // Ship in batches so the request stays small on very large uploads.
    const BATCH = 40;
    const combined: PhotoResult = { imported: [], skipped_existing: [], unmapped: [], failed: [] };
    try {
      for (let i = 0; i < photos.length; i += BATCH) {
        const slice = photos.slice(i, i + BATCH);
        const res = await fetch('/api/admin/import-photos-by-fm-id', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ photos: slice }),
        });
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Batch failed');
        const j = (await res.json()) as PhotoResult;
        combined.imported.push(...j.imported);
        combined.skipped_existing.push(...j.skipped_existing);
        combined.unmapped.push(...j.unmapped);
        combined.failed.push(...j.failed);
        const urlByFmId = new Map(slice.map(s => [s.fm_id, s.photo_data_url]));
        for (const { player_id, fm_id } of j.imported) {
          const url = urlByFmId.get(fm_id);
          if (url) upsertPlayerPhoto(player_id, url);
        }
      }
      setResult(combined);
      showToast({
        tone: 'success',
        message: `${combined.imported.length} imported, ${combined.skipped_existing.length} kept, ${combined.unmapped.length} unmapped`,
      });
    } catch (err: unknown) {
      showToast({ tone: 'error', message: err instanceof Error ? err.message : 'Upload failed' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="panel" style={{ marginTop: 12 }}>
      <div className="ph"><span className="pt">Step 2<span className="ct">facepack upload</span></span></div>
      <div style={{ padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ fontSize: 11, color: 'var(--ink-3)', lineHeight: 1.4 }}>
          Pick every file in your{' '}
          <code>graphics/pictures/players/</code> folder that matches a
          player we know. Files must be named{' '}
          <code>{'<fm_id>.png'}</code> (or .jpg/.webp). Each is
          downsized to 96 px WEBP before upload; existing photos are
          preserved.
        </div>
        <div style={{
          fontSize: 11, color: 'var(--ink-2)', lineHeight: 1.5,
          padding: '8px 10px', borderRadius: 8,
          background: 'color-mix(in srgb, var(--team, #2563eb) 10%, var(--surface-2))',
          border: '1px solid color-mix(in srgb, var(--team, #2563eb) 30%, var(--line-soft))',
        }}>
          <strong>Script writes "Nothing to do"?</strong> That means no
          player has an <code>fm_id</code> set yet — the script only
          targets players whose UID we already know. Use Step 1 above (or
          the Edit Player sheet's "FM Unique ID" field) to attach UIDs
          first, then re-run the script. The two lists just below show
          exactly who needs what.
        </div>
        <details style={{ fontSize: 11, color: 'var(--ink-3)' }}>
          <summary style={{ cursor: 'pointer', fontWeight: 700 }}>
            Big facepack? Use the local script instead.
          </summary>
          <div style={{ marginTop: 6, lineHeight: 1.5 }}>
            A full 15 GB facepack is too big for the browser picker.
            Run <code>scripts/upload_facepack.py</code> on the machine
            that has the facepack — it asks the app for the list of
            UIDs still missing a photo, matches only those files,
            downsizes them, and uploads. Missing UIDs are printed at
            the end so you can add them by hand from the Edit Player
            sheet.
            <pre style={{
              marginTop: 6, padding: 8, borderRadius: 6,
              background: 'var(--surface-3)', color: 'var(--ink-2)',
              overflowX: 'auto', fontSize: 10.5, lineHeight: 1.4,
            }}>{`pip install requests Pillow
python scripts/upload_facepack.py \\
  --facepack-dir "/path/to/facepack" \\
  --api-url ${typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000'}`}</pre>
          </div>
        </details>
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={busy}
          style={{
            height: 38, padding: '0 12px', borderRadius: 10,
            border: 'none', background: 'var(--team, #2563eb)',
            color: '#fff', fontWeight: 700,
            cursor: busy ? 'not-allowed' : 'pointer',
            opacity: busy ? 0.5 : 1,
          }}
        >
          {busy
            ? `Uploading… ${progress ? `${progress.done}/${progress.total}` : ''}`
            : 'Choose facepack files'}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          multiple
          onChange={(e) => {
            const files: File[] = e.target.files ? Array.from(e.target.files) : [];
            e.target.value = '';
            void run(files);
          }}
          style={{ display: 'none' }}
        />
        {result && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
            <div style={{ color: 'var(--pos)' }}>Imported: {result.imported.length}</div>
            <div style={{ color: 'var(--ink-3)' }}>Kept existing: {result.skipped_existing.length}</div>
            {result.unmapped.length > 0 && (
              <details style={{ color: 'var(--ink-3)' }}>
                <summary>Unmapped FM IDs (no tracker player found): {result.unmapped.length}</summary>
                <div style={{ marginTop: 6, fontFamily: 'var(--font-mono, monospace)', fontSize: 11 }}>
                  {result.unmapped.slice(0, 40).join(', ')}
                  {result.unmapped.length > 40 && `, …and ${result.unmapped.length - 40} more`}
                </div>
              </details>
            )}
            {result.failed.length > 0 && (
              <details style={{ color: 'var(--neg)' }}>
                <summary>Failed: {result.failed.length}</summary>
                <ul style={{ marginTop: 6, paddingLeft: 18, color: 'var(--ink-3)' }}>
                  {result.failed.slice(0, 30).map((f, i) => (
                    <li key={i}>#{f.fm_id} — {f.reason}</li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}
        <div style={{ height: 1, background: 'var(--line-soft)', margin: '4px 0' }} />
        <MissingPhotoWithFmIdSubsection />
      </div>
    </div>
  );
}

/* ── Step 2 · helper — the "who still needs a photo?" hit-list ────── */
function MissingPhotoWithFmIdSubsection() {
  const { showToast } = useToast();
  const [busy, setBusy] = React.useState(false);
  const [tsv, setTsv] = React.useState<string | null>(null);
  const [count, setCount] = React.useState<number | null>(null);

  const run = React.useCallback(async (opts: { silent?: boolean } = {}) => {
    setBusy(true);
    try {
      const res = await fetch('/api/admin/players-missing-photo-with-fm-id');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.text()).trim();
      const lines = body.split(/\n/);
      const rows = lines.length > 0 && lines[0].startsWith('fm_id\t') ? lines.slice(1) : lines;
      const n = rows.filter(Boolean).length;
      setTsv(body);
      setCount(n);
      if (!opts.silent) {
        showToast({
          tone: 'success',
          message: n === 0
            ? 'Every player with an fm_id already has a photo. 🎉'
            : `${n} player${n === 1 ? '' : 's'} still need a photo`,
        });
      }
    } catch (err: unknown) {
      if (!opts.silent) {
        showToast({ tone: 'error', message: err instanceof Error ? err.message : 'Lookup failed' });
      }
    } finally {
      setBusy(false);
    }
  }, [showToast]);
  // Auto-fire on mount so the "who still needs a photo" list is visible
  // alongside the script instructions, not hidden behind a Show list click.
  React.useEffect(() => { void run({ silent: true }); }, [run]);

  const copy = async () => {
    if (!tsv) return;
    try {
      await navigator.clipboard.writeText(tsv);
      showToast({ tone: 'success', message: 'Copied — paste into a spreadsheet' });
    } catch {
      showToast({ tone: 'error', message: 'Clipboard blocked — select the textarea manually' });
    }
  };

  return (
    <>
      <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--ink-2)' }}>Still need a photo</div>
      <div style={{ fontSize: 11, color: 'var(--ink-3)', lineHeight: 1.4 }}>
        Real (non-regen, non-retired) players who <em>have</em> an fm_id
        but still have no photo — the ones you're hunting for in your
        facepack. Each row lists the fm_id and the player's name.
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button
          type="button"
          onClick={() => void run()}
          disabled={busy}
          style={{
            height: 36, padding: '0 12px', borderRadius: 10,
            border: '1px solid var(--line)', background: 'var(--surface-2)',
            color: 'var(--ink)', fontWeight: 700,
            cursor: busy ? 'not-allowed' : 'pointer', opacity: busy ? 0.5 : 1,
          }}
        >
          {busy ? 'Loading…' : (tsv === null ? 'Show list' : `Refresh${count != null ? ` (${count})` : ''}`)}
        </button>
        {tsv && count !== null && count > 0 && (
          <button
            type="button"
            onClick={copy}
            style={{
              height: 36, padding: '0 12px', borderRadius: 10,
              border: 'none', background: 'var(--team, #2563eb)',
              color: '#fff', fontWeight: 700, cursor: 'pointer',
            }}
          >
            Copy TSV
          </button>
        )}
      </div>
      {tsv !== null && (
        <details open={count !== null && count > 0}>
          <summary style={{ fontSize: 12, color: count === 0 ? 'var(--pos)' : 'var(--ink-2)', cursor: 'pointer' }}>
            {count === 0
              ? 'Every player with an fm_id already has a photo.'
              : `${count} player${count === 1 ? '' : 's'} missing a photo`}
          </summary>
          {count != null && count > 0 ? (
            <textarea
              value={tsv}
              readOnly
              rows={Math.min(12, Math.max(4, count + 1))}
              onFocus={(e) => e.currentTarget.select()}
              style={{
                width: '100%', marginTop: 6, padding: 10, borderRadius: 10,
                border: '1px solid var(--line)', background: 'var(--field, var(--surface-2))',
                color: 'var(--ink)', font: '12px/1.4 var(--font-mono, monospace)',
                resize: 'vertical',
              }}
            />
          ) : null}
        </details>
      )}
    </>
  );
}

/* ── Step 3 ─ LLM-assisted photo search (real players only) ─────────── */
const PHOTO_SEARCH_PROMPT = `You are helping enrich a Football Manager save with real-world player headshots.

For every row in the PLAYERS list below, find one square (or squarish) headshot photograph of that real footballer on the open web and return it as a URL.

Rules — read carefully:
- The URL must be a **direct link to an image file** (.jpg / .jpeg / .png / .webp / .gif). Never link to a page — only the raw image.
- Prefer Wikipedia Commons, the player's club official site, or a well-known football database. Avoid social-media hotlinks (they expire), avoid low-resolution thumbnails, avoid images larger than ~1 MB.
- Portraits / head-and-shoulders are best; a cropped action shot is fine as long as the face is clear.
- If you cannot find a confident match for a row, **skip it** — do not guess. It is better to return nothing than to attach a wrong face.
- Never invent URLs. Every URL you emit must be a real one you can cite.

Output **only** valid JSON — an array of objects, no prose, no code fences:

[
  { "player_id": 123, "image_url": "https://..." },
  { "player_id": 415, "image_url": "https://..." }
]

Every "player_id" must match one from the list. Rows you skip simply don't appear.

PLAYERS (id → name and context):
`;

type PhotoImportResult = {
  imported: number[];
  skipped_existing: number[];
  failed: Array<{ player_id: number; reason: string }>;
};

type StadiumPhotoResult = {
  imported: string[];
  skipped_existing: string[];
  unmapped: string[];
  ambiguous: string[];
  failed: Array<{ stadium: string; reason: string }>;
};

/* ── Stadium grounds ─ pick photos named after the ground ──────────── */
function StadiumPhotoUploaderPanel() {
  const { showToast } = useToast();
  const [busy, setBusy] = React.useState(false);
  const [progress, setProgress] = React.useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = React.useState<StadiumPhotoResult | null>(null);
  const [overwrite, setOverwrite] = React.useState(false);
  const [missing, setMissing] = React.useState<string[] | null>(null);
  const fileRef = React.useRef<HTMLInputElement | null>(null);

  const loadMissing = async () => {
    try {
      const res = await fetch('/api/stadiums/images/missing');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = await res.json();
      const names = (body.missing ?? []).map((m: any) => m.stadium as string);
      setMissing(names);
      if (names.length === 0) showToast({ tone: 'success', message: 'Every ground already has a photo.' });
    } catch (err: unknown) {
      showToast({ tone: 'error', message: err instanceof Error ? err.message : 'Failed to load' });
    }
  };

  const copyMissing = async () => {
    if (!missing || missing.length === 0) return;
    try {
      await navigator.clipboard.writeText(missing.join('\n'));
      showToast({ tone: 'success', message: `${missing.length} ground names copied` });
    } catch {
      showToast({ tone: 'error', message: 'Clipboard blocked — select the list manually' });
    }
  };

  const run = async (files: File[]) => {
    if (files.length === 0) return;
    setResult(null);
    setBusy(true);
    setProgress({ done: 0, total: files.length });

    // Encode first — a ground photo is a wide shot, so this uses the
    // budget-targeting encoder rather than the 128 px avatar one.
    const photos: Array<{ stadium: string; image_data_url: string }> = [];
    const unreadable: Array<{ stadium: string; reason: string }> = [];
    for (const [i, file] of files.entries()) {
      setProgress({ done: i, total: files.length });
      try {
        const dataUrl = await fitImageToBudget(file, { maxDim: 1600, maxBytes: 600 * 1024 });
        photos.push({ stadium: file.name, image_data_url: dataUrl });
      } catch (err: unknown) {
        unreadable.push({ stadium: file.name, reason: err instanceof Error ? err.message : 'could not read' });
      }
    }
    setProgress({ done: files.length, total: files.length });

    const BATCH = 20;
    const combined: StadiumPhotoResult = {
      imported: [], skipped_existing: [], unmapped: [], ambiguous: [], failed: [...unreadable],
    };
    try {
      for (let i = 0; i < photos.length; i += BATCH) {
        const slice = photos.slice(i, i + BATCH);
        const res = await fetch('/api/admin/import-stadium-photos', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ photos: slice, overwrite }),
        });
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Batch failed');
        const j = (await res.json()) as StadiumPhotoResult;
        combined.imported.push(...j.imported);
        combined.skipped_existing.push(...j.skipped_existing);
        combined.unmapped.push(...j.unmapped);
        combined.ambiguous.push(...(j.ambiguous ?? []));
        combined.failed.push(...j.failed);
      }
      setResult(combined);
      showToast({
        tone: combined.imported.length > 0 ? 'success' : 'info',
        message: `${combined.imported.length} imported, ${combined.skipped_existing.length} kept, ${combined.unmapped.length} unmatched`,
      });
      if (combined.imported.length > 0) void loadMissing();
    } catch (err: unknown) {
      showToast({ tone: 'error', message: err instanceof Error ? err.message : 'Upload failed' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="panel" style={{ marginTop: 12 }}>
      <div className="ph"><span className="pt">Stadiums<span className="ct">ground photos</span></span></div>
      <div style={{ padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ fontSize: 11, color: 'var(--ink-3)', lineHeight: 1.4 }}>
          Pick photos of your grounds. Unlike facepack headshots, a stadium has no
          UID here — so each file must be <strong>named after the ground</strong>,
          e.g. <code>Old Trafford.jpg</code>. Case, underscores, accents and a
          trailing <code>(1)</code> are all forgiven. Each photo is resized and
          compressed here before upload.
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => void loadMissing()}
            style={{
              height: 32, padding: '0 10px', borderRadius: 8, fontSize: 11, fontWeight: 700,
              background: 'var(--surface-2)', border: '1px solid var(--line)', color: 'var(--ink-2)', cursor: 'pointer',
            }}
          >
            {missing === null ? 'Show grounds without a photo' : `Refresh (${missing.length} left)`}
          </button>
          {missing !== null && missing.length > 0 && (
            <button
              type="button"
              onClick={() => void copyMissing()}
              style={{
                height: 32, padding: '0 10px', borderRadius: 8, fontSize: 11, fontWeight: 700,
                background: 'var(--surface-2)', border: '1px solid var(--line)', color: 'var(--ink-2)', cursor: 'pointer',
              }}
            >
              Copy the names
            </button>
          )}
        </div>

        {missing !== null && missing.length > 0 && (
          <details style={{ fontSize: 11, color: 'var(--ink-3)' }}>
            <summary style={{ cursor: 'pointer', fontWeight: 700 }}>
              {missing.length} ground{missing.length === 1 ? '' : 's'} still without a photo
            </summary>
            <div style={{ marginTop: 6, maxHeight: 180, overflowY: 'auto', lineHeight: 1.6 }}>
              {missing.join(' · ')}
            </div>
          </details>
        )}

        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11, color: 'var(--ink-3)' }}>
          <input type="checkbox" checked={overwrite} onChange={(e) => setOverwrite(e.target.checked)} />
          Replace photos that are already set
        </label>

        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={busy}
          style={{
            height: 38, padding: '0 12px', borderRadius: 10,
            border: 'none', background: 'var(--team, #2563eb)',
            color: '#fff', fontWeight: 700,
            cursor: busy ? 'not-allowed' : 'pointer',
            opacity: busy ? 0.5 : 1,
          }}
        >
          {busy
            ? `Uploading… ${progress ? `${progress.done}/${progress.total}` : ''}`
            : 'Choose stadium photos'}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          multiple
          onChange={(e) => {
            const files: File[] = e.target.files ? Array.from(e.target.files) : [];
            e.target.value = '';
            void run(files);
          }}
          style={{ display: 'none' }}
        />

        {result && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
            <div style={{ color: 'var(--pos)' }}>Imported: {result.imported.length}</div>
            <div style={{ color: 'var(--ink-3)' }}>Kept existing: {result.skipped_existing.length}</div>
            {result.unmapped.length > 0 && (
              <details style={{ color: 'var(--ink-3)' }}>
                <summary>No ground with that name: {result.unmapped.length} — rename and retry</summary>
                <div style={{ marginTop: 6, lineHeight: 1.6 }}>{result.unmapped.join(' · ')}</div>
              </details>
            )}
            {result.ambiguous.length > 0 && (
              <details style={{ color: 'var(--gold)' }}>
                <summary>Matched more than one ground: {result.ambiguous.length}</summary>
                <div style={{ marginTop: 6, lineHeight: 1.6 }}>
                  {result.ambiguous.join(' · ')} — add the city to tell them apart in the stadium sheet.
                </div>
              </details>
            )}
            {result.failed.length > 0 && (
              <details style={{ color: 'var(--neg)' }}>
                <summary>Failed: {result.failed.length}</summary>
                <div style={{ marginTop: 6, lineHeight: 1.6 }}>
                  {result.failed.map((f) => `${f.stadium}: ${f.reason}`).join(' · ')}
                </div>
              </details>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function PhotoSearchPromptPanel() {
  const { showToast } = useToast();
  const [context, setContext] = React.useState('');
  const [loadingContext, setLoadingContext] = React.useState(false);
  const [json, setJson] = React.useState('');
  const [importing, setImporting] = React.useState(false);
  const [result, setResult] = React.useState<PhotoImportResult | null>(null);

  const loadContext = async () => {
    setLoadingContext(true);
    try {
      const res = await fetch('/api/player-photo-context');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = await res.text();
      setContext(body.trim());
      if (!body.trim()) {
        showToast({ tone: 'success', message: 'All players already have photos — nothing to search for.' });
      }
    } catch (err: unknown) {
      showToast({ tone: 'error', message: err instanceof Error ? err.message : 'Failed to load' });
    } finally {
      setLoadingContext(false);
    }
  };

  const copyPrompt = async () => {
    if (!context) {
      showToast({ tone: 'error', message: 'Load the player list first' });
      return;
    }
    try {
      await navigator.clipboard.writeText(PHOTO_SEARCH_PROMPT + context);
      showToast({ tone: 'success', message: 'Prompt copied — paste it into your LLM' });
    } catch {
      showToast({ tone: 'error', message: 'Clipboard blocked — select the textarea manually' });
    }
  };

  const importPhotos = async () => {
    let parsed: unknown;
    try {
      // The LLM sometimes wraps in ```json ... ``` or adds a leading
      // sentence. Strip common junk before parsing.
      const cleaned = json
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```\s*$/i, '')
        .trim();
      parsed = JSON.parse(cleaned);
    } catch (e) {
      showToast({ tone: 'error', message: 'Response is not valid JSON' });
      return;
    }
    if (!Array.isArray(parsed)) {
      showToast({ tone: 'error', message: 'Expected a JSON array of {player_id, image_url}' });
      return;
    }
    const photos = (parsed as Array<Record<string, unknown>>)
      .map((r) => ({
        player_id: Number(r?.player_id),
        image_url: String(r?.image_url ?? '').trim(),
      }))
      .filter((r) => Number.isFinite(r.player_id) && r.player_id > 0 && /^https?:\/\//i.test(r.image_url));
    if (photos.length === 0) {
      showToast({ tone: 'error', message: 'No valid rows found in the response' });
      return;
    }
    setImporting(true);
    setResult(null);
    try {
      const res = await fetch('/api/admin/import-player-photos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ photos }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Import failed');
      const j = (await res.json()) as PhotoImportResult;
      setResult(j);
      // Refresh the client-side photo cache so avatar tiles update
      // without a page reload.
      if (j.imported.length > 0) {
        fetch('/api/player-photos')
          .then((r) => (r.ok ? r.json() : null))
          .then((all) => {
            if (Array.isArray(all?.photos)) setAllPlayerPhotos(all.photos);
          })
          .catch(() => { /* stale cache is fine — refreshes next boot */ });
      }
      showToast({
        tone: 'success',
        message: `${j.imported.length} imported, ${j.skipped_existing.length} kept, ${j.failed.length} failed`,
      });
    } catch (err: unknown) {
      showToast({ tone: 'error', message: err instanceof Error ? err.message : 'Import failed' });
    } finally {
      setImporting(false);
    }
  };

  const fullPrompt = context ? PHOTO_SEARCH_PROMPT + context : '';

  return (
    <div className="panel" style={{ marginTop: 12 }}>
      <div className="ph"><span className="pt">Step 3<span className="ct">photo search prompt</span></span></div>
      <div style={{ padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ fontSize: 11, color: 'var(--ink-3)', lineHeight: 1.4 }}>
          Loads the list of real players (non-regen) who still need a photo,
          bundles it with the search instructions, and lets you copy the
          whole prompt to your LLM (Claude, Gemini, ChatGPT with web
          browsing). Paste the JSON response back and hit Import.
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={loadContext}
            disabled={loadingContext}
            style={{
              height: 36, padding: '0 12px', borderRadius: 10,
              border: '1px solid var(--line)', background: 'var(--surface-2)',
              color: 'var(--ink)', fontWeight: 700,
              cursor: loadingContext ? 'not-allowed' : 'pointer',
              opacity: loadingContext ? 0.5 : 1,
            }}
          >
            {loadingContext ? 'Loading…' : (context ? 'Reload player list' : '1. Load player list')}
          </button>
          <button
            type="button"
            onClick={copyPrompt}
            disabled={!context}
            style={{
              height: 36, padding: '0 12px', borderRadius: 10,
              border: 'none', background: 'var(--team, #2563eb)',
              color: '#fff', fontWeight: 700,
              cursor: context ? 'pointer' : 'not-allowed',
              opacity: context ? 1 : 0.5,
            }}
          >
            2. Copy full prompt
          </button>
        </div>
        {fullPrompt && (
          <details>
            <summary style={{ fontSize: 11, color: 'var(--ink-3)', cursor: 'pointer' }}>
              Preview the prompt ({context.split('\n').filter(Boolean).length} players)
            </summary>
            <textarea
              value={fullPrompt}
              readOnly
              rows={10}
              onFocus={(e) => e.currentTarget.select()}
              style={{
                width: '100%', marginTop: 6, padding: 10, borderRadius: 10,
                border: '1px solid var(--line)', background: 'var(--field, var(--surface-2))',
                color: 'var(--ink)', font: '12px/1.4 var(--font-mono, monospace)',
                resize: 'vertical',
              }}
            />
          </details>
        )}
        <div style={{ height: 1, background: 'var(--line-soft)', margin: '4px 0' }} />
        <div style={{ fontSize: 11, color: 'var(--ink-3)', lineHeight: 1.4 }}>
          Paste the LLM's JSON response below. Each URL is downloaded
          server-side, size-capped, and stored as a player photo.
          Existing photos are never overwritten.
        </div>
        <textarea
          value={json}
          onChange={(e) => setJson(e.target.value)}
          placeholder={`[
  { "player_id": 123, "image_url": "https://..." },
  { "player_id": 415, "image_url": "https://..." }
]`}
          rows={8}
          style={{
            width: '100%', padding: 10, borderRadius: 10,
            border: '1px solid var(--line)', background: 'var(--field, var(--surface-2))',
            color: 'var(--ink)', font: '13px/1.4 var(--font-mono, monospace)',
            resize: 'vertical',
          }}
        />
        <button
          type="button"
          onClick={importPhotos}
          disabled={importing || !json.trim()}
          style={{
            height: 38, padding: '0 12px', borderRadius: 10,
            border: 'none', background: 'var(--team, #2563eb)',
            color: '#fff', fontWeight: 700,
            cursor: importing ? 'not-allowed' : 'pointer',
            opacity: importing || !json.trim() ? 0.5 : 1,
          }}
        >
          {importing ? 'Importing…' : '3. Import photos'}
        </button>
        {result && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
            <div style={{ color: 'var(--pos)' }}>Imported: {result.imported.length}</div>
            <div style={{ color: 'var(--ink-3)' }}>Kept existing: {result.skipped_existing.length}</div>
            {result.failed.length > 0 && (
              <details style={{ color: 'var(--neg)' }}>
                <summary>Failed: {result.failed.length}</summary>
                <ul style={{ marginTop: 6, paddingLeft: 18, color: 'var(--ink-3)' }}>
                  {result.failed.slice(0, 30).map((f, i) => (
                    <li key={i}>#{f.player_id} — {f.reason}</li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

async function downsizeToWebp(file: File, maxDim: number): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('could not decode image'));
      el.src = url;
    });
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas 2d unavailable');
    ctx.drawImage(img, 0, 0, w, h);
    const dataUrl = canvas.toDataURL('image/webp', 0.82);
    if (!dataUrl.startsWith('data:image/webp')) {
      return canvas.toDataURL('image/jpeg', 0.82);
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(url);
  }
}
