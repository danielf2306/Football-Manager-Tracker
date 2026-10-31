import * as React from 'react';
import {
  Sheet,
  SheetTitle,
  SheetDescription,
  SheetCloseButton,
} from '@/src/components/ui/Sheet';
import { Select } from '@/src/components/ui/Select';
import { useFetch } from '../hooks/useFetch';
import { GAP_LABEL, type CoverageGap } from '@/src/matchCoverage';
import { usePreferences } from '../hooks/PreferencesProvider';
import '../styles/sheets.css';
import '../styles/home.css';

/* ──────────────────────────────────────────────────────────────────────────
   PluginSheet — the in-game plugin (FM26, FM27 …), inside the app.

   · when the plugin last called in, which version, and in which FM —
     with a warning when that FM isn't the one the save is marked for;
   · what's waiting for the user: a match whose player names need
     confirming (same choices as the screenshot upload's "Confirm names"),
     or one that failed — try again / dismiss;
   · a readable log of what arrived (GET /api/plugin/activity, summarised
     server-side by src/pluginActivity.ts).

   Owned by AppV2 so a tapped "An in-game match is waiting for you" push
   (data.inboxId) opens it from anywhere; Settings opens it too.
   ────────────────────────────────────────────────────────────────────── */

type ActivityItem = {
  id: number;
  kind: string;
  status: string;
  tone: 'ok' | 'wait' | 'bad' | 'muted';
  icon: string;
  title: string;
  detail: string;
  receivedAt: string | null;
  /** Where the send's time went (server / database / pushes / wait). */
  timing?: string | null;
  ambiguousNames?: Record<string, string[]>;
  canRetry: boolean;
  canDismiss: boolean;
};

type Activity = {
  /** game / gameBuild: which FM it runs in ("FM27", "27.0.1") — plugin 0.9.0+. */
  plugin: { at: string; version: string | null; game?: string | null; gameBuild?: string | null } | null;
  /** The plugin's FM doesn't match the version this save is marked for. */
  warning?: string | null;
  attention: ActivityItem[];
  items: ActivityItem[];
};

const TONE_COLOR: Record<ActivityItem['tone'], string> = {
  ok: 'var(--pos)',
  wait: 'var(--gold)',
  bad: 'var(--neg)',
  muted: 'var(--ink-4)',
};

