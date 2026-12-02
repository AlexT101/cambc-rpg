import type { Container, Filter, Renderer } from 'pixi.js';
import type { ArenaPanel } from '../arena/types';
import type { Atlases, Frame } from '../atlas';
import type { Change } from '../lab/changes';
import type { MarkerDirection } from '../marker';
import type { Entity, World } from '../world';
import { arenaHatch, arenaWorld, buildArena } from './arena';
import { brainVat } from './brainvat';
import { coreBuilding } from './core';
import { buildCave, caveMouth, caveWorld } from './cave';
import { buildColiseum, coliseumBuilding, coliseumWorld } from './coliseum';
import { buildHall, hallWorld } from './hall';
import { buildLab, labBuilding, labWorld } from './lab';
import { buildMuseum, museumBuilding, museumWorld } from './museum';
import { signpostBuilding } from './signpost';
import { tomeBuilding } from './tome';
import { buildWarRoom, warRoomBuilding, warRoomWorld } from './warroom';
import { buildWorkshop, workshopBuilding, workshopWorld } from './workshop';
import { buildMechanic, mechanicBuilding, mechanicWorld } from './mechanic';
import { koiPond } from './pond';
import type { ArcadeApi, Minigame } from '../minigame/types';
import { arcadeWorld, buildArcade } from './arcade';
import { arcadeHouse } from './arcadehouse';
import { buildMine, mineWorld } from './mine';
import { buildHedge, hedgeWorld } from './hedge';
import { buildDash, dashWorld } from './dash';
import { buildMirror, mirrorWorld } from './mirror';
import { buildTactics, tacticsWorld } from './tactics';
import type { Saved } from '../save';
import type { Night, RoomLight } from './night';

export interface Point { x: number; y: number }
export interface Rect { x0: number; y0: number; x1: number; y1: number }

/** Tiles visible top to bottom at zoom 1: well inside the 17-tile sight square. */
export const VIEW_TILES = 11;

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
  renderer: Renderer;
  /** The game's clock, in seconds: it runs on while play is held, for what only shows. */
  time(): number;
  /** The play clock, in seconds: the game's, stopped while play is held (a menu, dialogue, an overlay, death). */
  playTime(): number;
  /** The fight's clock, in seconds, which a boss's warnings keep: it stops while play is held (a menu, dialogue, death). */
  fightTime(): number;
  /** The iris or a beam holds the screen (coming in or going out): the play clock runs on under it. */
  busy(): boolean;
  /**
   * The level's fighters (the player's bodies, and its creatures that fight): their sprite, feet in world pixels, how
   * far faded in, facing (±1). The array and its entries are the level's own, filled again on each call: read them
   * this frame, and keep none.
   */
  fighters(): { sprite: string; frame: Frame; x: number; y: number; alpha: number; flip: number; fighter: boolean; key: object }[];
  /** Whether one of the player's bodies stands on a tile. */
  blocked(x: number, y: number): boolean;
  /** Camera kick, in tiles. */
  shake(amount: number): void;
  /** The room's entities changed: the talk prompt looks again. */
  refresh(): void;
  /** The player steps up to (true) or back from the room's minigame: its own mechanics while there. */
  engage(on: boolean): void;
  /** Names what the pointer is over in the minigame, or null. */
  hint(text: string | null): void;
  /**
   * Shows a tested change of our bot over the game (the lab's machine): the game waits until it is closed. Only over
   * open play in this room: while anything else holds the screen (a menu, dialogue, the iris or a beam) it shows
   * nothing and returns false, so the room asks again.
   */
  present(change: Change): boolean;
  /** The player's tile: where it stands, or the one it is stepping onto. */
  playerTile(): Point;
  /**
   * An arrow at a world point (`marker.ts`), until dismissed: pointing up from under a way through, say. With an `id`,
   * its dismissal is kept (`save.ts`), and one dismissed on an earlier visit never shows.
   */
  marker(at: Point, dir: MarkerDirection, id?: string): { dismiss(): void };
  /** The room's own part of the progress kept across visits (`save.ts`): its greetings given, its bests. */
  saved: Saved;
  /** Shows the fight pit's card, fight or result over the game, or none. */
  panel(p: ArenaPanel | null): void;
  /** Stands the player's body on `a` and its partner's on `b` at once, any step in flight called off (the Mirror Hall). */
  place(a: Point, b: Point): void;
  /** The player's and its partner's sprites, for the room to fade or tint, or null without a partner. */
  twins(): { a: Container; b: Container } | null;
  /** The arcade: a minigame's failure, win and results, restart and leaving; in the arcade, the cards and scoreboard. */
  arcade: ArcadeApi;
  /**
   * A dark room's light (`night.ts`), once a room: a light map over everything under `over`, its overlay and spells'
   * layer added to `over` now, so what the room adds to `over` after goes over them (put what goes between before
   * `effects`). Dark from the start, its fighters lit at their feet, unless `spec` says otherwise. Each frame night
   * falls or lifts before the room's `update`, and the light map is drawn after it, from `spec.frame`, with everything
   * where the room put it. Spells draw in its `effects`, and the fighters take its `lift` and `level` as the room's
   * `effectLayer`, `fighterFilter` and `darkness`, where the room doesn't give its own.
   */
  light(spec: RoomLight): Night;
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
  /** A filter for the fighters' bodies (the player's and a boss's), if the room's light calls for one now. */
  fighterFilter?(): Filter | null;
  /** How dark the room is now, 0 to 1. */
  darkness?(): number;
  /** Night falls (a fight's last stage) or lifts; `instant` for a fresh fight. */
  night?(on: boolean, instant?: boolean): void;
  /** The fight is won: the room's prize arrives. */
  trophy?(): void;
  /**
   * The fight was won on an earlier visit (`save.ts`): its prize stands from the start, and what it opened is open,
   * with none of the arrival's show. Called once, as the room is built, in place of a boss.
   */
  won?(): void;
  /**
   * A moment the camera frames along with the player, as it does a boss (world pixels), or null. `weight` is how far
   * the view goes from the player toward it: half by default, 1 centres it.
   */
  focus?(): { x: number; y: number; weight?: number } | null;
  /**
   * Where the view rests while the player stands at a point (world pixels), for a room that steers it by place rather
   * than by moment: its centre and its zoom over the player's own, in place of `camera`'s hold and margin. Keep it a
   * smooth function of the point: the camera eases toward it as toward the player, so it glides as the player walks
   * and settles when they stop.
   */
  view?(player: Point): { x: number; y: number; zoom: number };
  /** Walls block sight here, as outdoors: the player can only target what it can see. */
  sight?: boolean;
  /** A fight here is over and a fresh one waits: whatever it left in the room goes. */
  reset?(): void;
  /** E on an entity that is the room's own to handle (a minigame's table): whether it took it. */
  use?(e: Entity): boolean;
  /** At the minigame: the pointer, at a world pixel (`button` the one pressed, `buttons` those held). */
  pointer?(kind: 'down' | 'move' | 'up', x: number, y: number, button: number, buttons: number): void;
  /** Step back from the minigame. */
  leave?(): void;
  /** The button at the minigame that steps back from it (`leave`), for players who don't think to walk away. */
  leaveLabel?: string;
  /** At the minigame: a second button, opposite the leave button, that runs it again (`again`). */
  againLabel?: string;
  again?(): void;
  /** At the minigame: what the camera frames. */
  frame?(): MinigameFrame | null;
  /** What `present` showed was closed. */
  dismissed?(): void;
  /** An entity's dialogue (its `lines`, shown when `use` declined it) was closed. */
  talked?(e: Entity): void;
  /** At the minigame: a choice made in its panel over the game (a side backed, the next fight, leaving). */
  act?(action: string): void;
  /** An arcade minigame (`minigame/types.ts`): the arcade runs its champion, failure, restart, leaving and results. */
  minigame?: Minigame;
}

