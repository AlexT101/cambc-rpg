/** The twelve draftable champions, in the roster's order, with their `characters` sprites from the visualiser. */
export interface Champion {
  name: string;
  /** File in /assets/splash/. */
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

export const champion = (name: string) => CHAMPIONS.find(c => c.name === name);

/** Base health by sprite, from the game's stats: a camp's hit takes its Strength over this. */
export const BASE_HEALTH: Record<string, number> = {
  cassi: 600, issac: 900, ryth: 1200, xayah: 1000, prism: 700, stella: 650, vendetta: 900, marcella: 1200, tavi: 900, willow: 700,
  ren: 900, varg: 1000, 'heart-of-ruin-sprite': 1000,
};
