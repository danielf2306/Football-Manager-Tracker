/* ──────────────────────────────────────────────────────────────────────────
   pluginActivity — one readable line per plugin_inbox row, for the app's
   plugin screen (GET /api/plugin/activity → PluginSheet).

   The inbox stores each kind's raw payload and result; this turns them into
   "vs Hapoel Jerusalem 3-0 · Saved with ratings" so the screen never has to
   know payload shapes. Pure — tested in pluginActivity.test.ts.
   ────────────────────────────────────────────────────────────────────── */
import { describeEnrichment, type EnrichSummary } from './pluginEnrich';
import { describeTiming, type RequestTiming } from './requestTiming';
import { normalizeGameVersion, gameVersionOf } from './gameVersion';

export interface InboxRow {
  id: number;
  kind: string;
  status: string;
  payload: any;
  result: any;
  error: string | null;
  received_at: string | null;
  processed_at: string | null;
  timing?: RequestTiming | null;
}

export type ActivityTone = 'ok' | 'wait' | 'bad' | 'muted';

export interface ActivityItem {
  id: number;
  kind: string;
  status: string;
  tone: ActivityTone;
  icon: string;
  title: string;
  detail: string;
  receivedAt: string | null;
  /** "⏱ 2.4 s on the server — database 1.6 s (85 queries), …" when measured. */
  timing: string | null;
  /** needs_resolution: each name the plugin sent → the choices (first =
   *  "Create new …", then similar players already in the app). */
  ambiguousNames?: Record<string, string[]>;
  /** A matches batch that hasn't been imported can be run again. */
  canRetry: boolean;
  /** Anything not done can be set aside. */
  canDismiss: boolean;
}

