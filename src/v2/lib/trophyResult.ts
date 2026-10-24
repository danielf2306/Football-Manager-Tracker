/**
 * season_trophies.result is free-ish text: the UI writes "winner" /
 * "runner-up" / "position-N", but plugin + OCR rows arrive as "Winner".
 * Compare case-insensitively so a capitalised row still counts.
 */
export function normTrophyResult(result: string | null | undefined): string {
  return String(result ?? '').trim().toLowerCase();
}

export function isTrophyWin(result: string | null | undefined): boolean {
  const r = normTrophyResult(result);
  return r === 'winner' || r === 'winners' || r === 'position-1';
}

export function isTrophyRunnerUp(result: string | null | undefined): boolean {
  const r = normTrophyResult(result);
  return r === 'runner-up' || r === 'position-2';
}
