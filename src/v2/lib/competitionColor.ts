/* ──────────────────────────────────────────────────────────────────────────
   competitionColor — per-competition accent colours, ported from V9's
   COMPETITION_THEMES (src/App.tsx). V10 unified its chrome on the club colour,
   but competitions still read better when each carries its own hue (Champions
   League indigo, Europa orange, domestic cups red, …) — the same mapping V9
   used. These are content colours (like club colours), not design tokens, so
   they're concrete hexes; callers tint a label/dot, never a whole surface.
   ────────────────────────────────────────────────────────────────────── */

const COMPETITION_ACCENT: Record<string, string> = {
  // Israel
  "Ligat Ha'Al": '#10b981',
  'Champions League': '#6366f1',
  'CL Qualifiers': '#38bdf8',
  'Europa League': '#f97316',
  'EL Qualifiers': '#f59e0b',
  'Conference League': '#84cc16',
  'ECL Qualifiers': '#14b8a6',
  'UEFA Super Cup': '#6366f1',
  'Super Cup': '#f59e0b',
  'State Cup': '#f97316',
  'Toto Cup': '#f97316',
  // England
  'Premier League': '#a855f7',
  'FA Cup': '#ef4444',
  'EFL Cup': '#22c55e',
  'EFL Championship': '#22c55e',
  'Community Shield': '#f59e0b',
  // Spain
  'La Liga': '#f97316',
  'Copa del Rey': '#ef4444',
  'Supercopa de España': '#f59e0b',
  // Germany
  Bundesliga: '#ef4444',
  'DFB-Pokal': '#eab308',
  'DFL-Supercup': '#f59e0b',
  // Italy
  'Serie A': '#3b82f6',
  'Coppa Italia': '#22c55e',
  'Supercoppa Italiana': '#f59e0b',
  // France
  'Ligue 1': '#3b82f6',
  'Coupe de France': '#ef4444',
  'Trophée des Champions': '#f59e0b',
  // Portugal
  'Liga Portugal': '#22c55e',
  'Taça de Portugal': '#ef4444',
  Supertaça: '#f59e0b',
  // Netherlands
  Eredivisie: '#f97316',
  'KNVB Cup': '#f97316',
  'Johan Cruyff Shield': '#f59e0b',
  // Scotland
  'Scottish Premiership': '#3b82f6',
  'Scottish Cup': '#3b82f6',
  'Scottish League Cup': '#06b6d4',
  // Turkey
  'Süper Lig': '#ef4444',
  'Turkish Cup': '#ef4444',
  'Turkish Super Cup': '#f59e0b',
  // Argentina
  'Liga Profesional': '#38bdf8',
  'Copa Argentina': '#38bdf8',
  'Trofeo de Campeones': '#f59e0b',
  // Brazil
  Brasileirão: '#22c55e',
  'Copa do Brasil': '#eab308',
  'Supercopa do Brasil': '#f59e0b',
};

const DEFAULT_ACCENT = '#6b7993'; // --ink-3 neutral

/** Accent hex for a competition (falls back to a neutral ink tone). */
export function competitionAccent(competition: string | null | undefined): string {
  if (!competition) return DEFAULT_ACCENT;
  return COMPETITION_ACCENT[competition] ?? DEFAULT_ACCENT;
}

/** A translucent (soft) fill of the competition accent, for chips/badges. */
export function competitionAccentSoft(competition: string | null | undefined, alpha = 0.15): string {
  return `color-mix(in srgb, ${competitionAccent(competition)} ${Math.round(alpha * 100)}%, transparent)`;
}