const STATUS_TONE: Record<string, ActivityTone> = {
  done: 'ok', stored: 'muted', needs_resolution: 'wait', received: 'wait',
  failed: 'bad', rejected: 'bad', dismissed: 'muted',
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function matchTitle(payload: any): string {
  const m = Array.isArray(payload?.matches) ? payload.matches[0] : null;
  if (!m) return 'Match';
  const opp = m.opponent ?? m.opponent_name ?? 'opponent';
  const score = m.goals_for != null && m.goals_against != null ? ` ${m.goals_for}-${m.goals_against}` : '';
  const more = payload.matches.length > 1 ? ` (+${payload.matches.length - 1} more)` : '';
  return `vs ${opp}${score}${more}`;
}

function matchDetail(row: InboxRow): string {
  const r = row.result ?? {};
  const how = row.payload?.source === 'screen' ? 'From a match report' : row.payload?.source === 'auto' ? 'After the match'
    : row.payload?.source === 'save' ? 'From the save file'
    : row.payload?.source === 'tracker' ? 'From the in-game Tracker (sync)' : null;
  let what: string;
  if (row.status === 'done' && (row.payload?.source === 'save' || row.payload?.source === 'tracker')) {
    // A batch of the save's matches: what it completed, added and left alone.
    const enriched: EnrichSummary[] = Array.isArray(r.enriched) ? r.enriched : [];
    const completed = enriched.filter((e) => e.matchFieldsFilled.length + e.playersUpdated + e.playersAdded.length + e.fmIdsLinked
      + e.minutesAdded + e.goalsAdded + (e.oppositionGoalsAdded ?? 0) + (e.assistsAdded ?? 0) > 0).length;
    const added: any[] = Array.isArray(r.inserted) ? r.inserted : [];
    const skipped: any[] = Array.isArray(r.skipped) ? r.skipped : [];
    const parts = [`${plural(completed, 'match', 'matches')} completed`];
    const inserted = Number(r.matchesInserted) || 0;
    const addedText = added.length
      ? added.map((m) => `vs ${m.opponent}${m.score ? ` ${m.score}` : ''} (${m.date ?? '?'})`).join(', ')
      : plural(inserted, 'match', 'matches');
    if (inserted > 0) parts.push(`added ${addedText}`);
    if (skipped.length > 0) parts.push(`left alone ${skipped.map((m) => `vs ${m.opponent} (${m.date ?? '?'}): ${m.reason}`).join('; ')}`);
    what = parts.join(' · ');
  } else if (row.status === 'needs_resolution') {
    const n = Object.keys(r.ambiguousNames ?? {}).length;
    what = `Waiting — confirm ${plural(n, 'player name')} to save it`;
  } else if (row.status === 'done') {
    const inserted = Number(r.matchesInserted) || 0;
    const enriched: EnrichSummary[] = Array.isArray(r.enriched) ? r.enriched : [];
    const rated = (row.payload?.matches?.[0]?.players ?? []).some((pl: any) => Number(pl?.rating) > 0);
    what = inserted > 0
      ? (rated ? 'Saved with ratings' : 'Saved — no ratings (the Full-Time Report wasn\'t opened)')
      : enriched.length > 0
        ? `Completed the match the app had — ${describeEnrichment(enriched[0])}`
        : 'Already in the app';
  } else {
    what = row.error || row.status;
  }
  return how ? `${how} · ${what}` : what;
}

export function summarizeInboxItem(row: InboxRow): ActivityItem {
  const r = row.result ?? {};
  const p = row.payload ?? {};
  let icon = '📦';
  let title = row.kind;
  let detail = row.error || row.status;
  switch (row.kind) {
    case 'matches':
      icon = '⚽'; title = matchTitle(p); detail = matchDetail(row);
      break;
    case 'league_table': {
      icon = '📊';
      title = `${r.competition ?? p.table?.competition ?? 'League'} table`;
      if (row.status === 'done') detail = `Standings after ${plural(Number(r.played) || 0, 'game')} · ${plural(Number(r.rows) || 0, 'team')}`;
      break;
    }
    case 'knockout_bracket': {
      icon = '🏆';
      title = `${r.competition ?? p.competition ?? 'Knockout'}${p.stage ? ` — ${p.stage}` : ''}`;
      if (row.status === 'done') detail = `Bracket saved · ${plural(Number(r.ties) || 0, 'tie')}${Array.isArray(r.changes) && r.changes.length ? ` · ${plural(r.changes.length, 'change')}` : ''}`;
      break;
    }
    case 'squad': {
      icon = '👕'; title = r.source === 'tracker' ? 'Squad from the in-game Tracker' : 'Squad';
      if (row.status === 'done') {
        const parts = [
          r.added?.length ? `${plural(r.added.length, 'player')} added` : null,
          r.shirtChanges?.length ? `${plural(r.shirtChanges.length, 'shirt number')}` : null,
          Number(r.updated) ? `${plural(Number(r.updated), 'player')} updated` : null,
        ].filter(Boolean);
        detail = parts.length ? parts.join(' · ') : 'Up to date';
      }
      break;
    }
    case 'player_profile': {
      if (r.source === 'save') {
        if (Array.isArray(r.players)) {
        // Our players' details read from the save file (src/savePlayers.ts).
        const filled: Array<{ name: string; changes: string[] }> = Array.isArray(r.players) ? r.players : [];
        const differs: string[] = Array.isArray(r.differences) ? r.differences : [];
        icon = '🪪'; title = 'Player details from the save';
        if (row.status === 'done') detail = [
          filled.length ? filled.slice(0, 6).map((f) => `${f.name}: ${f.changes.join(', ')}`).join('; ') + (filled.length > 6 ? ` +${filled.length - 6}` : '') : null,
          differs.length ? `the save says otherwise, nothing changed — ${differs.join('; ')}` : null,
        ].filter(Boolean).join(' · ') || 'Up to date';
        } else {
        // FM Match Data 0.37.4: birth dates / full names / nations read from the save.
        icon = '🪪'; title = "Players' details from the save";
        if (row.status === 'done') detail = Array.isArray(r.changes) && r.changes.length ? r.changes.join(' · ') : 'Up to date';
        }
        break;
      }
      icon = '🪪'; title = `Player profile${r.player ? ` · ${r.player}` : ''}`;
      if (row.status === 'done') detail = Array.isArray(r.changes) && r.changes.length ? r.changes.join(' · ') : r.created ? 'Added' : 'Up to date';
      if (row.status === 'done' && Array.isArray(r.similar) && r.similar.length) detail += ` — added as a new player; if he is ${r.similar.join(' / ')}, merge them in Settings → Data tools`;
      break;
    }
    case 'transfers': {
      icon = '🔁'; title = `Transfers${r.season ? ` ${r.season}` : ''}`;
      if (row.status === 'done') detail = Array.isArray(r.added) && r.added.length ? `${plural(r.added.length, 'new transfer')}` : 'Up to date';
      break;
    }
    case 'player_stats': {
      icon = '📋'; title = `Player stats${r.opponent ? ` · vs ${r.opponent}` : ''}`;
      if (row.status === 'done') detail = `${plural(Number(r.players) || 0, 'player')} · ${plural(Number(r.added) || 0, 'number')} added${[Number(r.ratings) > 0 ? plural(Number(r.ratings), 'rating') : '', Number(r.minutes) > 0 ? `minutes for ${Number(r.minutes)}` : ''].filter(Boolean).map((x) => ` (${x})`).join('')}`;
      break;
    }
    case 'injuries': {
      icon = '🩹'; title = 'Injuries';
      if (row.status === 'done') {
        const added: Array<{ name: string; description: string }> = Array.isArray(r.added) ? r.added : [];
        detail = [
          added.length ? `${plural(added.length, 'new injury', 'new injuries')}: ${added.map((a) => `${a.name} (${a.description})`).join(', ')}` : null,
          Number(r.updated) ? `${plural(Number(r.updated), 'estimate')} updated` : null,
          Number(r.recovered) ? `${plural(Number(r.recovered), 'player')} back` : null,
        ].filter(Boolean).join(' · ') || 'Up to date';
      }
      break;
    }
    case 'images': {
      // Pictures FMTrackerBridge took from FM's graphics folder (POST /api/plugin/images).
      const faces: string[] = Array.isArray(r.faces) ? r.faces : [];
      const crests: string[] = Array.isArray(r.crests) ? r.crests : [];
      const list = (xs: string[]) => (xs.length > 12 ? `${xs.slice(0, 12).join(', ')} +${xs.length - 12}` : xs.join(', '));
      icon = '🖼️'; title = 'Pictures from FM';
      if (row.status === 'done') detail = [
        faces.length ? `${plural(faces.length, 'player picture')}: ${list(faces)}` : null,
        crests.length ? `${plural(crests.length, 'crest')}: ${list(crests)}` : null,
      ].filter(Boolean).join(' · ') || 'Nothing new';
      break;
    }
    case 'tracker_fixes': {
      // Fixes made in FM Match Data's in-game Tracker (src/trackerFixes.ts).
      icon = '🛠️'; title = 'Fixes from the in-game Tracker';
      if (row.status === 'done') {
        const notes: string[] = Array.isArray(r.fixes) ? r.fixes.filter((f: any) => f?.status === 'done').map((f: any) => String(f.note ?? '')).filter(Boolean) : [];
        detail = String(r.summary ?? '') + (notes.length ? ` — ${notes.slice(0, 6).join('; ')}${notes.length > 6 ? ` +${notes.length - 6}` : ''}` : '');
      }
      break;
    }
    case 'discovery':
      icon = '🧭'; title = 'Game map (discovery)'; detail = 'Stored for development';
      break;
    case 'raw':
      icon = '📦'; title = 'Raw data'; detail = 'Stored';
      break;
  }
  if (row.status === 'dismissed') detail = row.error ? `Dismissed · ${row.error}` : 'Dismissed';
  return {
    id: row.id,
    kind: row.kind,
    status: row.status,
    tone: STATUS_TONE[row.status] ?? 'muted',
    icon,
    title,
    detail,
    receivedAt: row.received_at,
    timing: describeTiming(row.timing),
    ...(row.status === 'needs_resolution' && r.ambiguousNames ? { ambiguousNames: r.ambiguousNames } : {}),
    canRetry: row.kind === 'matches' && (row.status === 'failed' || row.status === 'needs_resolution'),
    canDismiss: row.status === 'needs_resolution' || row.status === 'failed' || row.status === 'rejected',
  };
}

/** "FMTrackerBridge/0.7.1" → "0.7.1". */
export function pluginVersionFromUserAgent(ua: string | null | undefined): string | null {
  return ua?.match(/FMTrackerBridge\/([\w.-]+)/)?.[1] ?? null;
}

/** Which FM the plugin runs in. From 0.9.0 it says so in a User-Agent
 *  comment: "FMTrackerBridge/0.9.0 (FM27; 27.0.1)" → { game: "FM27",
 *  build: "27.0.1" }. Older plugins (FM26 only) say nothing → nulls. */
export function pluginGameFromUserAgent(ua: string | null | undefined): { game: string | null; build: string | null } {
  const m = ua?.match(/FMTrackerBridge\/[\w.-]+\s*\(([^;)]*)(?:;\s*([^)]*))?\)/);
  if (!m) return { game: null, build: null };
  const build = m[2]?.trim() || null;
  return { game: normalizeGameVersion(m[1]), build: build && build !== '?' ? build : null };
}

