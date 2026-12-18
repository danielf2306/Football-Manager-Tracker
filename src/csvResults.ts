// A season's results CSV (the shape of export.csv): reading it, checking the
// score cells, and saving its matches. A blank or malformed score is never
// read as 0 — the whole upload is turned down with the rows to fix.
import type { Db } from './db-wrapper';
import { shootoutOf } from './matchDecided';

// Minimal RFC-4180-ish CSV parser: handles quoted fields, escaped quotes
// ("") and embedded commas / newlines inside quotes. Returns rows of cells.
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  const src = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (inQuotes) {
      if (c === '"') {
        if (src[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += c;
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ',') {
      row.push(field); field = '';
    } else if (c === '\n') {
      row.push(field); field = '';
      rows.push(row); row = [];
    } else field += c;
  }
  // Flush the last field/row if the file didn't end with a newline.
  if (field !== '' || row.length > 0) { row.push(field); rows.push(row); }
  return rows;
}

/** The largest score the goals columns can hold (a 32-bit INTEGER in Postgres). */
export const MAX_SCORE = 2147483647;

export type ScoreField = 'goals_for' | 'goals_against';
export type ScoreCell = { ok: true; value: number } | { ok: false; reason: string };

/** A score cell: surrounding spaces aside, a whole number from 0 up, written
 *  in digits only. `undefined` is a row that ends before the column. */
export function parseScoreCell(raw: string | undefined | null): ScoreCell {
  if (raw == null) return { ok: false, reason: 'is missing' };
  const s = raw.trim();
  if (s === '') return { ok: false, reason: 'is blank' };
  if (/^\d+$/.test(s)) {
    const n = Number(s);
    return Number.isSafeInteger(n) && n <= MAX_SCORE ? { ok: true, value: n } : { ok: false, reason: 'is out of range' };
  }
  if (/^-\d+(\.\d+)?$/.test(s)) return { ok: false, reason: 'is negative' };
  if (/^\d*\.\d+$|^\d+\.$/.test(s)) return { ok: false, reason: 'is a fraction' };
  return { ok: false, reason: 'is not a whole number' };
}

export interface ScoreError {
  /** The row as a spreadsheet numbers it: the header is row 1. */
  row: number;
  field: ScoreField;
  value: string | null;
  reason: string;
}

export interface CsvResultRow {
  row: number;
  opponent: string;
  goalsFor: number;
  goalsAgainst: number;
  get: (name: string) => string | undefined;
}

export type CsvResults =
  | { ok: false; error: string; errors?: ScoreError[] }
  | { ok: true; rows: CsvResultRow[]; skipped: number };

/** One line for the user: every rejected row with its field and reason (the
 *  first few when there are many — `errors` on the answer carries them all). */
export function scoreErrorsMessage(errors: ScoreError[]): string {
  const SHOWN = 6;
  const one = (e: ScoreError) => `row ${e.row}: ${e.field}${e.value ? ` "${e.value}"` : ''} ${e.reason}`;
  const rows = new Set(errors.map((e) => e.row)).size;
  return `Nothing was imported — ${rows} row${rows === 1 ? ' has' : 's have'} an invalid score. `
    + errors.slice(0, SHOWN).map(one).join('; ')
    + (errors.length > SHOWN ? `; and ${errors.length - SHOWN} more` : '')
    + '. Fix the file and import it again.';
}

/** Reads the file and checks every row's scores. Writes nothing. Rows with no
 *  opponent are skipped (and counted), as are blank lines. */
export function readCsvResults(csv: string): CsvResults {
  const rows = parseCsv(csv);
  if (rows.length < 2) return { ok: false, error: 'CSV has no data rows' };
  const header = rows[0].map((h) => h.trim());
  const idxOf = (name: string) => header.indexOf(name);
  if (idxOf('opponent') === -1 || idxOf('goals_for') === -1 || idxOf('goals_against') === -1) {
    return { ok: false, error: 'CSV must include opponent, goals_for and goals_against columns' };
  }
  const out: CsvResultRow[] = [];
  const errors: ScoreError[] = [];
  let skipped = 0;
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    if (row.length === 1 && row[0].trim() === '') continue; // blank line
    const get = (name: string) => row[idxOf(name)];
    const opponent = (get('opponent') ?? '').trim();
    if (!opponent) { skipped++; continue; }
    const score = { goals_for: 0, goals_against: 0 };
    for (const field of ['goals_for', 'goals_against'] as const) {
      const cell = parseScoreCell(get(field));
      if (cell.ok === true) score[field] = cell.value;
      else errors.push({ row: r + 1, field, value: get(field)?.trim() || null, reason: cell.reason });
    }
    out.push({ row: r + 1, opponent, goalsFor: score.goals_for, goalsAgainst: score.goals_against, get });
  }
  if (errors.length) return { ok: false, error: scoreErrorsMessage(errors), errors };
  return { ok: true, rows: out, skipped };
}

