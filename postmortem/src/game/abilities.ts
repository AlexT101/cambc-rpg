import { STATS } from './champions';
import { prismBarrage, type Effect, type EffectContext, type Origin, type Point } from './effects';
import {
  castSlash, cassiBlueBlast, cassiPurpleBlast, cassiStunWave, healMotes, prismBeam, prismBolt, resetFists, rythSkyBeams, shieldBubble,
  stellarBeam, stellarShower, stellarStars, taviArrow, taviSleepArrow, vesperFeather, willowWisps, type SelfEffect, type UnitEffect,
} from './spells';

/** The visualiser's ability icons: 16 px cells, a row per champion, columns passive, spell 1, spell 2. */
export const ABILITY_ATLAS = { src: '/assets/ability-atlas.png', cell: 16, columns: 6, rows: 14 };
export interface IconCell { row: number; column: number }

/** Cooldowns run down in the game's 8 rounds: a slot cast in round t is ready again in round t+8. */
export const COOLDOWN_STEPS = 8;
/** Seconds per game round: a champion's turn, which allows one basic attack, and one camp phase. */
export const ROUND = 0.75;

interface AbilityBase {
  id: string;
  name: string;
  /** The mouse button (MouseEvent.button) or key (KeyboardEvent.key, lower case) that casts it, and its label. */
  button?: number;
  key?: string;
  input: string;
  icon: IconCell;
  /** Seconds. */
  cooldown: number;
  /** Chebyshev range in tiles. */
  range: number;
}
/** A spell on a tile: `radius` is its square area's, and `effect` draws it from the caster onto the area's tiles. */
export interface GroundAbility extends AbilityBase {
  kind: 'ground';
  radius: number;
  stun?: boolean;
  effect(ctx: EffectContext, origin: Origin, tiles: Point[]): Effect;
}
/** A spell on a camp in range and in sight; one without damage doesn't shake it. */
export interface UnitAbility extends AbilityBase { kind: 'unit'; damage: boolean; stun: boolean; effect: UnitEffect }
/**
 * A spell on the caster: the player, or Cassi's Issac for `partner`. An attack reset `resets` the player's spent basic
 * attack; Marcella's also `empowers` the next one to stun. `heal` and `shield` are fractions of the caster's max health.
 */
export interface SelfAbility extends AbilityBase {
  kind: 'self'; partner: boolean; resets: boolean; empowers: boolean; effect: SelfEffect;
  heal?: number; shield?: { amount: number; seconds: number };
}
/** The basic attack on a camp: melee lunges, ranged fires `effect`; Varg's `splash`es the camps around the target. */
export interface AttackAbility extends AbilityBase { kind: 'attack'; effect?: UnitEffect; splash: boolean }
/** A move of up to `range` king steps, landing as the game's dash does; Heart of Ruin's also `slam`s the tiles around. */
export interface DashAbility extends AbilityBase { kind: 'dash'; slam: boolean }
export type Ability = GroundAbility | UnitAbility | SelfAbility | DashAbility | AttackAbility;

/** What the HUD shows for one ability: `step` is how many of COOLDOWN_STEPS remain covered. */
export interface AbilityState { id: string; name: string; input: string; icon: IconCell; step: number }

type Input = Pick<AbilityBase, 'button' | 'key' | 'input'>;
const RCLICK: Input = { button: 2, input: 'R-Click' }, Q: Input = { key: 'q', input: 'Q' }, E: Input = { key: 'e', input: 'E' };
const SPACE: Input = { key: ' ', input: 'Space' };
const SPELL_COOLDOWN = COOLDOWN_STEPS * ROUND;
/** Each champion's icon row, by sprite, in the visualiser's order; its two spells are columns 1 and 2. */
export const ROW: Record<string, number> = {
  ryth: 1, xayah: 2, vendetta: 3, cassi: 4, issac: 5, stella: 6, prism: 7, marcella: 8, willow: 9, ren: 10, 'heart-of-ruin-sprite': 11, varg: 12, tavi: 13,
};

const dash = (input: Input, icon: IconCell, slam = false): DashAbility => ({ id: 'dash', name: 'Dash', ...input, icon, cooldown: 4, range: 2, kind: 'dash', slam });
/** For champions the game gives no dash: on Space, with the action bar's move icon. */
const DASH = dash(SPACE, { row: 0, column: 2 });
const ownDash = (sprite: string, input: Input, slam = false) => dash(input, { row: ROW[sprite], column: 2 }, slam);

type Spell = Omit<GroundAbility, keyof AbilityBase> | Omit<UnitAbility, keyof AbilityBase> | Omit<SelfAbility, keyof AbilityBase>;
/** A champion's spell in game slot `slot`. */
const spell = (sprite: string, slot: 0 | 1, input: Input, name: string, s: Spell) =>
  ({ id: `${sprite}-${slot}`, name, ...input, icon: { row: ROW[sprite], column: slot + 1 }, cooldown: SPELL_COOLDOWN, range: 4, ...s }) as Ability;
