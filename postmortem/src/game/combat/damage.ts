/**
 * What a champion's blows are worth against a boss, from the game's base stats: a basic attack deals Strength, a
 * spell its multiplier times Focus. Camps keep the README's eighth a hit; bosses take these, over their own health.
 */
const STATS: Record<string, { strength: number; focus: number }> = {
  ryth: { strength: 45, focus: 100 }, xayah: { strength: 35, focus: 100 }, prism: { strength: 35, focus: 90 },
  stella: { strength: 30, focus: 85 }, vendetta: { strength: 65, focus: 100 }, marcella: { strength: 40, focus: 60 },
  tavi: { strength: 45, focus: 110 }, willow: { strength: 55, focus: 140 }, ren: { strength: 35, focus: 100 },
  varg: { strength: 50, focus: 100 }, 'heart-of-ruin-sprite': { strength: 30, focus: 80 }, cassi: { strength: 30, focus: 100 },
  issac: { strength: 45, focus: 100 },
};

/** Spell multipliers by ability id (abilities.ts), from the game's kits. */
const SPELLS: Record<string, number> = {
  barrage: 1, 'prism-0': 1.5, 'stella-0': 2, 'stella-1': 1.4, 'ryth-0': 1, 'marcella-1': 2, 'ren-0': 1.1, 'tavi-1': 1.6,
  'cassi-0': 2, dash: 1.5,
};

/** Damage, in the game's units, of `ability` cast by `sprite`; Heart of Ruin's grows as its health falls, Prism's with gems. */
export function abilityDamage(sprite: string, ability: string, hp = 1, gems = 0): number {
  const s = STATS[sprite] ?? { strength: 35, focus: 100 };
  // Prism's passive: +1.5 Focus per carried gem.
  const focus = s.focus + (sprite === 'prism' ? 1.5 * gems : 0);
  const base = ability === 'attack' ? s.strength : (SPELLS[ability] ?? 0) * focus;
  return sprite === 'heart-of-ruin-sprite' ? base * (1 + 0.5 * (1 - hp)) : base;
}