/** A warning when the plugin runs in one FM and its data lands in a save
 *  marked as another (an FM27 install still pointed at the FM26 save).
 *  Null when they match or either side is unknown — a save with no version
 *  reads as FM26 (gameVersion.ts). */
export function gameMismatchWarning(pluginGame: string | null, save: { name: string; game_version?: string | null } | null): string | null {
  if (!pluginGame || !save) return null;
  const saveGame = gameVersionOf(save);
  if (saveGame === pluginGame) return null;
  return `The plugin is running in ${pluginGame}, but save "${save.name}" is marked ${saveGame}. `
    + `Set Save in the plugin config to your ${pluginGame} save, or change this save's version in My Saves.`;
}

/** The newest plugin build — kept equal to PluginInfo.Version in
 *  plugin/FMTrackerBridge/Plugin.cs (pluginActivity.test.ts checks). */
export const LATEST_PLUGIN_VERSION = '0.14.5';

/** -1 / 0 / 1 for dotted versions ("0.9.4" < "0.9.5" < "0.10.0"). */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return 0;
}

/** A plugin older than the newest build misses the screens added since
 *  (0.9.4 sends FM27's Player Stats screen as 4 lines the server can't
 *  place), so say so in its log and on the plugin screen. A DLL swapped
 *  while FM is open only loads on the next start — hence the restart. */
export function pluginOutdatedWarning(running: string | null | undefined): string | null {
  if (!running || compareVersions(running, LATEST_PLUGIN_VERSION) >= 0) return null;
  return `The plugin running in FM is ${running}; the newest is ${LATEST_PLUGIN_VERSION}. `
    + `Install the new FMTrackerBridge.dll in BepInEx/plugins and restart FM — screens added since ${running} are ignored until then.`;
}

/** The plugin screen / ping warnings, one line each. */
export function joinWarnings(...ws: Array<string | null | undefined>): string | null {
  const list = ws.filter((w): w is string => !!w);
  return list.length ? list.join('\n') : null;
}
