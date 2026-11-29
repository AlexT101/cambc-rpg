import type { Container, Renderer } from 'pixi.js';
import type { Atlases } from '../atlas';
import type { Telegraphs } from '../combat/telegraph';
import type { Entity, World } from '../world';
import { buildColiseum, coliseumBuilding, coliseumWorld } from './coliseum';

export interface Point { x: number; y: number }
export interface Rect { x0: number; y0: number; x1: number; y1: number }

/** What a room builds its scene into: its world and the level's layers, back to front. */
export interface RoomContext {
  atlases: Atlases;
  world: World;
  /** Under the shadows and sprites: the room's ground and its light pools. */
  ground: Container;
  shadows: Container;
  /** Depth-sorted by zIndex: the feet's y in world pixels, as outdoors. */
  sorted: Container;
  /** Over the sprites, under the health bars: what lights or darkens the whole room. */
  over: Container;
  /** The level's ground warnings, and the fight's clock they run on. */
  telegraphs: Telegraphs;
  fightTime(): number;
  renderer: Renderer;
  /** The game's clock, in seconds. */
  time(): number;
  /** The level's creatures and props: their sprite, feet in world pixels, and how far faded in. */
  bodies(): { sprite: string; x: number; y: number; alpha: number }[];
  /** Whether one of the player's bodies stands on a tile. */
  blocked(x: number, y: number): boolean;
  /** Camera kick, in tiles. */
  shake(amount: number): void;
  /** The room's entities changed: the talk prompt looks again. */
  refresh(): void;
}

export interface RoomScene {
  /** Where its door from outside leads. */
  entry: { x: number; y: number; facing: number };
  /**
   * The camera's centre stays in `hold` (world pixels), so the room's middle fills the view, except to keep the
   * player `margin` world pixels inside the view's edges; it never shows past `bounds` unless the view is larger.
   */
  camera: { hold: Rect; margin: number; bounds: Rect };
  update(f: { dt: number; time: number; view: { x0: number; y0: number; x1: number; y1: number }; player: Point }): void;
  /** The player landed a blow or cast: a room with an audience reacts. */
  cheer?(): void;
  /** Something big happened in a fight (a boss's arrival, a knockout): the whole crowd rises in a wave. */
  roar?(): void;
  /** Tiles a boss may stand on: the fighting floor, not the ways out. */
  arena?(x: number, y: number): boolean;
  /** Where spells draw, if not with the sprites: over a dark room, so they show as its light. */
  effectLayer?(): Container | null;
  /** Night falls (a fight's last stage) or lifts; `instant` for a fresh fight. */
  night?(on: boolean, instant?: boolean): void;
  /** The fight is won: the room's prize arrives. */
  trophy?(): void;
  /** A moment the camera frames along with the player, as it does a boss (world pixels), or null. */
  focus?(): { x: number; y: number } | null;
}

/**
 * Rooms: levels of their own, each a world with no land link to any other, reached through a door on an entity
 * (`Entity.door` names the room) and left through its world's exits. Built on first entry.
 */
export const ROOMS: Record<string, { world(): World; build(ctx: RoomContext): RoomScene }> = {
  coliseum: { world: coliseumWorld, build: buildColiseum },
};

/** Buildings drawn in place of a character sprite, by `Entity.sprite`: a body sorted with the sprites and a ground shadow. */
export const BUILDINGS: Record<string, (e: Entity) => { body: Container; shadow: Container; update?(time: number): void }> = {
  coliseum: coliseumBuilding,
};
