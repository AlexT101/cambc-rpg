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
import { buildMine, type MinePack, mineWorld } from './mine';
import { buildHedge, hedgeWorld } from './hedge';
import { buildDash, dashWorld } from './dash';
import { buildMirror, mirrorWorld } from './mirror';
import { buildTactics, tacticsWorld } from './tactics';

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
  /** The game's clock, in seconds. */
  time(): number;
  /** The fight's clock, in seconds, which a boss's warnings keep: it stops while play is held (a menu, dialogue, death). */
  fightTime(): number;
  /** The level's creatures and props: their sprite, feet in world pixels, how far faded in, facing (±1), and whether it fights. */
  bodies(): { sprite: string; frame: Frame; x: number; y: number; alpha: number; flip: number; fighter: boolean }[];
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
  /** Puts the player back at the room's entry, as on coming in. */
  respawn(): void;
  /** An arrow at a world point (`marker.ts`), until dismissed: pointing up from under a way through, say. */
  marker(at: Point, dir: MarkerDirection): { dismiss(): void };
  /** Shows the fight pit's card, fight or result over the game, or none. */
  panel(p: ArenaPanel | null): void;
  /** In a twin room: stands Cassi and Issac on these tiles at once, any step in flight called off. */
  place(a: Point, b: Point): void;
  /** In a twin room: Cassi's and Issac's sprites, for the room to fade or tint, or null elsewhere. */
  twins(): { a: Container; b: Container } | null;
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
  /** The player came into the room (true) or left it (false). */
  enter?(on: boolean): void;
  /**
   * A descent (the Deep Mine): floors laid out one at a time in the room's own world, whose monsters Game puts in,
   * wakes by nearness and walks after the player. Clearing a floor's monsters calls `clear`; its ladder and altar are
   * the world's entities `mine-ladder` and `mine-altar`, which Game takes on E (the ladder also by walking into it).
   */
  mine?: {
    readonly floor: number;
    /** Past the top: the champion is locked. */
    readonly running: boolean;
    readonly status: { floor: number; run: number; best: number; message: string };
    /** Floor n laid out, the world's tiles, entities and exits replaced: where the player stands, and the packs to put in. */
    lay(n: number): { entry: Point; packs: MinePack[] };
    /** Every monster on the floor is dead: the ladder, and on an altar floor the altar, rise away from the player. */
    clear(player: Point): void;
    /** Gems a cleared pack paid: the run's score. */
    loot(gems: number): void;
    /** The run's score banked into the session's best; returns it. */
    bank(): number;
    died(): void;
  };
  /**
   * A sneaking minigame (the Hedge Garden): the player is `champion` while here, attacks and spells do nothing, it
   * can't step while `held`, and R calls `restart`.
   */
  stealth?: { champion: string; held(): boolean; restart(): void };
  /**
   * A course where the dash comes back only on breaking a camp (the Dash Gauntlet): its world's camps stand as units,
   * break in one hit, pay nothing, ready the champion's spells as Vendetta's passive does, and regrow after `regrow`
   * seconds. The player is `champion` while here; R or Backspace calls `restart` after putting it back at the entry.
   */
  gauntlet?: { champion: string; regrow: number; restart(): void; readonly status: { state: string; time: number; best: number } };
  /**
   * A room where the player is Cassi & Issac walking mirrored (the Mirror Hall): it takes each held step in place of
   * the usual walking, and keys of its own; attacks and spells do nothing there.
   */
  twin?: {
    /** On entry: the level starts again, and where the two stand. */
    enter(): { a: Point; b: Point };
    /** Cassi's step (dx, dy): where both land, or null if neither moves. */
    step(dx: number, dy: number): { a: Point; b: Point } | null;
    /** The step has landed. */
    landed(): void;
    /** A key pressed (lowercase): whether the room took it. */
    key(k: string, repeat: boolean): boolean;
  };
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
};
