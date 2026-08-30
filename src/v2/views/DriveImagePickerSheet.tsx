import * as React from 'react';
import {
  Sheet,
  SheetTitle,
  SheetDescription,
  SheetCloseButton,
} from '@/src/components/ui/Sheet';
import { useFetch } from '../hooks/useFetch';
import { useToast } from '../hooks/ToastProvider';
import '../styles/sheets.css';

/* ──────────────────────────────────────────────────────────────────────────
   DriveImagePickerSheet — pick FM screenshots from Google Drive (read scope),
   in the Broadcast layout: a thumbnail grid with selection checks + the
   connect / not-configured / empty states. Same props + the same Drive API.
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
  const { data: images, refetch: refetchImages } = useFetch<{ files: DriveImage[] }>(
    open && status?.connected ? '/api/drive/images?pageSize=40' : null,
  );

  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [confirming, setConfirming] = React.useState(false);
  const { showToast } = useToast();
  const pollRef = React.useRef<number | null>(null);

  React.useEffect(() => {
    if (!open) {
      setSelected(new Set());
      setConfirming(false);
      if (pollRef.current != null) {
        window.clearInterval(pollRef.current);
        pollRef.current = null;
      }
    }
    return () => {
      if (pollRef.current != null) {
        window.clearInterval(pollRef.current);
        pollRef.current = null;
      }
    };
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
      if (pollRef.current != null) window.clearInterval(pollRef.current);
      const start = Date.now();
      pollRef.current = window.setInterval(() => {
        if (popup.closed || Date.now() - start > 120_000) {
          window.clearInterval(pollRef.current!);
          pollRef.current = null;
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

  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  return (
    <Sheet
      open={open}
      onClose={onClose}
      desktopWidth={480}
      ariaLabel="Pick screenshots from Drive"
      header={
        <>
          <div className="bc-head">
            <div className="min-w-0">
              <SheetTitle className="bc-title">Drive screenshots</SheetTitle>
              <SheetDescription className="bc-desc">
                {status?.connected
                  ? `${selected.size} selected · ${images?.files?.length ?? 0} on Drive`
                  : 'Connect Drive'}
              </SheetDescription>
            </div>
          </div>
          <SheetCloseButton><span className="bc-x" aria-hidden>✕</span></SheetCloseButton>
        </>
      }
      footer={
        status?.connected ? (
          <div className="bcast" style={{ padding: 0, flexDirection: 'row', gap: 10 }}>
            <button type="button" className="btn btn-ghost" onClick={onClose} disabled={confirming} style={{ flex: 1 }}>Cancel</button>
            <button type="button" className="btn btn-pri" onClick={handleConfirm} disabled={selected.size === 0 || confirming} style={{ flex: 1.4 }}>
              {confirming ? 'Downloading…' : `Use ${selected.size || ''} ${selected.size === 1 ? 'image' : 'images'}`}
            </button>
          </div>
        ) : undefined
      }
    >
      <div className="bcast">
        {!status ? (
          <div className="hint" style={{ textAlign: 'center', padding: 18 }}>Checking…</div>
        ) : !status.configured ? (
          <div className="panel danger">
            <div className="ph"><span className="pn">!</span><span className="pt">Not configured</span></div>
            <div className="pc">
              <div className="hint" style={{ fontSize: 11, color: 'var(--ink-2)' }}>
                Set <code style={{ color: 'var(--gold)' }}>GOOGLE_CLIENT_ID</code> and{' '}
                <code style={{ color: 'var(--gold)' }}>GOOGLE_CLIENT_SECRET</code> on the server, then add{' '}
                <code style={{ color: 'var(--gold)', wordBreak: 'break-all' }}>{origin}/api/drive/auth/callback</code>{' '}
                as an Authorized redirect URI in the Google Cloud OAuth consent screen.
              </div>
            </div>
          </div>
        ) : !status.connected ? (
          <div className="panel">
            <div className="ph"><span className="pn">1</span><span className="pt">Connect Google Drive</span></div>
            <div className="pc">
              <div className="hint">V10 only requests <strong>read access</strong> to pull the FM screenshots you tap on.</div>
              <button type="button" className="btn btn-pri" onClick={handleConnect}>Connect Drive →</button>
            </div>
          </div>
        ) : !images ? (
          <div className="hint" style={{ textAlign: 'center', padding: 18 }}>Loading images…</div>
        ) : images.files.length === 0 ? (
          <div className="panel">
            <div className="pc" style={{ alignItems: 'center', textAlign: 'center' }}>
              <div className="hint">No image files found on this Drive account.</div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => refetchImages()} style={{ width: 'auto', padding: '0 16px' }}>Refresh ↻</button>
            </div>
          </div>
        ) : (
          <div className="thumbs">
            {images.files.map((file) => {
              const isSel = selected.has(file.id);
              return (
                <button
                  key={file.id}
                  type="button"
                  className="thumb"
                  onClick={() => toggle(file.id)}
                  style={isSel ? { borderColor: 'var(--accent-strong, var(--accent))', boxShadow: 'inset 0 0 0 2px var(--accent)' } : undefined}
                >
                  {file.thumbnailLink ? (
                    <img src={file.thumbnailLink} alt={file.name} loading="lazy" referrerPolicy="no-referrer" />
                  ) : (
                    <div style={{ width: '100%', height: '100%', display: 'grid', placeItems: 'center', background: 'var(--field)', fontSize: 10, color: 'var(--ink-3)', padding: 4, textAlign: 'center' }}>{file.name}</div>
                  )}
                  {isSel && (
                    <span style={{ position: 'absolute', top: 5, right: 5, width: 20, height: 20, borderRadius: '50%', background: 'var(--accent-strong, var(--accent))', color: '#fff', display: 'grid', placeItems: 'center', fontSize: 10, fontWeight: 800 }}>✓</span>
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
