import type { Point, Rect } from '../rooms';

/**
 * The arcade's minigames: one interface for every game (`RoomScene.minigame`), the arcade's side of it
 * (`RoomContext.arcade`), and each game's card. Game (`Game.ts`) and the arcade (`minigame/arcade.ts`) do the rest
 * the same way for every game:
 *
 * - **Champion:** coming in, the player becomes `champion` (or keeps its own); leaving gives the one before back.
 * - **C and combat:** `combat` turns attacks, spells and the ability bar on; C works only where `canChoose` says.
 * - **Restart:** the game-over overlay's Restart button, or the game's own key calling `arcade.restart()`: the
 *   player's bodies whole again at the level's start, abilities ready, and `start(true)`.
 * - **Failure:** the game calls `arcade.fail` (dying in a fight does it for the game): the game-over overlay, never the
 *   world's death screen.
 * - **Leaving:** Escape, an exit tile or T mid-game asks "Exit Minigame?" first; after `arcade.win`, or on the
 *   game-over overlay, it leaves at once. Leaving lands in the arcade, in front of the game's cabinet.
 * - **Results:** `arcade.win(levels)` and `arcade.progress(levels)` report levels completed; the scoreboard keeps each
 *   game's best for the session.
 *
 * A game's own rules stay in its own files. Room-wide mechanics only Game can run (walking replaced, camps as
 * breakable targets, monsters that chase) are the optional fields at the end, each used by one game today.
 */

/** A game as the arcade shows it before it is built: its cabinet's card and its scoreboard line. */
export interface MinigameInfo {
  /** Its room's name in `ROOMS` (and `?room=`). */
  id: string;
  title: string;
  /** The cabinet's card: one sentence on what the game is, under its name. */
  blurb: string;
  /** How to play, a line each: shown on coming into the game, over its map, before play starts. */
  rules: string[];
  /** What the scoreboard counts: "levels" unless the game says otherwise (the Deep Mine's "floors"). */
  unit?: string;
  /**
   * How many levels it has (1 if unset). With more than one, the card's dropdown lists them, each unlocked once the
   * one before is won this session, and a win offers the next. A game reads the level to lay out from `ArcadeApi.level()`.
   */
  levels?: number;
}

/** Where the player stands at a level's start: a tile, its facing, and a partner's own tile (Issac's), if placed. */
export interface Placement { x: number; y: number; facing?: number; partner?: Point }

export interface Minigame {
  /** The champion it is played as; none keeps the player's own. */
  champion?: string;
  /** Basic attacks and spells work, and the ability bar shows. */
  combat: boolean;
  /** Whether C may change champion now. By default, only where `champion` is unset. */
  canChoose?(): boolean;
  /**
   * The level from its beginning, its HUD shown: on coming in (`again` false) and on every restart. Where the player
   * stands, if not the room's entry.
   */
  start(again: boolean): Placement | void;
  /** The player has left the room: the game hides its HUD. */
  stop(): void;
  /** The player died in a fight: the game may `fail` with its own words, or the overlay reads GAME OVER. */
  died?(): void;
  /** One of the game's own keys (lowercase), before the world's: whether it took it. */
  key?(k: string, repeat: boolean): boolean;
  /** The player can't step now (a caught player waiting for the overlay). */
  held?(): boolean;
  /** Whether leaving now would lose anything, so "Exit Minigame?" asks first (true if unset; the Deep Mine's top floor isn't). */
  atStake?(): boolean;
  /**
   * The level's whole map (world pixels), for a game whose map doesn't fit its play view: a new map opens on all of
   * it, held under the rules, then the view eases in to play (`Game.survey`). Read after `start`, and for the Deep
   * Mine after each floor is laid.
   */
  overview?(): Rect;

  // ------------------------------------------------ room-wide mechanics, run by Game

