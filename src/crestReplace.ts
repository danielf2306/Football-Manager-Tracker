/* ──────────────────────────────────────────────────────────────────────────
   crestReplace — "take this crest again from FM".

   The Bridge's picture upload (/api/plugin/image-targets → /images) is
   fill-only: a crest the app has is never replaced, so a wrong one (a club
   paired with another club's id before FM Match Data knew every id from the
   save) stayed. The crests page (/api/team-logos/manage) can ask for clubs'
   crests again: the names wait in app_config `crest_replace_requests`, the
   next /image-targets lists them (with `replace`), and /images overwrites
   those — each name leaves the list once its crest came in. A request FM
   has no crest for expires after REPLACE_TTL_DAYS.
   ────────────────────────────────────────────────────────────────────── */

export const CREST_REPLACE_KEY = 'crest_replace_requests';
export const REPLACE_TTL_DAYS = 3;

/** team name → when it was asked for (ISO). */
export type ReplaceRequests = Record<string, string>;

export function parseReplaceRequests(raw: string | null | undefined, now = new Date()): ReplaceRequests {
  let data: unknown;
  try { data = JSON.parse(raw ?? '{}'); } catch { return {}; }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
  const cutoff = now.getTime() - REPLACE_TTL_DAYS * 86400000;
  const out: ReplaceRequests = {};
  for (const [team, at] of Object.entries(data as Record<string, unknown>)) {
    const t = team.trim();
    const ms = typeof at === 'string' ? Date.parse(at) : NaN;
    if (t && Number.isFinite(ms) && ms >= cutoff) out[t] = at as string;
  }
  return out;
}

/** Adds clubs to the list (a club asked for again keeps waiting from now). */
export function addReplaceRequests(current: ReplaceRequests, teams: string[], now = new Date()): ReplaceRequests {
  const out = { ...current };
  for (const team of teams) {
    const t = String(team ?? '').trim();
    if (t) out[t] = now.toISOString();
  }
  return out;
}

/** The list without the clubs whose crest just came in. */
export function dropReplaceRequests(current: ReplaceRequests, done: string[]): ReplaceRequests {
  const out = { ...current };
  for (const t of done) delete out[t];
  return out;
}

/** What /image-targets hands the Bridge: the missing crests, then the asked-for ones (each once). */
export function crestTargets(missing: string[], requests: ReplaceRequests): { crests: string[]; replace: string[] } {
  const replace = Object.keys(requests);
  const seen = new Set<string>();
  const crests: string[] = [];
  for (const t of [...missing, ...replace]) if (!seen.has(t)) { seen.add(t); crests.push(t); }
  return { crests, replace };
}