const ground = (effect: GroundAbility['effect'], stun = false) => ({ kind: 'ground' as const, radius: 1, stun, effect });
const unit = (damage: boolean, stun: boolean, effect: UnitEffect) => ({ kind: 'unit' as const, damage, stun, effect });
const self = (effect: SelfEffect, partner = false) => ({ kind: 'self' as const, partner, resets: false, empowers: false, effect });
/** A shield lasts the game's 5 turn ends. */
const SHIELD_SECONDS = 5 * ROUND;
const shield = (amount: number) => ({ ...self(shieldBubble(SHIELD_SECONDS)), shield: { amount, seconds: SHIELD_SECONDS } });
const reset = (sprite: string, slot: 0 | 1, input: Input, empowers = false) =>
  spell(sprite, slot, input, 'Attack Reset', { ...self(resetFists), resets: true, empowers });
/** The game's ranges: 1 for melee, 3 for ranged, which pass an `effect`. */
const attack = (effect?: UnitEffect, splash = false): AttackAbility => ({
  id: 'attack', name: 'Attack', button: 0, input: 'Click', icon: { row: 0, column: 3 }, cooldown: ROUND, range: effect ? 3 : 1, kind: 'attack', effect, splash,
});
const MELEE = attack();

/**
 * Heals and shields as fractions of the caster's base health, from its base Focus: Willow heals 3 x 140 of 700,
 * Varg shields 2.5 x 100 of 1000, Heart of Ruin 1.5 x 80 of 1000.
 */
const ofHealth = (sprite: string, k: number) => (k * STATS[sprite].focus) / STATS[sprite].health;
const WILLOW_HEAL = ofHealth('willow', 3), VARG_SHIELD = ofHealth('varg', 2.5), RUIN_SHIELD = ofHealth('heart-of-ruin-sprite', 1.5);

/**
 * Abilities by champion sprite name: the basic attack on Click, then the kit in order on R-Click, Q and E, the attacking
 * or signature spell first. Willow's heal, which takes an ally in the game, heals herself.
 */
const ABILITIES: Record<string, Ability[]> = {
  ryth: [MELEE, spell('ryth', 0, RCLICK, 'Sky Beams', ground(rythSkyBeams, true)), reset('ryth', 1, Q), DASH],
  xayah: [attack(vesperFeather), reset('xayah', 0, RCLICK), ownDash('xayah', Q)],
  prism: [
    attack(prismBolt),
    { id: 'barrage', name: 'Barrage', ...RCLICK, icon: { row: 7, column: 2 }, cooldown: SPELL_COOLDOWN, range: 4, kind: 'ground', radius: 1, effect: prismBarrage },
    spell('prism', 0, Q, 'Prism Beam', unit(true, true, prismBeam)),
    DASH,
  ],
  stella: [attack(stellarStars), spell('stella', 1, RCLICK, 'Star Shower', ground(stellarShower)), spell('stella', 0, Q, 'Stellar Beam', unit(true, false, stellarBeam)), DASH],
  vendetta: [MELEE, reset('vendetta', 0, RCLICK), ownDash('vendetta', Q)],
  marcella: [MELEE, spell('marcella', 1, RCLICK, 'Slash', unit(true, false, castSlash)), reset('marcella', 0, Q, true), DASH],
  tavi: [attack(taviArrow), spell('tavi', 1, RCLICK, 'Sleep Arrow', unit(true, true, taviSleepArrow)), reset('tavi', 0, Q), DASH],
  willow: [attack(willowWisps), spell('willow', 0, RCLICK, 'Heal', { ...self(healMotes), heal: WILLOW_HEAL }), reset('willow', 1, Q), DASH],
  ren: [MELEE, spell('ren', 0, RCLICK, 'Slash', unit(true, true, castSlash)), ownDash('ren', Q)],
  varg: [attack(undefined, true), reset('varg', 0, RCLICK), spell('varg', 1, Q, 'Shield', shield(VARG_SHIELD)), DASH],
  'heart-of-ruin-sprite': [MELEE, ownDash('heart-of-ruin-sprite', RCLICK, true), spell('heart-of-ruin-sprite', 0, Q, 'Shield', shield(RUIN_SHIELD))],
  // Issac walks behind Cassi, so of his kit (attack reset, dash) only the reset is his own to cast.
  cassi: [
    attack(cassiPurpleBlast),
    spell('cassi', 0, RCLICK, 'Blue Blast', unit(true, false, cassiBlueBlast)),
    spell('cassi', 1, Q, 'Stun Wave', unit(false, true, cassiStunWave)),
    DASH,
    spell('issac', 0, E, "Issac's Reset", { ...self(resetFists, true), resets: true }),
  ],
};

export function abilitiesFor(champion: string): Ability[] {
  return ABILITIES[champion] ?? [DASH];
}
