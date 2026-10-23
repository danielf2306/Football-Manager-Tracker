import * as React from 'react';
import { Pencil, Upload } from 'lucide-react';
import { useFetch } from '../hooks/useFetch';
import '../styles/home.css';

/* ──────────────────────────────────────────────────────────────────────────
   HeaderTools — the Broadcast desktop title-bar tools: the in-game plugin's
   status chip (opens the plugin screen; the badge counts batches waiting on
   the user), "Add manually" and "Upload screenshots". Mobile keeps the FABs.
   ────────────────────────────────────────────────────────────────────── */

const ONLINE_MS = 15 * 60 * 1000;

export function HeaderTools({
  saveId,
  onOpenPlugin,
  onAddManually,
  onUpload,
}: {
  saveId: number;
  onOpenPlugin?: () => void;
  onAddManually?: () => void;
  onUpload?: () => void;
}) {
  const { data } = useFetch<{ plugin: { at: string } | null; attention: unknown[] }>(
    onOpenPlugin ? `/api/plugin/activity?limit=1&saveId=${saveId}` : null,
  );
  const seen = data?.plugin?.at ? Date.parse(data.plugin.at.replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(data.plugin.at) ? '' : 'Z')) : NaN;
  const online = Number.isFinite(seen) && Date.now() - seen < ONLINE_MS;
  const waiting = data?.attention?.length ?? 0;
  return (
    <>
      {onOpenPlugin && data?.plugin && (
        <button type="button" onClick={onOpenPlugin} className="hdr-tool hdr-plugin" aria-label={`FM plugin ${online ? 'online' : 'offline'}${waiting ? ` · ${waiting} waiting` : ''}`}>
          <span className={'dot' + (online ? ' on' : '')} aria-hidden />
          <span className="txt"><b>FM plugin</b><span>{online ? 'Online' : 'Offline'}</span></span>
          {waiting > 0 && <span className="badge">{waiting}</span>}
        </button>
      )}
      {onAddManually && (
        <button type="button" onClick={onAddManually} className="hdr-tool">
          <Pencil size={15} strokeWidth={2} aria-hidden />
          Add manually
        </button>
      )}
      {onUpload && (
        <button type="button" onClick={onUpload} className="hdr-tool pri">
          <Upload size={15} strokeWidth={2.2} aria-hidden />
          Upload screenshots
        </button>
      )}
    </>
  );
}
