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
import { useToast } from '../hooks/ToastProvider';
import type { Save } from '../types/api';

/* ──────────────────────────────────────────────────────────────────────────
   DriveSyncSheet — V10's Google Drive sync (#20).

   The server owns the OAuth token (single-user app). UI here lets the
   user:
     • Connect / disconnect Google Drive
     • Push each save up to Drive (creates or updates a JSON file inside
       the "FM Stats Tracker" folder)
     • Pull a save back down from Drive (creates a new save locally)

   The OAuth dance opens in a new window — the server's /callback page
   self-closes when it succeeds, and we re-fetch /api/drive/status when
   the popup vanishes so the UI updates without a manual refresh.
   ────────────────────────────────────────────────────────────────────── */

type DriveStatus = {
  configured: boolean;
  connected: boolean;
  redirectUri: string | null;
};

type DriveFile = {
  id: string;
  name: string;
  modifiedTime?: string;
  size?: string;
};

export type DriveSyncSheetProps = {
  open: boolean;
  saves: Save[];
  onClose: () => void;
  onImported?: (saveId: number) => void;
};

export function DriveSyncSheet({
  open,
  saves,
  onClose,
  onImported,
}: DriveSyncSheetProps) {
  const { data: status, refetch: refetchStatus } = useFetch<DriveStatus>(
    open ? '/api/drive/status' : null,
  );
  const { data: filesData, refetch: refetchFiles } = useFetch<{ files: DriveFile[] }>(
    open && status?.connected ? '/api/drive/files' : null,
  );
  const [working, setWorking] = React.useState(false);
  const { showToast } = useToast();

  const handleConnect = async () => {
    try {
      const res = await fetch('/api/drive/auth/url');
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || `HTTP ${res.status}`);
      }
      const json = (await res.json()) as { url: string };
      const popup = window.open(json.url, 'drive-auth', 'width=520,height=640');
      if (!popup) {
        showToast({ tone: 'error', message: 'Allow pop-ups to connect Drive' });
        return;
      }
      // Poll the popup — Google's redirect closes the window, so we know
      // we're done when the handle becomes inaccessible (cross-origin or
      // null). 2-min cap so we don't leak the interval if the user wanders
      // off mid-flow.
      const start = Date.now();
      const iv = window.setInterval(() => {
        if (popup.closed || Date.now() - start > 120_000) {
          window.clearInterval(iv);
          void refetchStatus();
        }
      }, 1000);
    } catch (e: any) {
      showToast({ tone: 'error', message: e.message || 'Connect failed' });
    }
  };

  const handleDisconnect = async () => {
    try {
      const res = await fetch('/api/drive/disconnect', { method: 'POST' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      refetchStatus();
      refetchFiles();
      showToast({ tone: 'success', message: 'Disconnected from Drive' });
    } catch (e: any) {
      showToast({ tone: 'error', message: e.message || 'Disconnect failed' });
    }
  };

  const handlePush = async (save: Save) => {
    if (working) return;
    setWorking(true);
    try {
      const res = await fetch(`/api/saves/${save.id}/drive/push`, {
        method: 'POST',
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || `HTTP ${res.status}`);
      }
      refetchFiles();
      showToast({
        tone: 'success',
        message: `Pushed "${save.team_name ?? save.name}" to Drive`,
      });
    } catch (e: any) {
      showToast({ tone: 'error', message: e.message || 'Push failed' });
    } finally {
      setWorking(false);
    }
  };

  const handlePull = async (file: DriveFile) => {
    if (working) return;
    setWorking(true);
    try {
      const res = await fetch(`/api/drive/pull/${file.id}`, { method: 'POST' });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || `HTTP ${res.status}`);
      }
      const json = (await res.json()) as { saveId?: number };
      showToast({ tone: 'success', message: 'Imported from Drive' });
      if (json.saveId != null) onImported?.(json.saveId);
    } catch (e: any) {
      showToast({ tone: 'error', message: e.message || 'Pull failed' });
    } finally {
      setWorking(false);
    }
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      desktopWidth={480}
      ariaLabel="Google Drive sync"
      header={
        <>
          <div className="min-w-0">
            <SheetTitle>Google Drive sync</SheetTitle>
            <SheetDescription>
              Push your saves to Drive and pull them back on a new machine
            </SheetDescription>
          </div>
          <SheetCloseButton>✕</SheetCloseButton>
        </>
      }
    >
      <div className="p-4 space-y-4">
        {/* Status */}
        <KpiTile>
          {status === undefined ? (
            <p className="text-xs text-gray-500 text-center py-2">Checking…</p>
          ) : !status.configured ? (
            <>
              <p className="text-sm text-rose-300 font-bold">
                Drive sync is not configured
              </p>
              <p className="text-[11px] text-gray-400 mt-1">
                Set <code className="text-amber-300">GOOGLE_CLIENT_ID</code> and{' '}
                <code className="text-amber-300">GOOGLE_CLIENT_SECRET</code> on
                the server, then add{' '}
                <code className="text-amber-300 break-all">
                  {`${typeof window !== 'undefined' ? window.location.origin : ''}/api/drive/auth/callback`}
                </code>{' '}
                as an Authorized redirect URI in the Google Cloud OAuth
                consent screen.
              </p>
            </>
          ) : status.connected ? (
            <>
              <div className="flex items-center justify-between">
                <p className="text-sm text-emerald-300 font-bold">
                  ● Connected
                </p>
                <button
                  type="button"
                  onClick={handleDisconnect}
                  className="text-[11px] uppercase tracking-widest font-semibold text-gray-400 hover:text-rose-400"
                >
                  Disconnect
                </button>
              </div>
              <p className="text-[11px] text-gray-500 mt-1">
                Saves are pushed to a folder named "FM Stats Tracker" in your
                Drive.
              </p>
            </>
          ) : (
            <>
              <p className="text-sm text-white font-bold">Connect Google Drive</p>
              <p className="text-[11px] text-gray-500 mt-1">
                Authorise once — V10 keeps a single OAuth token on the server.
              </p>
              <button
                type="button"
                onClick={handleConnect}
                className="mt-3 w-full px-3 py-2.5 rounded-md team-bg text-sm text-white font-semibold"
              >
                Connect Drive →
              </button>
            </>
          )}
        </KpiTile>

        {status?.connected && (
          <>
            {/* Push saves */}
            <section>
              <LabelTiny className="mb-2">Push to Drive</LabelTiny>
              {saves.length === 0 ? (
                <KpiTile>
                  <p className="text-xs text-gray-500 text-center py-3">
                    No saves yet.
                  </p>
                </KpiTile>
              ) : (
                <KpiTile noPadding className="overflow-hidden">
                  <ul className="divide-y divide-[#1f2030]">
                    {saves.map((s) => (
                      <li
                        key={s.id}
                        className="flex items-center gap-3 px-3 py-2.5"
                      >
                        <div className="flex-1 min-w-0">
                          <p className="text-sm text-white font-semibold truncate">
                            {s.team_name ?? s.name}
                          </p>
                          <p className="text-[10px] text-gray-500 truncate">
                            {s.season_count}{' '}
                            {s.season_count === 1 ? 'season' : 'seasons'}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handlePush(s)}
                          disabled={working}
                          className="shrink-0 px-3 py-1.5 rounded-md text-xs font-bold team-bg-soft team-text team-border border disabled:opacity-50"
                        >
                          Push ↑
                        </button>
                      </li>
                    ))}
                  </ul>
                </KpiTile>
              )}
            </section>

            {/* Pull from Drive */}
            <section>
              <div className="flex items-baseline justify-between mb-2">
                <LabelTiny>Files on Drive</LabelTiny>
                <button
                  type="button"
                  onClick={() => refetchFiles()}
                  className="text-[10px] uppercase tracking-widest font-semibold text-gray-400 hover:text-white"
                >
                  Refresh ↻
                </button>
              </div>
              {!filesData ? (
                <KpiTile>
                  <p className="text-xs text-gray-500 text-center py-3">
                    Loading…
                  </p>
                </KpiTile>
              ) : filesData.files.length === 0 ? (
                <KpiTile>
                  <p className="text-xs text-gray-500 text-center py-3">
                    Nothing pushed yet. Push a save above to seed the folder.
                  </p>
                </KpiTile>
              ) : (
                <KpiTile noPadding className="overflow-hidden">
                  <ul className="divide-y divide-[#1f2030]">
                    {filesData.files.map((f) => (
                      <li
                        key={f.id}
                        className="flex items-center gap-3 px-3 py-2.5"
                      >
                        <div className="flex-1 min-w-0">
                          <p className="text-sm text-white font-semibold truncate">
                            {f.name}
                          </p>
                          <p className="text-[10px] text-gray-500 truncate">
                            {f.modifiedTime
                              ? formatDateTime(f.modifiedTime)
                              : '—'}
                            {f.size && ` · ${formatSize(Number(f.size))}`}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handlePull(f)}
                          disabled={working}
                          className="shrink-0 px-3 py-1.5 rounded-md text-xs font-bold bg-[#0a0a15] border border-[#1f2030] text-gray-300 hover:text-white disabled:opacity-50"
                        >
                          Pull ↓
                        </button>
                      </li>
                    ))}
                  </ul>
                </KpiTile>
              )}
            </section>
          </>
        )}
      </div>
    </Sheet>
  );
}

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    dateStyle: 'short',
    timeStyle: 'short',
  });
}

function formatSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
