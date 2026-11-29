import type { Container } from 'pixi.js';
import type { Atlases } from '../atlas';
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
  /** The game's clock, in seconds. */
  time(): number;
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