/** DB timestamps come back as "2026-10-17 15:00:00" (UTC) or ISO. */
function toDate(ts: string | null): Date | null {
  if (!ts) return null;
  const d = new Date(/[TZ]/.test(ts) ? ts : `${ts.replace(' ', 'T')}Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function timeAgo(ts: string | null, now = Date.now()): string {
  const d = toDate(ts);
  if (!d) return '';
  const s = Math.max(0, Math.round((now - d.getTime()) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86_400) return `${Math.round(s / 3600)} h ago`;
  const days = Math.round(s / 86_400);
  return days === 1 ? 'yesterday' : `${days} days ago`;
}

export function PluginSheet({
  open,
  onClose,
  saveId,
}: {
  open: boolean;
  onClose: () => void;
  /** Keeps the active save's rows (plus save-less ones). */
  saveId: number | null;
}) {
  const url = open ? `/api/plugin/activity${saveId ? `?saveId=${saveId}` : ''}` : null;
  const { data, loading, error, refetch } = useFetch<Activity>(url);

  const onChanged = React.useCallback((imported: boolean) => {
    refetch();
    if (imported) {
      try { window.dispatchEvent(new CustomEvent('fm-match-updated', { detail: { source: 'plugin-sheet' } })); } catch { /* SSR */ }
    }
  }, [refetch]);

  const seen = data?.plugin ?? null;
  const seenDate = toDate(seen?.at ?? null);
  const recent = seenDate ? Date.now() - seenDate.getTime() < 15 * 60_000 : false;
  // "Plugin v0.9.0 · FM27 27.0.1" — older plugins don't say which FM.
  const versionLine = seen
    ? [seen.version ? `Plugin v${seen.version}` : 'Plugin version unknown', seen.game ? [seen.game, seen.gameBuild].filter(Boolean).join(' ') : null]
        .filter(Boolean).join(' · ')
    : '';
  const { legacy } = usePreferences();
  const covUrl = open && saveId != null && !legacy ? `/api/saves/${saveId}/fm-coverage` : null;
  const { data: cov } = useFetch<Coverage>(covUrl);

  return (
    <Sheet
      open={open}
      onClose={onClose}
      desktopWidth={520}
      ariaLabel="In-game plugin"
      header={
        <>
          <div className="bc-head">
            <div className="min-w-0">
              <SheetTitle className="bc-title">In-game plugin</SheetTitle>
              <SheetDescription className="bc-desc">{seen?.game ?? 'Football Manager'} · FMTrackerBridge</SheetDescription>
            </div>
          </div>
          <SheetCloseButton><span className="bc-x" aria-hidden>✕</span></SheetCloseButton>
        </>
      }
    >
      <div className="bcast">
        {error && <div className="note err"><span className="i">✕</span><span>{error}</span></div>}
        {data?.warning && <div className="note amber"><span className="i">⚠</span><span style={{ whiteSpace: 'pre-line' }}>{data.warning}</span></div>}

        {!legacy ? (
          <div className={'pl-status' + (recent ? ' on' : '')}>
            <div className="pl-top">
              <span className="pl-dot" aria-hidden />
              <div className="min-w-0">
                <div className="pl-t">
                  {seen ? `${recent ? 'Online' : 'Offline'} · ${timeAgo(seen.at)}` : loading ? 'Loading…' : 'Not connected yet'}
                </div>
                <div className="pl-s">
                  {seen
                    ? `${versionLine} · calls in when the game loads a save and whenever it sends something`
                    : "Install the DLL, set the server URL and token in its config, then load a save in FM."}
                </div>
              </div>
            </div>
            <div className="pl-tiles">
              <div><span>Version</span><b>{seen?.version ?? '—'}</b></div>
              <div><span>This season</span><b className="pos">{cov?.season ? `${cov.complete}/${cov.total}` : '—'}</b></div>
              <div><span>Needs you</span><b className={data && data.attention.length > 0 ? 'gold' : ''}>{data?.attention.length ?? 0}</b></div>
            </div>
          </div>
        ) : (
        <div className="panel">
          <div className="ph">
            <span className="pn" aria-hidden>●</span>
            <span className="pt">Status</span>
          </div>
          <div className="pc">
            {seen ? (
              <div className="flex items-center gap-3">
                <span
                  aria-hidden
                  className="shrink-0 rounded-full"
                  style={{ width: 10, height: 10, background: recent ? 'var(--pos)' : 'var(--ink-4)' }}
                />
                <div className="min-w-0">
                  <div className="text-[14px] font-bold" style={{ color: 'var(--ink)' }}>
                    {recent ? 'Connected' : 'Last seen'} · {timeAgo(seen.at)}
                  </div>
                  <div className="text-[11.5px]" style={{ color: 'var(--ink-3)' }}>
                    {versionLine}
                    {' · '}calls in when the game loads a save and whenever it sends something
                  </div>
                </div>
              </div>
            ) : (
              <div className="text-[12.5px]" style={{ color: 'var(--ink-2)' }}>
                {loading ? 'Loading…' : 'The plugin hasn\'t called in yet. Install the DLL, set the server URL and token in its config, then load a save in FM.'}
              </div>
            )}
          </div>
        </div>
        )}

        {data && data.attention.length > 0 && (
          <div className="panel gold">
            <div className="ph">
              <span className="pn">!</span>
              <span className="pt">Needs you<span className="ct">{data.attention.length}</span></span>
            </div>
            <div className="pc">
              {data.attention.map((item) => (
                <React.Fragment key={item.id}>
                  <AttentionItem item={item} onChanged={onChanged} />
                </React.Fragment>
              ))}
            </div>
          </div>
        )}

        {open && saveId != null && <CoveragePanel saveId={saveId} onOpenMatch={onClose} />}

        <div className="panel">
          <div className="ph">
            <span className="pn" aria-hidden>≡</span>
            <span className="pt">What arrived<span className="ct">{data?.items.length ?? 0}</span></span>
          </div>
          {data && data.items.length === 0 ? (
            <div className="pc">
              <div className="text-[12.5px]" style={{ color: 'var(--ink-3)' }}>
                Nothing yet. After your next match, open the Full-Time Report in FM — the match is sent with its ratings.
              </div>
            </div>
          ) : (
            <div>
              {(data?.items ?? []).map((item) => (
                <div
                  key={item.id}
                  className="flex items-start gap-3"
                  style={{ padding: '10px 13px', borderTop: '1px solid var(--line-soft)' }}
                >
                  <span aria-hidden className="text-[18px] leading-none mt-0.5">{item.icon}</span>
                  <div className="flex-1 min-w-0">
                    <div className="text-[13px] font-bold truncate" style={{ color: 'var(--ink)' }}>{item.title}</div>
                    <div className="text-[11.5px]" style={{ color: 'var(--ink-3)' }}>{item.detail}</div>
                    {item.timing && (
                      <div className="text-[10.5px] fmx-num" style={{ color: 'var(--ink-4)', marginTop: 1 }}>{item.timing}</div>
                    )}
                  </div>
                  <div className="shrink-0 flex flex-col items-end gap-1">
                    <span className="text-[10.5px]" style={{ color: 'var(--ink-4)' }}>{timeAgo(item.receivedAt)}</span>
                    <span aria-label={item.status} title={item.status} className="rounded-full" style={{ width: 8, height: 8, background: TONE_COLOR[item.tone] }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </Sheet>
  );
}

type Coverage = {
  season: { id: number; name: string } | null;
  total: number;
  complete: number;
  matches: Array<{
    id: number; date: string | null; opponent: string; competition: string; venue: string;
    goalsFor: number; goalsAgainst: number; gaps: CoverageGap[]; screens: string[];
  }>;
};

type SaveCoverage = {
  activeSeasonId: number | null;
  seasons: Array<Coverage & { teamName: string | null }>;
};

/** Every season of the save with matches still missing in-game data — a
 *  chip per season (how many matches are missing), and the chosen season's
 *  matches, each with the FM screens to open for it (press the dump key on
 *  each). Tapping a match opens it in the app. */
function CoveragePanel({ saveId, onOpenMatch }: { saveId: number; onOpenMatch: () => void }) {
  const { data } = useFetch<SaveCoverage>(`/api/saves/${saveId}/fm-coverage?season=all`);
  const [showAll, setShowAll] = React.useState(false);
  const [picked, setPicked] = React.useState<number | null>(null);
  const { legacy } = usePreferences();
  const seasons = (data?.seasons ?? []).filter((s) => s.season && s.total > 0);
  if (seasons.length === 0) return null;
  // Start on the active season, or the newest one still missing something.
  const fallback = seasons.find((s) => s.season!.id === data!.activeSeasonId && s.matches.length > 0)
    ?? seasons.find((s) => s.matches.length > 0)
    ?? seasons.find((s) => s.season!.id === data!.activeSeasonId)
    ?? seasons[0];
  const cur = seasons.find((s) => s.season!.id === picked) ?? fallback;
  const missing = seasons.reduce((n, s) => n + s.matches.length, 0);
  const gapSeasons = seasons.filter((s) => s.matches.length > 0).length;
  const currentClub = seasons.find((s) => s.season!.id === data!.activeSeasonId)?.teamName ?? null;
  const cap = legacy ? 8 : 4;
  const list = showAll ? cur.matches : cur.matches.slice(0, cap);
  const open = (matchId: number) => {
    try {
      window.dispatchEvent(new CustomEvent('fm-push-tap', { detail: { data: { matchId: String(matchId), saveId: String(saveId) } } }));
    } catch { /* SSR */ }
    onOpenMatch();
  };
  const pick = (id: number) => { setPicked(id); setShowAll(false); };
  return (
    <div className="panel">
      <div className="ph">
        <span className="pn" aria-hidden>◐</span>
        <span className="pt">
          Missing in-game data
          <span className="ct">
            {missing === 0 ? 'all complete' : `${missing} match${missing === 1 ? '' : 'es'} · ${gapSeasons} season${gapSeasons === 1 ? '' : 's'}`}
          </span>
        </span>
      </div>
      {seasons.length > 1 && (
        <div className="chip-row" style={{ padding: '10px 13px 0' }}>
          {seasons.map((s) => (
            <button
              key={s.season!.id}
              type="button"
              className={s.season!.id === cur.season!.id ? 'chip on' : 'chip'}
              aria-pressed={s.season!.id === cur.season!.id}
              onClick={() => pick(s.season!.id)}
              title={`${s.complete}/${s.total} complete${s.teamName ? ` · ${s.teamName}` : ''}`}
            >
              {s.season!.name} · {s.matches.length === 0 ? '✓' : s.matches.length}
            </button>
          ))}
        </div>
      )}
      <div className="text-[11.5px] font-bold" style={{ color: 'var(--ink-2)', padding: '10px 13px 0' }}>
        {cur.season!.name}
        {cur.teamName && cur.teamName !== currentClub ? ` · ${cur.teamName}` : ''}
        <span style={{ color: 'var(--ink-3)', fontWeight: 600 }}> · {cur.complete}/{cur.total} complete</span>
      </div>
      {cur.matches.length === 0 ? (
        <div className="pc">
          <div className="text-[12.5px]" style={{ color: 'var(--ink-2)' }}>Every match this season has its in-game data. 🎉</div>
        </div>
      ) : (
        <div>
          {!legacy && (
            <div className="pl-prog" role="img" aria-label={`${cur.complete} of ${cur.total} complete`}>
              <i style={{ width: `${(cur.complete / cur.total) * 100}%` }} />
            </div>
          )}
          <div className="text-[11.5px]" style={{ color: 'var(--ink-3)', padding: '10px 13px 4px' }}>
            Open the match in FM (fixtures → the result), then press the dump key on each screen listed. Nothing already saved is overwritten.
            {cur.season!.id !== data!.activeSeasonId && ' An older season\'s match the app doesn\'t have yet goes to the season its date falls in.'}
          </div>
          {list.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => open(m.id)}
              className="w-full text-left flex items-start gap-3"
              style={{ padding: '10px 13px', borderTop: '1px solid var(--line-soft)', background: 'transparent', cursor: 'pointer' }}
            >
              <span className="shrink-0 text-[11px] font-semibold" style={{ width: 46, color: 'var(--ink-3)' }}>{shortDate(m.date)}</span>
              <span className="flex-1 min-w-0">
                <span className="block text-[13px] font-bold truncate" style={{ color: 'var(--ink)' }}>
                  {m.venue === 'away' ? '@ ' : 'vs '}{m.opponent} {m.goalsFor}-{m.goalsAgainst}
                </span>
                <span className="flex flex-wrap gap-1 mt-1">
                  {m.gaps.map((g) => (
                    <span key={g} className="text-[10px] font-bold rounded px-1.5 py-0.5" style={{ background: 'var(--gold-soft)', color: 'var(--gold)' }}>
                      {GAP_LABEL[g]}
                    </span>
                  ))}
                </span>
                <span className="block text-[10.5px] mt-1" style={{ color: 'var(--ink-3)' }}>
                  {!legacy && <kbd className="pl-kbd">INS</kbd>}In FM: {m.screens.join(' → ')}
                </span>
              </span>
              <span aria-hidden className="shrink-0" style={{ color: 'var(--ink-4)', fontWeight: 800 }}>›</span>
            </button>
          ))}
          {cur.matches.length > cap && (
            <button
              type="button"
              onClick={() => setShowAll((v) => !v)}
              className="w-full"
              style={{ padding: '9px 0', borderTop: '1px solid var(--line-soft)', background: 'transparent', cursor: 'pointer', fontSize: 10.5, fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--accent)' }}
            >
              {showAll ? 'Show fewer' : `Show all ${cur.matches.length}`}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function shortDate(d: string | null): string {
  if (!d) return '—';
  const x = new Date(`${d}T00:00:00Z`);
  return Number.isNaN(x.getTime()) ? d : x.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

/** "Another player": find anyone by a name he goes by — stored, full, or
 *  the one a save shows — when the suggested ones aren't him. */
function AnotherPlayer({ onPick }: { onPick: (name: string) => void }) {
  const [q, setQ] = React.useState('');
  const [hits, setHits] = React.useState<Array<{ name: string; also: string[] }>>([]);
  React.useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setHits([]); return; }
    let live = true;
    const t = setTimeout(() => {
      fetch(`/api/players/search?q=${encodeURIComponent(term)}`)
        .then((r) => r.json())
        .then((j) => { if (live) setHits(Array.isArray(j.players) ? j.players : []); })
        .catch(() => { if (live) setHits([]); });
    }, 200);
    return () => { live = false; clearTimeout(t); };
  }, [q]);
  return (
    <div className="mt-1.5">
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Another player — type a name…"
        className="field w-full"
        style={{ fontSize: 12.5 }}
      />
      {hits.length > 0 && (
        <div className="mt-1 rounded-md overflow-hidden" style={{ border: '1px solid var(--line-soft)' }}>
          {hits.map((h) => (
            <button
              key={h.name}
              type="button"
              onClick={() => { onPick(h.name); setQ(''); setHits([]); }}
              className="w-full text-left px-2.5 py-1.5 text-[12.5px]"
              style={{ color: 'var(--ink)', borderTop: '1px solid var(--line-soft)' }}
            >
              {h.name}
              {h.also.length > 0 && <span style={{ color: 'var(--ink-3)' }}> · {h.also.join(' · ')}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** A match waiting for names (choose + confirm), or one that failed. */
function AttentionItem({ item, onChanged }: { item: ActivityItem; onChanged: (imported: boolean) => void }) {
  const names = Object.keys(item.ambiguousNames ?? {});
  const [choices, setChoices] = React.useState<Record<string, string>>(() =>
    Object.fromEntries(names.map((n) => [n, item.ambiguousNames![n]?.[0] ?? ''])));
  // "Don't ask again" defaults on, as in the screenshot upload.
  const [remember, setRemember] = React.useState<Record<string, boolean>>(() =>
    Object.fromEntries(names.map((n) => [n, true])));
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);
  // A player found by search ("Another player") joins the choices.
  const [picked, setPicked] = React.useState<Record<string, string>>({});

  const post = async (path: string, body?: unknown) => {
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch(`/api/plugin/inbox/${item.id}/${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body ?? {}),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      if (json.status === 'needs_resolution') throw new Error('Still waiting on a name — check the choices again.');
      setBusy(false);
      onChanged(path === 'retry');
    } catch (e: any) {
      setErr(e.message || 'Failed');
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-2.5" style={{ paddingBottom: 4 }}>
      <div className="flex items-start gap-2.5">
        <span aria-hidden className="text-[18px] leading-none mt-0.5">{item.icon}</span>
        <div className="min-w-0">
          <div className="text-[13.5px] font-bold" style={{ color: 'var(--ink)' }}>{item.title}</div>
          <div className="text-[11.5px]" style={{ color: item.tone === 'bad' ? 'var(--neg)' : 'var(--ink-3)' }}>{item.detail}</div>
        </div>
      </div>

      {names.map((n) => (
        <div className="uin" key={n}>
          <span className="ul">The game says · {n}</span>
          <Select
            className="field w-full"
            value={choices[n] ?? ''}
            onChange={(next) => setChoices((prev) => ({ ...prev, [n]: next }))}
            options={[...new Set([...(item.ambiguousNames![n] ?? []), ...(picked[n] ? [picked[n]] : [])])].map((o) => ({ value: o, label: o }))}
          />
          <AnotherPlayer onPick={(name) => { setPicked((prev) => ({ ...prev, [n]: name })); setChoices((prev) => ({ ...prev, [n]: name })); }} />
          <label className="flex items-center gap-2 mt-1 text-[11.5px] cursor-pointer select-none" style={{ color: 'var(--ink-3)' }}>
            <input
              type="checkbox"
              checked={!!remember[n]}
              onChange={(e) => setRemember((prev) => ({ ...prev, [n]: e.target.checked }))}
              style={{ accentColor: 'var(--accent)' }}
            />
            Don't ask about "{n}" again
          </label>
        </div>
      ))}

      {err && <div className="note err"><span className="i">✕</span><span>{err}</span></div>}

      <div className="row">
        {item.canDismiss && (
          <button type="button" className="btn btn-ghost btn-sm" style={{ flex: 1 }} disabled={busy} onClick={() => post('dismiss')}>
            Dismiss
          </button>
        )}
        {item.canRetry && (
          <button
            type="button"
            className="btn btn-pri btn-sm"
            style={{ flex: 1 }}
            disabled={busy || names.some((n) => !choices[n])}
            onClick={() => post('retry', names.length ? { playerNameResolutions: choices, rememberResolutions: remember } : undefined)}
          >
            {busy ? 'Saving…' : names.length ? 'Confirm & save' : 'Try again'}
          </button>
        )}
      </div>
    </div>
  );
}
