/* ──────────────────────────────────────────────────────────────────────────
   playerCompleteness — the small "hey, this player is missing something"
   check. Central so the Squad card, Player Profile banner and Edit
   Player sheet stay in sync on what counts as a gap.

   Regen players (FM-generated newgens) are graded gently — they never
   have an fm_id, a Wikipedia photo or a real full name, so nagging
   about those on every regen would be noise. Real players get the
   full check.
   ────────────────────────────────────────────────────────────────────── */

/** The shape we need to grade a player. Every field is optional so
 *  partial rows from any endpoint can be passed. */
export type CompletenessPlayer = {
  is_regen?: number | null;
  /** Retained on the type so callers that already pass it don't need
   *  to be edited; the completeness grader ignores it. */
  full_name?: string | null;
  fm_id?: number | null;
  nation?: string | null;
  shirt_number?: number | null;
  position?: string | null;
  hasPhoto?: boolean;
};

/** One missing-field entry — the UI renders the label as a bullet and
 *  uses the key for stable React lists. */
export type MissingField = { key: string; label: string };

/** Ordered so the banner reads with the highest-value gaps first. */
export function playerMissingFields(p: CompletenessPlayer): MissingField[] {
  const missing: MissingField[] = [];
  const regen = Number(p.is_regen) === 1;

  if (!p.nation || !String(p.nation).trim()) {
    missing.push({ key: 'nation', label: 'Nation' });
  }
  if (p.shirt_number == null) {
    missing.push({ key: 'shirt_number', label: 'Shirt number' });
  }
  if (!p.position || !String(p.position).trim()) {
    missing.push({ key: 'position', label: 'Position' });
  }
  // Real-player-only checks — a regen won't have a Wikipedia photo or
  // an fm_id inside our paste-flow range. Full name is intentionally
  // excluded: it's a display nicety, not something worth surfacing an
  // alert for, and the Edit Player sheet keeps a persistent field for
  // it anyway.
  if (!regen) {
    if (p.fm_id == null) {
      missing.push({ key: 'fm_id', label: 'FM ID' });
    }
    if (p.hasPhoto === false) {
      missing.push({ key: 'photo', label: 'Photo' });
    }
  }
  return missing;
}

/** Convenience — a boolean, since a lot of UI just wants to decide
 *  whether to render the badge. */
export function playerHasMissingData(p: CompletenessPlayer): boolean {
  return playerMissingFields(p).length > 0;
}
