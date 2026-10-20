/* ──────────────────────────────────────────────────────────────────────────
   localBackup — per-device offline backup of the full database.

   On every app open, if the last local backup on THIS device is older
   than STALE_AFTER_MS (7 days), download /api/saves/export-all in the
   background and store the whole JSON in IndexedDB. One copy per
   device, overwritten on each refresh.

   Why IndexedDB and not localStorage: the export is multi-MB; localStorage
   is capped at ~5 MB and stringifies synchronously (blocks the UI).

   Why no automatic file download: browsers refuse to save a file without a
   user click. The Settings page exposes a button that reads this IndexedDB
   copy and triggers the download when the user asks for it.
   ────────────────────────────────────────────────────────────────────── */

const DB_NAME = 'fm-local-backup';
const DB_VERSION = 1;
const STORE = 'backups';
const BACKUP_KEY = 'latest';
const STALE_AFTER_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export type LocalBackupMeta = {
  savedAt: string;
  size: number;
  deviceLabel: string;
};

type BackupRow = {
  key: string;
  payload: string; // JSON stringified
  savedAt: string;
  deviceLabel: string;
};

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then((db) => new Promise<T>((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    t.oncomplete = () => db.close();
    t.onerror = () => db.close();
  }));
}

/** Short, non-identifying label for the device the backup was taken on
 *  — browser + OS from the UA string. "Chrome · Android", "Safari · iOS",
 *  "Firefox · Windows". Just so the Settings panel can show "last backup
 *  from Chrome · Android, 2 days ago". */
function describeDevice(): string {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const browser = /Edg\//.test(ua) ? 'Edge'
    : /Chrome\//.test(ua) ? 'Chrome'
    : /Firefox\//.test(ua) ? 'Firefox'
    : /Safari\//.test(ua) ? 'Safari'
    : 'Browser';
  const os = /Android/.test(ua) ? 'Android'
    : /iPhone|iPad|iPod/.test(ua) ? 'iOS'
    : /Mac OS X/.test(ua) ? 'macOS'
    : /Windows/.test(ua) ? 'Windows'
    : /Linux/.test(ua) ? 'Linux'
    : 'Device';
  return `${browser} · ${os}`;
}

/** Read whatever's stored. null = no backup on this device yet. */
export async function readLocalBackupMeta(): Promise<LocalBackupMeta | null> {
  try {
    const row = (await tx<BackupRow | undefined>('readonly', (s) => s.get(BACKUP_KEY)));
    if (!row) return null;
    return { savedAt: row.savedAt, size: row.payload.length, deviceLabel: row.deviceLabel };
  } catch {
    return null;
  }
}

/** Read the full stored JSON string. Returns null if no backup is stored. */
export async function readLocalBackupPayload(): Promise<string | null> {
  try {
    const row = (await tx<BackupRow | undefined>('readonly', (s) => s.get(BACKUP_KEY)));
    return row?.payload ?? null;
  } catch {
    return null;
  }
}

/** Fetch /api/saves/export-all and store it in IndexedDB on this device.
 *  Overwrites any prior stored copy. Returns the meta of the new entry.
 *  Throws on network / parse error so callers can decide whether to retry. */
export async function captureLocalBackup(): Promise<LocalBackupMeta> {
  const res = await fetch('/api/saves/export-all', { credentials: 'include' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();
  // Validate it parses — otherwise we're storing junk.
  try { JSON.parse(text); } catch { throw new Error('Response was not JSON'); }
  const savedAt = new Date().toISOString();
  const deviceLabel = describeDevice();
  const row: BackupRow = { key: BACKUP_KEY, payload: text, savedAt, deviceLabel };
  await tx<IDBValidKey>('readwrite', (s) => s.put(row));
  return { savedAt, size: text.length, deviceLabel };
}

/** Call once at app start. Noop when a recent (<7d) backup already exists.
 *  Any error is swallowed — this is a best-effort background chore and
 *  must never affect app boot. */
export async function maybeAutoBackup(): Promise<LocalBackupMeta | null> {
  if (typeof indexedDB === 'undefined') return null;
  try {
    const existing = await readLocalBackupMeta();
    if (existing) {
      const age = Date.now() - new Date(existing.savedAt).getTime();
      if (age < STALE_AFTER_MS) return existing;
    }
    return await captureLocalBackup();
  } catch (err) {
    // Offline, server down, auth refused — all fine for a background chore.
    // The Settings panel's manual button is the real safety net.
    // Log to console so a developer can see failures.
    try { console.warn('[localBackup] auto-backup skipped:', (err as Error).message); } catch {}
    return null;
  }
}

/** Trigger a browser download of the stored backup as a .json file.
 *  Returns false when no local backup exists yet (caller shows an empty
 *  state and offers to run captureLocalBackup first). */
export async function downloadLocalBackup(): Promise<boolean> {
  const payload = await readLocalBackupPayload();
  if (!payload) return false;
  const meta = await readLocalBackupMeta();
  const stamp = (meta?.savedAt ?? new Date().toISOString()).slice(0, 10);
  const blob = new Blob([payload], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `fm_local_backup_${stamp}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Browser needs a tick to start the download before we revoke.
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return true;
}
