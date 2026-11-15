/* A player's name as it fits under his token on the Best XI pitch: the
   surname alone ("Idan Toklomati" → "Toklomati"), so it isn't cut off with
   "…". A one-word name stays as it is ("Tsunami"), and the small words that
   belong to a surname stay with it ("Virgil van Dijk" → "van Dijk"). */

const PARTICLES = new Set([
  'de', 'da', 'do', 'dos', 'das', 'del', 'della', 'di', 'du', 'la', 'le', 'van', 'von', 'der', 'den', 'ter', 'ten',
  'el', 'al', 'ben', 'bin', 'ibn', 'abu', 'bar', 'st', 'st.', 'mac', 'mc', "o'",
]);

export function pitchName(name: string | null | undefined): string {
  const words = String(name ?? '').trim().split(/\s+/).filter(Boolean);
  if (words.length <= 1) return words[0] ?? '';
  let from = words.length - 1;
  // Never the whole name: the first word is the given name.
  while (from > 1 && PARTICLES.has(words[from - 1].toLowerCase())) from -= 1;
  return words.slice(from).join(' ');
}
