/* ──────────────────────────────────────────────────────────────────────────
   clubColor — deterministic per-opponent accent colour.

   Football Manager opponents have no stored brand colours, so we derive a
   stable hue from the club name. The same name always maps to the same
   colour, giving the matches list a sense of per-opponent identity (a thin
   club-tinted rail on each row) without any data entry.
   ────────────────────────────────────────────────────────────────────── */

/** FNV-1a style string hash → unsigned 32-bit. Stable across renders. */
function hash32(input: string): number {
  let h = 0x811c9dc5;
  const s = input.trim().toLowerCase();
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export type ClubAccent = {
  /** Saturated solid — left rail / crest fill. */
  solid: string;
  /** Translucent wash for soft backgrounds. */
  wash: string;
};

/**
 * Resolve a stable accent for a club name. Hue spans the full wheel; the
 * mid-lightness (52%) keeps every hue legible against both light and dark
 * surfaces, and white foreground reads on the solid colour throughout.
 */
export function clubAccent(name: string | null | undefined): ClubAccent {
  const hue = hash32(name || 'Unknown') % 360;
  return {
    solid: `hsl(${hue} 56% 52%)`,
    wash: `hsl(${hue} 56% 52% / 0.14)`,
  };
}
