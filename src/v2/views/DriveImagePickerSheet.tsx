import * as React from 'react';
import {
  Sheet,
  SheetTitle,
  SheetDescription,
  SheetCloseButton,
} from '@/src/components/ui/Sheet';
import { KpiTile } from '@/src/components/ui/KpiTile';
import { useFetch } from '../hooks/useFetch';
import { useToast } from '../hooks/ToastProvider';

/* ──────────────────────────────────────────────────────────────────────────
   DriveImagePickerSheet — opens from UploadStatsSheet's "Pick from Drive"
   button. Lists the user's recent Drive images (drive.readonly scope),
   lets them tap to pick one or more, then hands the chosen data URLs
   back to the caller so they slot into the same OCR pipeline that local
   images go through.
   ────────────────────────────────────────────────────────────────────── */

type DriveStatus = {
  configured: boolean;
  connected: boolean;
  redirectUri: string | null;
};

type DriveImage = {
  id: string;
  name: string;
  mimeType?: string;
  modifiedTime?: string;
  thumbnailLink?: string | null;
  iconLink?: string | null;
};

export type PickedDriveImage = {
  id: string;
  name: string;
  dataUrl: string;
};

export type DriveImagePickerSheetProps = {
  open: boolean;
  /** Soft cap so we don't pull more than the upload pipeline accepts. */
  maxPick?: number;
  onClose: () => void;
  /** Called with the resolved data URLs once the user confirms. */
  onPicked: (images: PickedDriveImage[]) => void;
};

export function DriveImagePickerSheet({
  open,
  maxPick = 20,
  onClose,
  onPicked,
}: DriveImagePickerSheetProps) {
  const { data: status, refetch: refetchStatus } = useFetch<DriveStatus>(
    open ? '/api/drive/status' : null,
  );
  const { data: images, refetch: refetchImages } = useFetch<{
    files: DriveImage[];
  }>(open && status?.connected ? '/api/drive/images?pageSize=40' : null);

  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [confirming, setConfirming] = React.useState(false);
  const { showToast } = useToast();

  // Reset the selection whenever the picker re-opens so each upload starts
  // from a clean slate.
  React.useEffect(() => {
    if (!open) {
      setSelected(new Set());
      setConfirming(false);
    }
  }, [open]);

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else {
        if (next.size >= maxPick) {
          showToast({ tone: 'warning', message: `Pick up to ${maxPick} images` });
          return prev;
        }
        next.add(id);
      }
      return next;
    });
  };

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

  const handleConfirm = async () => {
    if (confirming || selected.size === 0) return;
    setConfirming(true);
    try {
      // Download the picked files in parallel — server returns dataUrls so
      // the caller can drop them straight into the upload payload.
      const picked = await Promise.all(
        Array.from(selected).map(async (id) => {
          const res = await fetch(`/api/drive/image/${encodeURIComponent(id as string)}`);
          if (!res.ok) {
            const j = await res.json().catch(() => ({}));
            throw new Error(j.error || `HTTP ${res.status}`);
          }
          return (await res.json()) as PickedDriveImage;
        }),
      );
      onPicked(picked);
      onClose();
    } catch (e: any) {
      showToast({ tone: 'error', message: e.message || 'Pick failed' });
      setConfirming(false);
    }
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      desktopWidth={480}
      ariaLabel="Pick screenshots from Drive"
      header={
        <>
          <div className="min-w-0">
            <SheetTitle>Drive screenshots</SheetTitle>
            <SheetDescription>
              {status?.connected
                ? `${selected.size} selected · ${images?.files?.length ?? 0} on Drive`
                : 'Connect Drive to pick FM screenshots'}
            </SheetDescription>
          </div>
          <SheetCloseButton>✕</SheetCloseButton>
        </>
      }
      footer={
        status?.connected ? (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={confirming}
              className="flex-1 px-3 py-2.5 rounded-md bg-[#0a0a15] border border-[#1f2030] text-sm text-[color:var(--ink-2)] hover:text-[color:var(--ink)] disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              disabled={selected.size === 0 || confirming}
              className="flex-1 px-3 py-2.5 rounded-md team-bg text-sm text-white font-semibold disabled:opacity-50"
            >
              {confirming
                ? 'Downloading…'
                : `Use ${selected.size || ''} ${selected.size === 1 ? 'image' : 'images'}`}
            </button>
          </div>
        ) : undefined
      }
    >
      <div className="p-4 space-y-4">
        {!status ? (
          <p className="text-center text-[11px] text-[color:var(--ink-3)] py-6">
            Checking…
          </p>
        ) : !status.configured ? (
          <KpiTile>
            <p className="text-sm text-rose-300 font-bold">
              Drive picker isn't configured
            </p>
            <p className="text-[11px] text-[color:var(--ink-2)] mt-1">
              Set <code className="text-amber-300">GOOGLE_CLIENT_ID</code> and{' '}
              <code className="text-amber-300">GOOGLE_CLIENT_SECRET</code> on
              the server, then add{' '}
              <code className="text-amber-300 break-all">
                {`${typeof window !== 'undefined' ? window.location.origin : ''}/api/drive/auth/callback`}
              </code>{' '}
              as an Authorized redirect URI in the Google Cloud OAuth consent
              screen.
            </p>
          </KpiTile>
        ) : !status.connected ? (
          <KpiTile>
            <p className="text-sm text-[color:var(--ink)] font-bold">Connect Google Drive</p>
            <p className="text-[11px] text-[color:var(--ink-3)] mt-1">
              V10 only requests <strong>read access</strong> to pull the FM
              screenshots you tap on.
            </p>
            <button
              type="button"
              onClick={handleConnect}
              className="mt-3 w-full px-3 py-2.5 rounded-md team-bg text-sm text-white font-semibold"
            >
              Connect Drive →
            </button>
          </KpiTile>
        ) : !images ? (
          <p className="text-center text-[11px] text-[color:var(--ink-3)] py-6">
            Loading images…
          </p>
        ) : images.files.length === 0 ? (
          <KpiTile className="text-center">
            <p className="text-xs text-[color:var(--ink-3)]">
              No image files found on this Drive account.
            </p>
            <button
              type="button"
              onClick={() => refetchImages()}
              className="mt-3 text-[11px] uppercase tracking-widest font-semibold text-[color:var(--ink-2)] hover:text-[color:var(--ink)]"
            >
              Refresh ↻
            </button>
          </KpiTile>
        ) : (
          <div className="grid grid-cols-3 gap-2">
            {images.files.map((file) => {
              const isSel = selected.has(file.id);
              return (
                <button
                  key={file.id}
                  type="button"
                  onClick={() => toggle(file.id)}
                  className={
                    'relative aspect-square rounded-md overflow-hidden border-2 transition-colors ' +
                    (isSel
                      ? 'team-border'
                      : 'border-[#1f2030] hover:border-[#2a2a3a]')
                  }
                >
                  {file.thumbnailLink ? (
                    <img
                      src={file.thumbnailLink}
                      alt={file.name}
                      className="w-full h-full object-cover"
                      loading="lazy"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center bg-[#0a0a15] text-[10px] text-[color:var(--ink-3)] p-1 text-center">
                      {file.name}
                    </div>
                  )}
                  {isSel && (
                    <span className="absolute top-1 right-1 w-5 h-5 rounded-full team-bg text-white text-[10px] font-bold flex items-center justify-center">
                      ✓
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </Sheet>
  );
}
