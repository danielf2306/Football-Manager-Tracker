/* ──────────────────────────────────────────────────────────────────────────
   nameAliases — names the user said are always one player.

   FM27's formation tile names a player by his shirt ("Bruno") where the
   recording and the report table use his billboard name ("Bruninho"), so a
   report back-filled from the tile alone grew a second, empty "Bruno".
   Each alias is kept as a remembered name (player_name_resolutions), which
   screenshot uploads and plugin matches apply before anything else; a row
   already stored under the old name is folded into the player once, at
   boot. Merging two players in the app remembers the name the same way.
   ────────────────────────────────────────────────────────────────────── */

export interface NameAlias { from: string; to: string }

export const USER_NAME_ALIASES: NameAlias[] = [
  // Bruno Roberto Pereira da Silva, Maccabi Haifa — "Bruno" on his shirt.
  { from: 'Bruno', to: 'Bruninho' },
];

/**
 * What a boot has to do, from what's stored: the remembered names to write
 * (missing or pointing elsewhere) and the player rows to fold (both names
 * exist). Empty once applied, so a boot after that costs two reads.
 */
export function aliasPlan(
  aliases: NameAlias[],
  playerNames: Set<string>,
  remembered: Map<string, string>,
): { remember: NameAlias[]; merge: NameAlias[] } {
  const remember = aliases.filter((a) => remembered.get(a.from) !== a.to);
  const merge = aliases.filter((a) => playerNames.has(a.from) && playerNames.has(a.to));
  return { remember, merge };
}