  /**
   * Walking replaced (the Mirror Hall, as Cassi & Issac): for a held step (dx, dy), where the player's body (`a`) and
   * its partner's (`b`) land, or null if neither moves; `landed` once the step is done. Place both at once with
   * `RoomContext.place`.
   */
  step?(dx: number, dy: number): { a: Point; b: Point } | null;
  landed?(): void;
  /**
   * Camps in the room's world stand as targets (the Dash Gauntlet): each breaks in one hit, pays nothing, readies the
   * champion's spells as Vendetta's passive does a kill, and regrows after `regrow` seconds. The `spent` abilities (by
   * id) start spent and never come back on their own cooldown. With `fall`, a dash lands exactly where it is aimed (the
   * held way's tile, or the clicked one, pulled in to its reach) rather than on the free tile nearest it: aimed over a
   * hole, the champion lands in it and sinks, and the game's `landed` finds the player on a hole.
   */
  breakables?: { regrow: number; spent: string[]; fall?: boolean };
  /**
   * A descent (the Deep Mine): floors laid out one at a time in the room's own world, whose monsters Game puts in,
   * wakes by nearness (`wake` tiles) and walks after the player (a step taking `step[sprite]` seconds). Clearing a
   * floor's monsters calls `clear`; its ladder and altar are the world's entities `mine-ladder` and `mine-altar`, which
   * Game takes on E (the ladder also by walking into it), the ladder healing `ladderHeal` of each body's health.
   * Floor 0 is laid at every start.
   */
  descent?: {
    readonly floor: number;
    readonly wake: number;
    readonly step: Record<string, number>;
    readonly ladderHeal: number;
    /** Floor n laid out, the world's tiles, entities and exits replaced: where the player stands, and the packs to put in. */
    lay(n: number): { entry: Point; packs: MinePack[] };
    /** Every monster on the floor is dead: the ladder, and on an altar floor the altar, rise away from the player. */
    clear(player: Point): void;
    /** Gems a cleared pack paid: the run's score. */
    loot(gems: number): void;
    /** The run's score banked into the session's best. */
    bank(): void;
    /** The champion in play, by sprite (both of Cassi & Issac's), told each frame. */
    play?(sprites: string[]): void;
    /** A champion's Health, Strength and Focus (by sprite), grown by the run's shards, in the game's units. */
    stats?(sprite: string): { health: number; strength: number; focus: number };
    /** A champion's blow of `damage` (the game's units) on a monster, as a share of the camp's own health. */
    dealt?(monster: string, damage: number): number;
    /** A monster's blow on a champion (by sprite), as a share of the champion's max health. */
    taken?(monster: string, sprite: string): number;
    /** The run's gems, which the champion carries in the mine (Prism's Focus) and never takes out of it. */
    readonly gems?: number;
  };
}

/** A pack of the Deep Mine's monsters: one sprite on joined tiles, health and damage over the camp's own. */
export interface MinePack { sprite: string; tiles: Point[]; hp: number; dmg: number }

/** The arcade, as a room sees it (`RoomContext.arcade`). */
export interface ArcadeApi {
  /** The game is lost: the game-over overlay, `text` in red with `detail` under it, and Restart. Once until a restart. */
  fail(text: string, detail?: string): void;
  /** The level being played, from 0: set by the card's dropdown and Next Level, 0 when entered by URL. */
  level(): number;
  /**
   * The current level is won: it counts as completed, leaving needs no confirmation until the next restart, and after
   * a beat the win overlay shows `lines` with Next Level (if there is one), Replay and Exit.
   */
  win(lines?: string[]): void;
  /** A game without levels (the Deep Mine): its score this run, `levels` (floors banked). */
  progress(levels: number): void;
  /** Starts the level again, as the game-over overlay's Restart does. */
  restart(): void;
  /** Asks to leave the game, as Escape does. */
  leave(): void;
  /** In the arcade: a cabinet's card (`MinigameInfo.id`): its name, its blurb, a level dropdown and Play, which goes into the game. */
  cabinet(id: string): void;
  /** In the arcade: the scoreboard. */
  scoreboard(): void;
  /** Each game and its levels completed this session (the Deep Mine's best floors banked; 0 where none). */
  scores(): { info: MinigameInfo; levels: number }[];
}