export interface CsvImportDeps {
  normalizeCompetition: (name: string) => string;
  normalizeStadium: (name: string | null) => string | null;
}

export type CsvImportOutcome =
  | { ok: false; error: string; errors?: ScoreError[] }
  | { ok: true; inserted: number; skipped: number; competitions: string[] };

/** Saves the file's matches into a season — all of them in one transaction,
 *  or none when the file is turned down. Additive: every row is a NEW match. */
export async function importCsvResults(db: Db, seasonId: number, csv: string, deps: CsvImportDeps): Promise<CsvImportOutcome> {
  const read = readCsvResults(csv);
  if (read.ok === false) return read;

  const num = (v: string | undefined) => {
    if (v == null || v === '') return 0;
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  };
  const str = (v: string | undefined) => (v == null || v === '' ? null : v);

  const nowIso = new Date().toISOString();
  const competitions = new Set<string>();
  await db.transaction(async (tx) => {
    for (const { opponent, goalsFor, goalsAgainst, get } of read.rows) {
      const competition = deps.normalizeCompetition(str(get('competition')) ?? '');
      if (competition) competitions.add(competition);
      const venueRaw = (get('venue') ?? '').trim().toLowerCase();
      const venue = venueRaw === 'away' ? 'away' : venueRaw === 'neutral' ? 'neutral' : 'home';
      const csvHasAdvanced = (num(get('possession')) || num(get('xg')) || num(get('oppda')) || num(get('shot_conversion')) || num(get('total_shots')) || num(get('shots_on_target')) || num(get('corners')) || num(get('fouls')) || num(get('pass_accuracy'))) ? 1 : 0;
      const extraTime = str(get('extra_time'));
      const pensForRaw = str(get('pens_for'));
      const pensAgainstRaw = str(get('pens_against'));
      const pens = pensForRaw != null && pensAgainstRaw != null
        ? shootoutOf({ pens_for: Number(pensForRaw), pens_against: Number(pensAgainstRaw) })
        : null;
      await tx.run(
        `INSERT INTO matches (season_id, created_at, opponent, competition, venue, stadium,
          goals_for, goals_against, possession, xg, oppda, shot_conversion,
          total_shots, shots_on_target, corners, fouls, offsides, pass_accuracy,
          clear_cut_chances, woodwork, final_third_passes,
          crosses_completed, crosses_total,
          penalties_won, penalties_scored,
          own_goals, match_date, opponent_manager, opponent_formation, has_advanced_stats,
          extra_time, pens_for, pens_against)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        seasonId, nowIso, opponent, competition || null, venue, deps.normalizeStadium(str(get('stadium'))),
        goalsFor, goalsAgainst, num(get('possession')), num(get('xg')),
        num(get('oppda')), num(get('shot_conversion')), num(get('total_shots')), num(get('shots_on_target')),
        num(get('corners')), num(get('fouls')), num(get('offsides')), num(get('pass_accuracy')),
        num(get('clear_cut_chances')), num(get('woodwork')), num(get('final_third_passes')),
        num(get('crosses_completed')), num(get('crosses_total')),
        num(get('penalties_won')), num(get('penalties_scored')), num(get('own_goals')),
        str(get('match_date')), str(get('opponent_manager')), str(get('opponent_formation')),
        csvHasAdvanced,
        extraTime != null ? (Number(extraTime) || 0) : null,
        pens?.for ?? null,
        pens?.against ?? null,
      );
    }
  });
  return { ok: true, inserted: read.rows.length, skipped: read.skipped, competitions: [...competitions] };
}
