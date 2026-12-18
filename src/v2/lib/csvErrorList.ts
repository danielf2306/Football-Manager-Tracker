/* The results-CSV import turns a file down with one entry per bad score cell
   (`errors` on the 400 answer). This shapes them for the toast: a headline
   and one line per cell, instead of the server's single sentence. */

export type CsvScoreError = { row: number; field: string; value?: string; reason: string };

export const CSV_ERRORS_SHOWN = 8;

export function csvErrorList(errors: CsvScoreError[]): { message: string; items: string[]; footer: string } {
  const rows = new Set(errors.map((e) => e.row)).size;
  const items = errors
    .slice(0, CSV_ERRORS_SHOWN)
    .map((e) => `Row ${e.row} · ${e.field}${e.value ? ` "${e.value}"` : ''} ${e.reason}`);
  if (errors.length > CSV_ERRORS_SHOWN) items.push(`…and ${errors.length - CSV_ERRORS_SHOWN} more`);
  return {
    message: `Nothing was imported — ${rows} row${rows === 1 ? ' has' : 's have'} an invalid score`,
    items,
    footer: 'Fix the file and import it again.',
  };
}
