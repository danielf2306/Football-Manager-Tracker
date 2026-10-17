import * as React from 'react';
import { Sheet, SheetTitle, SheetDescription } from '@/src/components/ui/Sheet';
import { usePushCenter, type PushHistoryItem, type PushSeverity } from '../hooks/PushCenter';
import { LabelTiny } from '@/src/components/ui/LabelTiny';

interface Props {
  open: boolean;
  onClose: () => void;
}

type Tab = PushSeverity;

export function PushHistorySheet({ open, onClose }: Props) {
  const { items, loading, clearAll } = usePushCenter();
  const [tab, setTab] = React.useState<Tab>('critical');
  const [confirmingClear, setConfirmingClear] = React.useState(false);

  // Two-step confirm keeps a stray tap from wiping the whole feed. First
  // tap arms the button ("Tap again to clear"); a second tap fires the
  // clear. Auto-disarms after a few seconds so a walked-away user isn't
  // one accidental tap from losing history.
  React.useEffect(() => {
    if (!confirmingClear) return;
    const t = window.setTimeout(() => setConfirmingClear(false), 3500);
    return () => window.clearTimeout(t);
  }, [confirmingClear]);
  React.useEffect(() => {
    if (!open) setConfirmingClear(false);
  }, [open]);

  // A resolved sticky row (missing_opponent_formation whose match now has
  // a formation filled in) drops out of both feeds entirely — the user's
  // fix is the acknowledgement; leaving a "✓ Resolved" row behind reads
  // as "the notification stayed". Non-sticky rows never resolve, so they
  // remain regardless.
  const visible = React.useMemo(
    () => items.filter((it) => !(it.sticky && it.resolvedAt)),
    [items],
  );
  const critical = React.useMemo(
    () => visible.filter((it) => it.severity === 'critical'),
    [visible],
  );
  const regular = React.useMemo(
    () => visible.filter((it) => it.severity !== 'critical'),
    [visible],
  );

  // If the tab the user last picked is empty but the other one has rows,
  // start on the tab that has something to show. Re-checks when data
  // arrives so a sheet opened before the fetch resolves still switches.
  const hasAutoSwitched = React.useRef(false);
  React.useEffect(() => {
    if (!open) {
      hasAutoSwitched.current = false;
      return;
    }
    if (hasAutoSwitched.current) return;
    if (tab === 'critical' && critical.length === 0 && regular.length > 0) {
      setTab('regular');
      hasAutoSwitched.current = true;
    }
  }, [open, tab, critical.length, regular.length]);

  const list = tab === 'critical' ? critical : regular;
  // "Clear" only offers to nuke non-sticky rows; sticky rows (action items
  // like missing_opponent_formation) hide their own resolution and shouldn't
  // count toward the button's live/dead state. If nothing non-sticky is
  // showing across both tabs, we hide the button entirely.
  const clearableCount = critical.length + regular.length;

  const handleClearClick = () => {
    if (!confirmingClear) {
      setConfirmingClear(true);
      return;
    }
    void clearAll();
    setConfirmingClear(false);
  };

  const header = (
    <div>
      <div className="flex items-start justify-between gap-2">
        <div className="flex-1 min-w-0">
          <SheetTitle>Notifications</SheetTitle>
          <SheetDescription>Your recent match, player, and club alerts.</SheetDescription>
        </div>
        {clearableCount > 0 && (
          <button
            type="button"
            onClick={handleClearClick}
            className="text-[11px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-md transition-colors flex-shrink-0"
            style={{
              background: confirmingClear
                ? 'color-mix(in srgb, var(--neg, #ef4444) 18%, transparent)'
                : 'var(--surface-2, var(--surface))',
              color: confirmingClear ? 'var(--neg, #ef4444)' : 'var(--ink-2)',
              border: confirmingClear
                ? '1px solid var(--neg, #ef4444)'
                : '1px solid var(--line-soft)',
              cursor: 'pointer',
            }}
          >
            {confirmingClear ? 'Tap to confirm' : 'Clear'}
          </button>
        )}
      </div>
      <div className="mt-3 flex gap-1 p-1 rounded-lg" style={{
        background: 'var(--surface-2, var(--surface))',
        border: '1px solid var(--line-soft)',
      }}>
        <TabButton
          active={tab === 'critical'}
          onClick={() => setTab('critical')}
          label="Critical"
          count={critical.length}
          tint="var(--neg, #ef4444)"
        />
        <TabButton
          active={tab === 'regular'}
          onClick={() => setTab('regular')}
          label="All updates"
          count={regular.length}
          tint="var(--team, #2563eb)"
        />
      </div>
    </div>
  );

  return (
    <Sheet open={open} onClose={onClose} header={header} ariaLabel="Notifications">
      <div className="pt-3">
        {loading && items.length === 0 ? (
          <p className="text-[12px] text-[color:var(--ink-3)]">Loading…</p>
        ) : list.length === 0 ? (
          <EmptyState tab={tab} />
        ) : (
          <ul className="space-y-2">
            {list.map((it) => (
              <li key={it.id}>
                <PushRow item={it} onNavigate={onClose} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </Sheet>
  );
}

function TabButton({
  active, onClick, label, count, tint,
}: {
  active: boolean; onClick: () => void; label: string; count: number; tint: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex-1 rounded-md px-3 py-1.5 text-[12px] font-semibold transition-colors flex items-center justify-center gap-1.5"
      style={{
        background: active
          ? `color-mix(in srgb, ${tint} 18%, var(--surface))`
          : 'transparent',
        color: active ? tint : 'var(--ink-2)',
        border: active ? `1px solid ${tint}` : '1px solid transparent',
      }}
    >
      <span>{label}</span>
      <span
        className="text-[10px] font-bold px-1.5 rounded-full"
        style={{
          background: active ? tint : 'var(--line)',
          color: active ? '#fff' : 'var(--ink-3)',
          minWidth: 18,
          textAlign: 'center',
        }}
      >
        {count}
      </span>
    </button>
  );
}

function PushRow({ item, onNavigate }: { item: PushHistoryItem; onNavigate: () => void }) {
  const tint = item.teamColor && /^#[0-9a-fA-F]{6}$/.test(item.teamColor)
    ? item.teamColor
    : 'var(--team, #2563eb)';
  const isCritical = item.severity === 'critical';

  // Extract deep-link target from the FCM data payload. Every server-side
  // trigger encodes something navigable — a matchId, a playerName, a
  // seasonId — into `data`. AppV2's fm-push-tap listener resolves the
  // target and falls back to the active save when the payload has no
  // explicit saveId, so a row is clickable whenever it carries any one of
  // those fields.
  const data = (item.data && typeof item.data === 'object')
    ? item.data as Record<string, unknown>
    : null;
  const matchId = Number(data?.matchId);
  const seasonId = Number(data?.seasonId);
  const saveId = Number(data?.saveId);
  const inboxId = Number(data?.inboxId);
  const playerName = typeof data?.playerName === 'string' && data.playerName.trim().length > 0
    ? data.playerName.trim()
    : null;
  const canNavigate =
    (Number.isFinite(matchId) && matchId > 0)
    || (Number.isFinite(seasonId) && seasonId > 0)
    || !!playerName
    // Save-only categories (stale_data_reminder, save_anniversary)
    // still deserve a tap target — dropping the user on the save home is
    // more useful than a dead row.
    || (Number.isFinite(saveId) && saveId > 0)
    // A plugin batch waiting on the user opens the plugin sheet.
    || (Number.isFinite(inboxId) && inboxId > 0);

  const handleClick = () => {
    if (!canNavigate) return;
    const payload: Record<string, string> = {};
    if (Number.isFinite(matchId) && matchId > 0) payload.matchId = String(matchId);
    if (Number.isFinite(seasonId) && seasonId > 0) payload.seasonId = String(seasonId);
    if (Number.isFinite(saveId) && saveId > 0) payload.saveId = String(saveId);
    if (playerName) payload.playerName = playerName;
    if (Number.isFinite(inboxId) && inboxId > 0) payload.inboxId = String(inboxId);
    // Category is what tells AppV2 whether a season-scoped push should
    // land on Matches (default), Records (streaks, trophies, club
    // records) or Stats (club-goal milestones). The native tap path
    // already stamps `pushCategory` into the FCM data field (see
    // src/push.ts fcmSend), so match that key here for parity between
    // the in-app row tap and the tray tap.
    if (item.category) payload.pushCategory = item.category;
    try {
      window.dispatchEvent(new CustomEvent('fm-push-tap', {
        detail: { data: payload, at: Date.now() },
      }));
    } catch { /* SSR — nothing to do */ }
    onNavigate();
  };

  return (
    <div
      className="rounded-lg p-3 relative overflow-hidden"
      role={canNavigate ? 'button' : undefined}
      tabIndex={canNavigate ? 0 : undefined}
      onClick={canNavigate ? handleClick : undefined}
      onKeyDown={canNavigate ? (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleClick(); }
      } : undefined}
      style={{
        background: 'var(--surface-2, var(--surface))',
        border: '1px solid var(--line-soft)',
        cursor: canNavigate ? 'pointer' : 'default',
      }}
    >
      {/* Team-colour edge stripe on the left; matches the phone's Edge
          Lighting effect so the two feel like one system. */}
      <span
        aria-hidden
        className="absolute left-0 top-0 bottom-0"
        style={{ width: 3, background: tint }}
      />
      <div className="pl-2">
        <div className="flex items-start gap-2">
          <p className="text-[13px] font-semibold text-[color:var(--ink)] leading-snug flex-1">
            {item.title}
          </p>
          {item.sticky && !item.resolvedAt ? (
            <span
              className="mt-0.5 text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded"
              style={{
                background: 'color-mix(in srgb, var(--neg, #ef4444) 18%, transparent)',
                color: 'var(--neg, #ef4444)',
                border: '1px solid color-mix(in srgb, var(--neg, #ef4444) 45%, transparent)',
              }}
            >
              Action
            </span>
          ) : !item.seenAt && (
            <span
              className="mt-1 rounded-full"
              style={{
                width: 7, height: 7, background: tint,
                boxShadow: `0 0 0 2px color-mix(in srgb, ${tint} 20%, transparent)`,
              }}
            />
          )}
        </div>
        {item.body && (
          <p className="text-[12px] text-[color:var(--ink-2)] mt-0.5 leading-snug">
            {item.body}
          </p>
        )}
        <div className="flex items-center gap-2 mt-1.5">
          <LabelTiny style={{ color: isCritical ? 'var(--neg, #ef4444)' : tint }}>
            {formatCategory(item.category)}
          </LabelTiny>
          <span className="text-[10px] text-[color:var(--ink-3)]">·</span>
          <span className="text-[10px] text-[color:var(--ink-3)]">
            {formatWhen(item.sentAt)}
          </span>
          {item.sticky && item.resolvedAt && (
            <>
              <span className="text-[10px] text-[color:var(--ink-3)]">·</span>
              <span className="text-[10px] text-[color:var(--pos, #10b981)] font-semibold">✓ Resolved</span>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function EmptyState({ tab }: { tab: Tab }) {
  return (
    <div className="text-center py-8">
      <p className="text-[13px] text-[color:var(--ink-2)] font-semibold">
        {tab === 'critical' ? 'No critical alerts yet' : 'No updates yet'}
      </p>
      <p className="text-[11px] text-[color:var(--ink-3)] mt-1 max-w-[280px] mx-auto">
        {tab === 'critical'
          ? 'Player milestones, hat-tricks and history-catching moments will land here.'
          : 'Trophies, streaks, records and match analyses will land here.'}
      </p>
    </div>
  );
}

function formatCategory(key: string): string {
  return key.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatWhen(iso: string): string {
  const d = new Date(iso.includes('T') ? iso : iso.replace(' ', 'T') + 'Z');
  const now = new Date();
  const diffMs = now.getTime() - d.getTime();
  const min = Math.floor(diffMs / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const day = Math.floor(hr / 24);
  if (day < 7) return `${day}d ago`;
  return d.toLocaleDateString();
}