/** A minigame's framing, world pixels: what must show, and what a screen large enough frames instead. */
export interface MinigameFrame { show: Rect; fill: Rect }

/**
 * Rooms: levels of their own, each a world with no land link to any other, reached through a door on an entity
 * (`Entity.door` names the room) and left through its world's exits. Built on first entry.
 */
export const ROOMS: Record<string, { world(): World; build(ctx: RoomContext): RoomScene }> = {
  coliseum: { world: coliseumWorld, build: buildColiseum },
  museum: { world: museumWorld, build: buildMuseum },
  cave: { world: caveWorld, build: buildCave },
  warroom: { world: warRoomWorld, build: buildWarRoom },
  lab: { world: labWorld, build: buildLab },
  hall: { world: hallWorld, build: buildHall },
  arena: { world: arenaWorld, build: buildArena },
  workshop: { world: workshopWorld, build: buildWorkshop },
  mechanic: { world: mechanicWorld, build: buildMechanic },
  arcade: { world: arcadeWorld, build: buildArcade },
  mine: { world: mineWorld, build: buildMine },
  hedge: { world: hedgeWorld, build: buildHedge },
  dash: { world: dashWorld, build: buildDash },
  mirror: { world: mirrorWorld, build: buildMirror },
  tactics: { world: tacticsWorld, build: buildTactics },
};

/**
 * A building's body (sorted with the sprites), its shadow (on the ground, under them) and any pieces sorted apart from
 * its body, each by its own zIndex (the pond's reeds); `update` runs each frame outdoors, with the player's feet and
 * the view. `box`, where given, holds all its body and shadow ever draw (world pixels); without one, `Game` takes
 * their bounds as built, two tiles round. Outdoors, while a building with `update` has its box out of view, its body's
 * and shadow's children are out of the scene (`Game.cullBuildings`); its update runs on regardless.
 */
type Building = (e: Entity) => { body: Container; shadow: Container; props?: Container[]; box?: ViewRect; update?(time: number, player: Point, view: ViewRect): void };
/** The world in view (world pixels), as `Game` measures it: what a building's update may skip outside. */
export interface ViewRect { x0: number; y0: number; x1: number; y1: number }

/**
 * A building whose parts come and go (the lab's arcs shown one at a time, the cave mouth's glints added and
 * destroyed, the brain in a vat's bubbles, sparks and frames), as its own render group, so they rebuild its own few
 * sprites' draw order rather than the islands'. The rest stay plain, so their sprites batch with the blades round them.
 */
const grouped = (build: Building): Building => e => { const b = build(e); b.body.isRenderGroup = true; return b; };

/** Buildings drawn in place of a character sprite, by `Entity.sprite`: a body sorted with the sprites and a ground shadow. */
export const BUILDINGS: Record<string, Building> = {
  coliseum: coliseumBuilding,
  museum: museumBuilding,
  cave: grouped(caveMouth),
  warroom: warRoomBuilding,
  lab: grouped(labBuilding),
  signpost: signpostBuilding,
  tome: tomeBuilding,
  arena: arenaHatch,
  workshop: workshopBuilding,
  brainvat: grouped(brainVat),
  mechanic: mechanicBuilding,
  pond: koiPond,
  core: coreBuilding,
  arcade: arcadeHouse,
};
