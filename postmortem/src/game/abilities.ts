import { prismBarrage, type Effect, type EffectContext, type Origin, type Point } from './effects';
import {
  castSlash, cassiBlueBlast, cassiStunWave, healMotes, prismBeam, resetFists, rythSkyBeams, shieldMotes, stellarBeam, stellarShower,
  taviSleepArrow, type SelfEffect, type UnitEffect,
} from './spells';

/** The visualiser's ability icons: 16 px cells, a row per champion, columns passive, spell 1, spell 2. */
export const ABILITY_ATLAS = { src: '/assets/ability-atlas.png', cell: 16, columns: 6, rows: 14 };
export interface IconCell { row: number; column: number }

/** Cooldowns run down in the game's 8 rounds: a slot cast in round t is ready again in round t+8. */
export const COOLDOWN_STEPS = 8;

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
/** A spell on the caster: the player, or Cassi's Issac for `partner`. */
export interface SelfAbility extends AbilityBase { kind: 'self'; partner: boolean; effect: SelfEffect }
/** A move of up to `range` king steps, landing as the game's dash does; Heart of Ruin's also `slam`s the tiles around. */
export interface DashAbility extends AbilityBase { kind: 'dash'; slam: boolean }
export type Ability = GroundAbility | UnitAbility | SelfAbility | DashAbility;

/** What the HUD shows for one ability: `step` is how many of COOLDOWN_STEPS remain covered. */
export interface AbilityState { id: string; name: string; input: string; icon: IconCell; step: number }

type Input = Pick<AbilityBase, 'button' | 'key' | 'input'>;
const CLICK: Input = { button: 0, input: 'Click' }, RCLICK: Input = { button: 2, input: 'R-Click' }, SPACE: Input = { key: ' ', input: 'Space' };
/** Barrage's: the 8 rounds at 0.75 s. */
const SPELL_COOLDOWN = 6;
/** Each champion's icon row, by sprite, in the visualiser's order; its two spells are columns 1 and 2. */
const ROW: Record<string, number> = {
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
const self = (effect: SelfEffect, partner = false) => ({ kind: 'self' as const, partner, effect });
const reset = (sprite: string, slot: 0 | 1, input: Input) => spell(sprite, slot, input, 'Attack Reset', self(resetFists));

/**
 * Abilities by champion sprite name, the attacking or signature spell on Click. Willow's heal, which takes an ally in
 * the game, heals herself.
 */
const ABILITIES: Record<string, Ability[]> = {
  ryth: [spell('ryth', 0, CLICK, 'Sky Beams', ground(rythSkyBeams, true)), reset('ryth', 1, RCLICK), DASH],
  xayah: [reset('xayah', 0, CLICK), ownDash('xayah', RCLICK)],
  prism: [
    { id: 'barrage', name: 'Barrage', button: 0, input: 'Click', icon: { row: 7, column: 2 }, cooldown: 6, range: 4, kind: 'ground', radius: 1, effect: prismBarrage },
    spell('prism', 0, RCLICK, 'Prism Beam', unit(true, true, prismBeam)),
    DASH,
  ],
  stella: [spell('stella', 1, CLICK, 'Star Shower', ground(stellarShower)), spell('stella', 0, RCLICK, 'Stellar Beam', unit(true, false, stellarBeam)), DASH],
  vendetta: [reset('vendetta', 0, CLICK), ownDash('vendetta', RCLICK)],
  marcella: [spell('marcella', 1, CLICK, 'Slash', unit(true, false, castSlash)), reset('marcella', 0, RCLICK), DASH],
  tavi: [spell('tavi', 1, CLICK, 'Sleep Arrow', unit(true, true, taviSleepArrow)), reset('tavi', 0, RCLICK), DASH],
  willow: [spell('willow', 0, CLICK, 'Heal', self(healMotes)), reset('willow', 1, RCLICK), DASH],
  ren: [spell('ren', 0, CLICK, 'Slash', unit(true, true, castSlash)), ownDash('ren', RCLICK)],
  varg: [reset('varg', 0, CLICK), spell('varg', 1, RCLICK, 'Shield', self(shieldMotes)), DASH],
  'heart-of-ruin-sprite': [ownDash('heart-of-ruin-sprite', CLICK, true), spell('heart-of-ruin-sprite', 0, RCLICK, 'Shield', self(shieldMotes))],
  // Issac walks behind Cassi, so of his kit (attack reset, dash) only the reset is his own to cast.
  cassi: [
    spell('cassi', 0, CLICK, 'Blue Blast', unit(true, false, cassiBlueBlast)),
    spell('cassi', 1, RCLICK, 'Stun Wave', unit(false, true, cassiStunWave)),
    DASH,
    spell('issac', 0, { key: 'q', input: 'Q' }, "Issac's Reset", self(resetFists, true)),
  ],
};

export function abilitiesFor(champion: string): Ability[] {
  return ABILITIES[champion] ?? [DASH];
}
