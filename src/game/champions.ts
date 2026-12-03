/** The twelve draftable champions, in the roster's order, with their `characters` sprites from the visualiser. */
export interface Champion {
  name: string;
  /** Its splash art, `src/splash/<splash>.webp` (1920x1080): see `splashArt`. */
  splash: string;
  sprite: string;
  /** Cassi & Issac are one pick but two bodies: Issac follows Cassi. */
  partner?: string;
}

export const CHAMPIONS: Champion[] = [
  { name: 'Cassi & Issac', splash: 'cassi_issac', sprite: 'cassi', partner: 'issac' },
  { name: 'Ryth', splash: 'ryth', sprite: 'ryth' },
  // The visualiser has no Vesper Vale sprite of its own: its fallback for any unmapped champion is `xayah`.
  { name: 'Vesper Vale', splash: 'vesper_vale', sprite: 'xayah' },
  { name: 'Prism', splash: 'prism', sprite: 'prism' },
  { name: 'Stellar', splash: 'stellar', sprite: 'stella' },
  { name: 'Vendetta', splash: 'vendetta', sprite: 'vendetta' },
  { name: 'Marcella', splash: 'marcella', sprite: 'marcella' },
  { name: 'Tavi', splash: 'tavi', sprite: 'tavi' },
  { name: 'Willow', splash: 'willow', sprite: 'willow' },
  { name: 'Ren', splash: 'ren', sprite: 'ren' },
  { name: 'Varg', splash: 'varg', sprite: 'varg' },
  { name: 'Heart of Ruin', splash: 'heart_of_ruin', sprite: 'heart-of-ruin-sprite' },
];

const SPLASH = import.meta.glob<string>('../splash/*.webp', { eager: true, query: '?url', import: 'default' });

/** The URL of a champion's splash art, `src/splash/<name>.webp`, bundled by Vite. */
export function splashArt(name: string): string {
  const url = SPLASH[`../splash/${name}.webp`];
  if (!url) throw new Error(`no splash art src/splash/${name}.webp`);
  return url;
}

export const champion = (name: string) => CHAMPIONS.find(c => c.name === name);

/** The game's base stats by sprite, before shards. */
export const STATS: Record<string, { health: number; strength: number; focus: number }> = {
  cassi: { health: 600, strength: 30, focus: 100 }, issac: { health: 900, strength: 45, focus: 100 },
  ryth: { health: 1200, strength: 45, focus: 100 }, xayah: { health: 1000, strength: 35, focus: 100 },
  prism: { health: 700, strength: 35, focus: 90 }, stella: { health: 650, strength: 30, focus: 85 },
  vendetta: { health: 900, strength: 65, focus: 100 }, marcella: { health: 1200, strength: 40, focus: 60 },
  tavi: { health: 900, strength: 45, focus: 110 }, willow: { health: 700, strength: 55, focus: 140 },
  ren: { health: 900, strength: 35, focus: 100 }, varg: { health: 1000, strength: 50, focus: 100 },
  'heart-of-ruin-sprite': { health: 1000, strength: 30, focus: 80 },
};

/** Base health by sprite: a camp's hit takes its Strength over this. */
export const BASE_HEALTH: Record<string, number> = Object.fromEntries(Object.entries(STATS).map(([sprite, s]) => [sprite, s.health]));
