/* ──────────────────────────────────────────────────────────────────────────
   managerNames — one spelling per opposing manager.

   matches.opponent_manager is matched by exact string everywhere (the
   manager page, Rival managers, formation propagation), but the same man
   arrives spelled two ways: a screenshot's OCR drops the accent
   ("I. Stimac") while the plugin carries FM's own ("I. Štimac"). Names
   that differ only by accents, case, punctuation or spacing are one
   manager; the stored rows are folded onto one spelling — the one with
   the most accented letters (FM's), then the most used.
   Pure; tested in managerNames.test.ts.
   ────────────────────────────────────────────────────────────────────── */

/** Letters NFD doesn't split into base + accent. */
const FOLD: Record<string, string> = { ø: 'o', ł: 'l', đ: 'd', ð: 'd', ß: 'ss', æ: 'ae', œ: 'oe', ı: 'i', þ: 'th' };

/** "I. Štimac" / "i stimac" / "I.  Stimac" → "i stimac". */
export function managerKey(name: string | null | undefined): string {
  return String(name ?? '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[øłđðßæœıþ]/g, (c) => FOLD[c] ?? c)
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

const accents = (s: string) => [...s.normalize('NFC')].filter((c) => managerKey(c) !== c.toLowerCase()).length;

export interface StoredManager { name: string; count: number }

/** A group's spelling: most accented letters (FM's), then most used. */
function best(group: Map<string, number>): string {
  return [...group.entries()].sort((a, b) => accents(b[0]) - accents(a[0]) || b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
}

/** The spelling to store for `incoming`, given the names already stored. */
export function managerSpelling(stored: StoredManager[], incoming: string): string {
  const k = managerKey(incoming);
  const group = new Map<string, number>([[incoming.trim(), 0]]);
  for (const s of stored) {
    const n = s.name.trim();
    if (managerKey(n) === k) group.set(n, (group.get(n) ?? 0) + (Number(s.count) || 0));
  }
  return best(group);
}

/**
 * The renames that fold every spelling of one manager onto one: for the
 * group of `incoming` only (a match just written), or every group when
 * it's left out (the boot pass). `incoming` competes for the spelling even
 * when no row has it yet — a plugin "Štimac" upgrades the OCR's "Stimac".
 */
export function managerRenames(stored: StoredManager[], incoming?: string | null): Array<{ from: string; to: string }> {
  const groups = new Map<string, Map<string, number>>();
  const add = (name: string, count: number) => {
    const n = name.trim();
    const k = managerKey(n);
    if (!k) return;
    const g = groups.get(k) ?? new Map<string, number>();
    g.set(n, (g.get(n) ?? 0) + count);
    groups.set(k, g);
  };
  for (const s of stored) add(s.name, Number(s.count) || 0);
  if (incoming != null) add(incoming, 0);
  const only = incoming != null ? managerKey(incoming) : null;

  const out: Array<{ from: string; to: string }> = [];
  for (const [k, g] of groups) {
    if (only != null && k !== only) continue;
    if (g.size < 2) continue;
    const to = best(g);
    for (const [name, count] of g) if (name !== to && count > 0) out.push({ from: name, to });
  }
  // Untrimmed copies of a name are rows too — fold them onto the trimmed one.
  for (const s of stored) {
    const t = s.name.trim();
    if (t !== s.name && (only == null || managerKey(t) === only)) {
      const to = out.find((r) => r.from === t)?.to ?? t;
      out.push({ from: s.name, to });
    }
  }
  return out;
}
