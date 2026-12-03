import { Application, Container, Graphics, GraphicsContext, RenderTexture, Sprite, Texture, TilingSprite, UPDATE_PRIORITY, type WebGLRenderer } from 'pixi.js';
import { fixed, mover, resetDepths, settleDepths } from './zorder';
import { prewarm, settle as settleLinks } from './prewarm';
import { attachRenderer } from './pixi-internals';
import { Atlases, type Frame } from './atlas';
import { B, Foliage } from './foliage';
import { FogOfWar } from './fog';
import { computeFov } from './fov';
import { bakeGround, groundKey, loadBakedGround, toCanvas, type BakedGround } from './ground';
import { clamp, lerp, periodicFbm } from './noise';
import { buildCliffs, buildWalls, buildWallShadows } from './terrain';
import { Body, contentBounds } from './breath';
import { BASE_HEALTH, champion, STATS } from './champions';
import { DeathScene } from './death';
import {
  abilitiesFor, COOLDOWN_STEPS, ROUND, type Ability, type AbilityState, type AttackAbility, type DashAbility, type GroundAbility, type SelfAbility, type UnitAbility,
} from './abilities';
import { chirp, dashTrail, DASH_MOTION, IMPACT_SHAKE, MELEE_RAM, voiced, type Effect, type EffectContext, type Origin, type Point } from './effects';
import { CAMP_ATTACKS, ruinSlam, shieldBubble, StunOrbit, VOICES, voiceRate, type Caster } from './spells';
import { HEALTH_BAR, HealthBar, settle, type Health } from './health';
import { ART_RES, CLIFF_ROWS, LandMask } from './landmask';
import { clipToLand, landTexture, type LandTexture } from './landsheet';
import { liftBody } from './lift';
import { FOOT_OFFSET, footSize, footTexture } from './fx/pixel';
import { AUTUMN, BARREN, SLATE, SNOW, THEMES, type Theme } from './themes';
import { createFx, parseFx, type FxFrame, type FxLayers, type FxModule, type FxUnit, type MoveKind } from './fx';
import { generateWorld, Tile, type Entity, type Portal, type World } from './world';
import { Iris } from './iris';
import type { Change } from './lab/changes';
import { Marker, type MarkerDirection } from './marker';
import { BUILDINGS, ROOMS, VIEW_TILES, type MinigameFrame, type Rect, type RoomContext, type RoomScene, type ViewRect } from './rooms';
import type { ArenaPanel } from './arena/types';
import type { CaveScene } from './rooms/cave';
import { Night } from './rooms/night';
import { Arcade } from './minigame/arcade';
import type { Minigame } from './minigame/types';
import { FISH_PLAQUE, fishMemento, type Memento } from './rooms/mementos';
import { BattleCats } from './combat/battlecats';
import { BUSH_HIDE, bushCluster, cheb, Foe, knob, sees, type Arena, type Boss, type BossBar, type Reveal, type Target } from './combat/boss';
import { abilityDamage } from './combat/damage';
import { Fish } from './combat/fish';
import { Mite } from './combat/mite';
import { DANGER, lineTiles, onTiles, Telegraphs } from './combat/telegraph';
import { channelRing } from './combat/visuals';
import { Beam, BEAM_IN, BEAM_OUT, type BeamPose } from './teleport';
import { Strays } from './strays';
import { Tour } from './tour';
import { Ward } from './ward';
import { GLYPH, Tribute } from './tribute';
import { DEV } from '../dev';
import { sound } from '../audio/sound';
import { fatal, onFatal, watchFrames } from '../fatal';
import { onRatio } from '../ui/cursor';
import { keyName, keyOf, layoutReady } from '../keys';
import { packBits, progress, savedFor, unpackBits } from './save';
import { sheetUrl } from '../visualiser';

const VOID_COLOR = 0x0d0e12;
/** The showcase's view: tiles across the screen's shorter side, and its pan in tiles a second. */
const SHOWCASE_TILES = 13, SHOWCASE_SPEED = 0.33;
/** Sight is a circle, closer than the game's 17-tile square, so the fog shows on screen. */
const SIGHT_RADIUS = 7.5;
/** A straight step crosses its tile in this many ms; a diagonal in DIAGONAL_MS. */
const STEP_MS = 200, DIAGONAL_MS = STEP_MS * 1.3;
/**
 * A hop's ms, the walk's one beat, straight or diagonal: a straight step's tile is crossed sooner than its hop, so the
 * bounce and the footsteps keep the same tempo whichever way the body goes, and on a diagonal each hop is a tile.
 */
const HOP_MS = DIAGONAL_MS;
/**
 * Every boss blow on the player's bodies is this much harder than its script's figure: the fights' difficulty knob
 * (`?dmg=`), set from playtests.
 */
const BOSS_DAMAGE = knob('dmg', 1.4);
/** How dark the shadow under a body's feet is. */
const FOOT_ALPHA = 0.32;
/** Seconds per breath for creatures standing still. */
const BREATH_PERIOD = 3.2;
/** Camps, which the game's area spells hit; the monsters among them also flinch red. */
const CAMPS = new Set(['wolf', 'elk', 'golem-sprite', 'monolith', 'gem-cluster', 'gold-cluster']);
/** The monsters' Strength and range, from the game's stats. */
const MONSTER_STATS: Record<string, { strength: number; range: number }> = {
  wolf: { strength: 20, range: 3 }, elk: { strength: 60, range: 4 }, 'golem-sprite': { strength: 120, range: 4 }, monolith: { strength: 200, range: 5 },
};
const MONSTERS = new Set(Object.keys(MONSTER_STATS));
/** Gems each camp pays when its group is cleared, from the game's stats. */
const CAMP_GEMS: Record<string, number> = { wolf: 4, elk: 15, 'golem-sprite': 36, 'gem-cluster': 7, monolith: 200 };
/** And gold. */
const CAMP_GOLD: Record<string, number> = { wolf: 40, elk: 90, 'golem-sprite': 160, 'gold-cluster': 20, monolith: 300 };
/** The pink and gold of the bits flying to the champion. */
const GEM_COLOR = 0xff9df2, GOLD_COLOR = 0xffd56a;
const PRISM_FOCUS = STATS.prism.focus;
/** Camps whose attacks are warned and dodgeable (see `slowAttack`): seconds of windup, and whether a line. */
const SLOW_ATTACKS: Record<string, { windup: number; line: boolean }> = {
  'golem-sprite': { windup: 0.6, line: false }, monolith: { windup: 0.7, line: true },
};
/** An awake monster sleeps after this many camp phases in a row with no champion in its range. */
const SLEEP_PHASES = 2;
/** The monsters as the death screen names them, and what it says they did, a different verb each death. */
export const MONSTER_NAMES: Record<string, string> = { wolf: 'wolf', elk: 'elk', 'golem-sprite': 'golem', monolith: 'monolith' };
/** Each monster's voice, as a pitch on the shared monster sounds: the wolf's highest, the monolith's lowest. */
const MONSTER_PITCH: Record<string, number> = { wolf: 1.2, elk: 0.95, 'golem-sprite': 0.75, monolith: 0.62 };
/** Each island's bed, by its theme (the heartland's meadow for any other). */
const ISLAND_BEDS = new Map<Theme, string>([[SNOW, 'amb-snow'], [AUTUMN, 'amb-autumn'], [BARREN, 'amb-barren'], [SLATE, 'amb-slate']]);
/**
 * Each room's bed, by level name; minigames borrow the place they stand for. A room not named has none. The war room,
 * workshop and Tactics Table share a fire; the lab and arcade a hum; the Combat Arena the coliseum's crowd, the garage
 * the night outside.
 */
const ROOM_BEDS: Record<string, string> = {
  coliseum: 'amb-coliseum', arena: 'amb-coliseum', museum: 'amb-museum', cave: 'amb-cave', mine: 'amb-cave',
  warroom: 'amb-fire', workshop: 'amb-fire', tactics: 'amb-fire', lab: 'amb-hum', arcade: 'amb-hum', hall: 'amb-hall',
  mechanic: 'amb-night', hedge: 'amb-meadow', dash: 'amb-barren', mirror: 'amb-ether',
};
/** Seconds a new island's theme must hold under the player before its bed takes over: seams speckle tile by tile. */
const BED_HOLD = 1.2;
/** Each bed's music: the island's by its theme, the cave's below ground, one set for the rooms. */
const BED_MUSIC: Record<string, string> = {
  'amb-meadow': 'music-meadow', 'amb-autumn': 'music-autumn', 'amb-snow': 'music-snow', 'amb-slate': 'music-snow',
  'amb-barren': 'music-mesa', 'amb-cave': 'music-cave',
};
/** Rooms with no music: the coliseum and arena have their crowd, the garage its night. Nor is there any in a boss fight. */
const NO_MUSIC = new Set(['coliseum', 'arena', 'mechanic']);
/** A boss's sounds against the player's own: a little under them, so the player's casts lead. */
const FOE_GAIN = 0.8;
/** The gem and gold clusters' sound as struck (louder as one breaks). */
const CLUSTER_SOUNDS: Record<string, string> = { 'gem-cluster': 'cluster-gem', 'gold-cluster': 'cluster-gold' };
export const VERBS = ['killed', 'eviscerated', 'demolished', 'obliterated', 'flattened', 'pulverized', 'annihilated', 'vanquished', 'wrecked', 'destroyed'];
/** A stun takes the target's next turn; its stars stay up a few of the cooldown's 0.75 s rounds, long enough to read. */
const STUN_SECONDS = 2.25;
/** How far, in tiles, a click may miss a camp's sprite and still target it. */
const CLICK_LEEWAY = 0.5;
/** Zoom limits: in to about 7 tiles top to bottom, out to about 18. */
const MIN_ZOOM = 0.6, MAX_ZOOM = 1.6;
/** The farthest a fight eases the view out to keep a boss in it. */
const FIGHT_ZOOM = 0.62;
/** Seconds the view takes to glide out to a minigame's framing, and back. */
const FRAME_GLIDE = 1.1;
/**
 * A minigame's new map, shown whole: seconds it holds once play may start, then seconds it takes to ease in to play,
 * quick at first and settling gently (a cubic ease-out).
 */
const SURVEY_BEAT = 0.5, SURVEY_GLIDE = 1.2;
/** How fast the camera closes on where it heads, a second: the share left after t seconds is exp(-FOLLOW t). */
const FOLLOW = 7;
/**
 * How fast a body fades toward how seen it is (a boss's body hiding, a champion in a bush in a fight), a second, as
 * FOLLOW: 18% of the way each frame at 60 Hz, at any frame rate.
 */
const FADE = -Math.log(0.82) * 60;
/** Seconds with no boss body in sight that end a fight. */
const FIGHT_LOST = 5;
/**
 * Each hit takes an eighth of a camp's health. Anything left unhurt for RECOVER seconds heals back to full; a camp
 * killed fades out over DEATH_FADE seconds and returns once its tile has been out of sight for CAMP_RESPAWN seconds.
 */
const CAMP_HIT = 1 / 8, RECOVER = 5, DEATH_FADE = 0.6, CAMP_RESPAWN = 10;
/** Seconds a dash leaves the champion untouchable: its slide and a little after. */
const DODGE = 0.25;
/** Seconds a body takes to sink into a hole a dash took it into (a minigame where dashes fall). */
const SINK_TIME = 0.5;
/** Seconds the partner (Issac) takes to notice a warning under it and step off it, about a player's reaction. */
const PARTNER_SEES = 0.35;
/** Ren's passive: a blow on him deals this times his Focus back to its attacker. */
const REN_THORNS = 0.2;
/** The other team's health bar: the visualiser's red. */
const ENEMY_COLOR = 0xe8534f;
/**
 * The teleport to Fish lands this many steps short of waking the crew, on the way in, so arriving doesn't wake it and
 * walking on does. With no crew (`?boss=0`), it wakes within FISH_WAKE of its ground: 6 of a body a tile off it.
 */
const FISH_MARGIN = 2, FISH_WAKE = 7;
/** Tiles round a teleport's landing whose fog opens at once, taking in the beam's column. */
const ARRIVAL_SIGHT = 4.5;
/** Tiles the view shows across its shorter side, out over the ward's 13x13 sight: a tile round it. */
const WARD_VIEW = 15;

export interface GameCallbacks {
  /** A boss's draft-style reveal: the game waits, paused, for `endReveal`. */
  onReveal?(reveal: Reveal): void;
  /** The boss bar, or null when no fight is on. */
  onBoss?(bar: BossBar | null): void;
  onBanner?(title: string, subtitle?: string, victory?: boolean): void;
  /** The gems the champion carries, and its gold (whole coins, as the game's gold_count). */
  onGems?(gems: number): void;
  onGold?(gold: number): void;
  onStatus(status: string | null): void;
  onPrompt(entity: Entity | null): void;
  onInteract(entity: Entity): void;
  /** The player is at a room's minigame (the map table): its own mechanics, no attacks, the ability bar away. */
  onEngaged?(on: boolean): void;
  /** A name for what the pointer is over in a minigame, or null. */
  onHint?(text: string | null): void;
  /** In an arcade minigame or out of it: its Exit Minigame and Restart buttons show. */
  onMinigame?(on: boolean): void;
  /** A room shows a tested change of our bot (the lab's machine); `dismissed` once it is closed. */
  onPresent?(change: Change): void;
  /** The fight pit's panel over the game (its card, fight or result), or null. */
  onPanel?(panel: ArenaPanel | null): void;
  /** Called when the champion's abilities or a cooldown's step change. */
  onAbilities(abilities: AbilityState[]): void;
  /** Whether the ability bar shows: outdoors and in a boss's room, once the player has walked out past Tavi. */
  onAbilityBar?(shown: boolean): void;
  /** Called when a monster kills the champion; the game waits, paused, for `respawn`. */
  onDeath(death: Death): void;
  /** The ward is showing what it sees: the HUD steps aside until the view is back with the player. */
  onCutscene?(on: boolean): void;
}

/** "{champion} was {verb} by a {monster}." `plural` for Cassi & Issac. */
export interface Death { champion: string; plural: boolean; verb: string; monster: string; proper?: boolean }

interface Unit {
  entity?: Entity;
  sprite: Body;
  shadow: Container;
  frame: Frame;
  x: number;
  y: number;
  bob: number;
  extra?: Sprite;
  /** Lift off the ground (a step's hop) and a pixel offset (a melee lunge), both drawn but not where the unit stands. */
  hop?: number;
  nudge?: Point;
  /** Raised off the ground beaming out or in, in world pixels, over its shadow. */
  lift?: number;
  /** Set once the unit is first hurt, healed or shielded; its bar shows while it is below full health. */
  health?: Health & { hitAt: number; shieldUntil: number };
  bar?: HealthBar;
  /** A killed camp: when it died, and how long its tile has been out of sight since. */
  dead?: { at: number; unseen: number };
  /** A camp's group, itself included: the camps cardinally connected to it, which wake together. */
  group?: Unit[];
  /** An awake monster: camp phases in a row with no champion in range, and `fresh` for the phase after it woke. */
  awake?: { quiet: number; fresh: boolean };
  /** A boss's body, which its script moves. */
  foe?: Foe;
  /** A Deep Mine camp: its health and damage over the camp's own. It walks after the player and never sleeps again. */
  tough?: { hp: number; dmg: number };
}

/** An entry of a room's `fighters()`. */
type LitFighter = ReturnType<RoomContext['fighters']>[number];
/** A level with none of the player's bodies. */
const NO_UNITS: readonly Unit[] = [];

type Move = { fx: number; fy: number; tx: number; ty: number; t: number; dur: number; dash?: boolean };

/**
 * A body's hop, on its own beat rather than its steps' (HOP_MS): `phase` counts hops, its fraction how far through one,
 * 0 on the ground. Walking, it runs a hop per HOP_MS; stopped (or dashing) mid-hop, it comes down three times as
 * fast where it stands.
 */
class Gait {
  phase = 0;
  get airborne() { return this.phase % 1 > 0; }
  /** Height through the hop, 0 to 1. */
  get bounce() { return Math.sin(Math.PI * (this.phase % 1)); }
  /** Advances the hop; true in the frame it lands. */
  update(dt: number, walking: boolean): boolean {
    if (!walking && !this.airborne) return false;
    const before = Math.floor(this.phase);
    this.phase += (dt * 1000) / (walking ? HOP_MS : HOP_MS / 3);
    if (Math.floor(this.phase) === before) return false;
    if (!walking) this.phase = Math.floor(this.phase);
    return true;
  }
  ground() { this.phase = 0; }
}

/**
 * A place the player can be: the islands outdoors, or a room. Each has its own world, layers, units and sight;
 * only the one the player is in is shown and updated.
 */
interface Level {
  name: string;
  world: World;
  view: Container;
  sorted: Container;
  shadows: Container;
  /** Health bars, over the fog. */
  bars: Container;
  units: Unit[];
  explored: Uint8Array;
  visible: Uint8Array;
  /** Outdoors only: rooms are lit throughout. */
  fog?: FogOfWar;
  room?: RoomScene;
  /** Ground warnings, under the sprites. */
  telegraphs: Telegraphs;
  boss?: Boss;
  /** Its boss was beaten on an earlier visit (`save.ts`), so it has none: a boss's room still, as one beaten now is. */
  beaten?: boolean;
  /** A dark room's light (`RoomContext.light`), stepped round the room's update (`updateRoom`). */
  night?: Night;
}

/** Seconds from a win outdoors to its memento's arrival: once the victory banner has cleared. */
const PRIZE_AFTER = 6.2;
/** Seconds the iris takes to close, stays shut, and takes to open when changing levels. */
const IRIS_CLOSE = 0.5, IRIS_HOLD = 0.12, IRIS_OPEN = 0.6;
/** Milliseconds a lost WebGL context is waited for before play is taken to have failed. */
const CONTEXT_WAIT = 5000;
/** The backbuffer's device pixels to a CSS pixel: the screen's, at most 2. */
const density = () => Math.min(2, window.devicePixelRatio || 1);

export class Game {
  private app = new Application();
  private destroyed = false;
  /** Play failed (`halt`). */
  private halted = false;
  private unfatal: () => void = () => {};
  /** The WebGL context is lost (`onContextLost`), and the timer that gives up waiting for it (`waitForContext`). */
  private contextLost = false;
  private contextWait: ReturnType<typeof setTimeout> | null = null;
  /** Stops following the screen's density (`refit`). */
  private unratio: () => void = () => {};
  /** Frames the ticker has run the world for, and whether it has started to (`watchFrames`). */
  private frames = 0;
  private ticking = false;
  private atlases!: Atlases;
  private foliage!: Foliage;
  private camera = new Container();
  private outdoor!: Level;
  private level!: Level;
  private levels = new Map<string, Level>();
  /** The void behind everything: its colour and glow outdoors, tinted black in a room to meet the rooms' black edges. */
  private backdrop!: Sprite;
  /** A change of level under way: where to, and how far through the iris. */
  private travel: { to: () => Portal; t: number; switched: boolean } | null = null;
  /** A teleport under way: where to, seconds into its phase, whether it has landed yet, and its beams (one a body). */
  private beaming: { to?: () => Portal; swap?: string; t: number; switched: boolean; beams: Beam[] } | null = null;
  /** Where the teleport to Fish lands: on the walk in from the spawn, just short of waking the crew. */
  private fishSpot: Point | null = null;
  /** Black, as every wipe goes into or out of a room, and a room's edges are black. */
  private iris = new Iris(0x000000);
  /**
   * Outdoor buildings' own motion. Each keeps running out of view, so it is just as it would be on coming back, but
   * what its body and shadow hold is taken out of the scene meanwhile (`away`), and Pixi neither walks nor draws it.
   * `box` bounds what they can draw: the building's own (`Building`), or else its body's and shadow's bounds as built,
   * two tiles round for what flies off them.
   */
  private buildings: { update: (time: number, player: Point, view: ViewRect) => void; parts: Container[]; box: ViewRect; away: Container[][] | null }[] = [];
  /** The cats asleep by the cave mouth. */
  private strays?: Strays;
  /** The ward on the start's neck, which flies off to show the museum, and how many tiles of its sight it has cleared. */
  private ward?: Ward;
  private wardSeen = 0;
  private player!: Unit;
  private zoom = 1;
  private cam = { x: 0, y: 0 };
  private keys = new Set<string>();
  /** For testing (P): bosses hold still and stop attacking, their clock stopped; they still take hits. */
  private bossFrozen = false;
  private move: Move | null = null;
  /** Issac, walking a step behind Cassi. */
  private partner: { unit: Unit; tile: { x: number; y: number }; facing: number; move: Move | null; breath: number; gait: Gait } | null = null;
  private champ = 'Prism';
  private tile = { x: 0, y: 0 };
  private facing = 1;
  private time = 0;
  /** The player's breath, in cycles: it only advances while standing, so a step holds the breath where it is. */
  private playerBreath = 0;
  /** The player's hop, apart from its steps (see HOP_MS). */
  private gait = new Gait();
  /** What holds play (an overlay, the death screen, a reveal), so one closing doesn't resume play under another. */
  private pauses = new Set<string>();
  private get paused() { return this.pauses.size > 0; }
  private prompt: Entity | null = null;
  /** The prompt's words as shown: the altar's read "Tribute" while there are gems to give it. */
  private promptLabel: string | null = null;
  /**
   * Arrows over what is worth pressing E on, each until the player first does, and under ways through a room shows
   * (keyed by the room's handle), on whichever level each stands.
   */
  private markers = new Map<object, Marker>();
  /** The arrows whose dismissal is kept (`save.ts`), by what they mark. */
  private markerIds = new Map<object, string>();
  /** Where the player last stood outdoors, kept as where play picks up (`save.ts`) while it is in a room. */
  private outdoorTile = { x: 0, y: 0 };
  /** What this game hands the save to read as it writes, taken back on `destroy`. */
  private unsave: (() => void)[] = [];
  exportGround?: () => { key: string; url: string }[];
  private fogEnabled = true;
  private clouds!: TilingSprite;
  private motes: { g: Graphics; x: number; y: number; vx: number; vy: number; phase: number; depth: number }[] = [];
  private sparkles: { g: Graphics; x: number; y: number; life: number; vy: number }[] = [];
  /**
   * Each cluster's sparkles, lit or spent (transparent), in a render group of their own at its depth in the sorted
   * layer, the lit ones in the order they were lit.
   */
  private sparkleGroups = new Map<Unit, Container>();
  private litSparkles = new Set<Graphics>();
  /** A descent's monsters mid-step (the Deep Mine). */
  private mineSteps = new Map<Unit, Move>();
  /** The descent's floor is clear, its ladder raised. */
  private mineCleared = true;
  /** The arcade's side of the minigames: overlays, leaving, results (`minigame/arcade.ts`). */
  private arcade = new Arcade({
    pause: on => this.setPaused(on, 'arcade'),
    restart: fresh => this.restartMinigame(fresh),
    exit: to => this.exitMinigame(to),
    play: id => this.travelTo(this.roomEntry(id)),
    atStake: () => this.minigame?.atStake?.() ?? true,
    survey: () => { if (this.survey) this.survey.held = false; },
  });
  /**
   * A minigame's new map shown whole (`Minigame.overview`), play held: while `held` (under the rules), then
   * SURVEY_BEAT s once nothing else is in the way, then the view eases in to play over SURVEY_GLIDE s.
   */
  private survey: { rect: Rect; t: number; held: boolean } | null = null;
  /** A minigame's rules and whole-map opening; off with `?intro=0` (dev), for scripted checks that go straight to play. */
  private intro = true;
  /** The champion before a minigame that forces its own, given back on leaving it. */
  private minigameFrom: string | null = null;
  /**
   * The play clock (s): the game's, stopped while play is held (an overlay, a menu, dialogue, a reveal, the death
   * screen). What the player's play keeps time by runs on it (cooldowns, stuns, a dash's dodge, shields, the heal back,
   * the camps' rounds and respawns, a minigame's own clock), so nothing wears off or comes back under a menu; `time`
   * runs on for what only shows (breath, effects' looks, the HUD).
   */
  private playClock = 0;
  /** Play-clock time (s) each ability is ready again, by id. */
  private readyAt = new Map<string, number>();
  private shown: { character: string; steps: number[] } | null = null;
  /** `champions()`, kept while the bodies are the same. */
  private championList: readonly Unit[] = [];
  /** `viewRect()`'s rect, worked out again on each call. */
  private viewBox: ViewRect = { x0: 0, y0: 0, x1: 0, y1: 0 };
  /** The frame handed to the effects and a room's update, and the player's feet in it, filled again each frame. */
  private fxFrame: FxFrame = { dt: 0, time: 0, view: this.viewBox, scale: 1, player: { x: 0, y: 0 } };
  private roomFrame = { dt: 0, time: 0, view: this.viewBox, player: { x: 0, y: 0 } };
  /** The player's feet, for the foliage. */
  private playerFeet = { x: 0, y: 0 };
  /** Whether the strays' `seen` this frame is outdoors. */
  private strayOut = false;
  private straySeen = (x: number, y: number) => this.strayOut && !!this.outdoor.visible[y * this.outdoor.world.width + x];
  /** The player's bodies and their tiles, for `trackBushes`. */
  private bushBodies: Unit[] = [];
  private bushTiles: Point[] = [];
  /** The start islet's land from Tavi's row south, by tile index: the ability bar waits until the player leaves it. */
  private startIslet = new Set<number>();
  /** The player has first left the start islet (walked out past Tavi, or arrived anywhere else). */
  private pastStart = false;
  /** Whether the HUD's ability bar last showed: unset until the first frame tells it. */
  private barShown: boolean | null = null;
  /** A step landed on a way out while play was held: it is taken once play resumes, not under the menu. */
  private exitDue = false;
  /** A cast clicked mid-step, made when the step lands. */
  private queued: { ability: Ability; tile: Point; at?: Point } | null = null;
  /** Marcella's reset: her next basic attack stuns. */
  private empowered = false;
  /** `owner`'s effects go when it does (a champion swapped out), but for a camp's attack at it (`incoming`): the new body takes that. */
  /**
   * Effects playing. `voice` is the caster's sprite, pitching the effect's shared sounds (`VOICES`); `foe`, that a boss
   * cast it; `heard`, how far its sounds have played (1 cast, 2 landed).
   */
  private effects: { effect: Effect; t: number; onImpact?: () => void; owner?: Unit; source?: Unit; incoming?: boolean; voice?: string; foe?: boolean; heard?: number }[] = [];
  /** Units hit, with the game time the hit landed. */
  private hits = new Map<Unit, number>();
  /** The round of the last camp phase. */
  private campRound = 0;
  /** Where the player started, and returns to after dying. */
  private spawn = { x: 0, y: 0 };
  private dead = false;
  /** The death verbs still to come this round, a fresh shuffle of VERBS each time it runs out. */
  private verbBag: string[] = [];
  private lastVerb = '';
  private deathScene: DeathScene | null = null;
  /** Stunned units' stars, with when they wear off: on the play clock, a boss body's on the fight clock. */
  private stuns = new Map<Unit, { orbit: StunOrbit; until: number }>();
  /** The pointer's last place on screen, which keyed casts aim at. */
  private pointer: { x: number; y: number } | null = null;
  /** The sword cursor is up (cursor.ts; `.stage.attack` in styles.css): a click now would attack. */
  private attackCursor = false;
  /** The `?fx=` effects: all but the opt-in ones unless the URL says otherwise. */
  private fxNames = parseFx();
  private fx: FxModule[] = [];
  private fxShake = { x: 0, y: 0 };
  private fxUnits: FxUnit[] = [];
  private fxUnitsAt = -1;
  /** Game seconds of play: stops while paused, dead or changing level, so a boss's windups wait too. */
  private fightTime = 0;
  private lair?: { home: Point } | null;
  /** Fish's memento once they're beaten, and when it arrives (-1 once under way). */
  private prize: { memento: Memento; at: number } | null = null;
  /** The fight camera's zoom, over the player's own. */
  private fightZoom = 1;
  /** A room's zoom for where the player stands (`RoomScene.view`), eased as the camera's centre is. */
  private roomZoom = 1;
  /** At a room's minigame, whose mechanics replace play's: keys and clicks go to the room. */
  private engaged = false;
  /** How far the camera has eased toward the minigame's framing (0 to 1), and the framing last asked for. */
  private frameT = 0;
  private framing: MinigameFrame | null = null;
  private arenas = new Map<Level, Arena>();
  /** The level whose room is showing what it presented (the lab's card), until it is closed. */
  private presenter: Level | null = null;
  /** Rooms whose boss has had its reveal: a retry skips it. */
  private revealed = new Set<string>();
  /** What the HUD's boss bar last showed: unset, so a new game clears a bar left from an old one. */
  private shownBar: string | null = null;
  /** The gems the purse was last told of. */
  private shownGems: number | null = null;
  /** Seconds a fight has gone with none of the boss's bodies in sight; at FIGHT_LOST it is over. */
  private unseenFor = 0;
  /** Play-clock time until which the player's dash makes it untouchable, and until which it is stunned. */
  private dodgeUntil = 0;
  /** When the player's body starts sinking into a hole a dash took it into (a minigame where dashes fall), or null. */
  private sinking: number | null = null;
  private stunnedUntil = 0;
  /** Each of the player's bodies' bush cluster (-1 off bushes) and since when, in fight time, it has stood in it. */
  private bushTime = new Map<Unit, { bush: number; since: number }>();
  /** Camera kick in tiles, decaying. */
  private kick = 0;
  /** Removed foes fading out, and channel rings at foes' feet. */
  private fading: { u: Unit; level: Level; at: number }[] = [];
  private rings = new Map<Foe, Graphics>();
  /** Gems carried: lost on death, and Prism's Focus while carried. */
  private gems = 0;
  /** Gold earned: kept through death, as in the game. */
  private gold = 0;
  /** Gems given at the altar, all told; and the giving now playing, its gems counted as carried until they land. */
  private tributed = 0;
  private tribute: { anim: Tribute; altar: Unit } | null = null;
  private gemFlights: { g: Graphics; from: Point; t: number; lift: number; to?: () => Point; gold: boolean }[] = [];

  /** The showcase's loop over the heartland, which the camera follows in place of the player. */
  private tour: Tour | null = null;
  /**
   * The canvas's box on the page, read once and again only after a resize, a scroll or a fullscreen change, so the
   * cursor's check each frame forces no layout.
   */
  private canvasRect: DOMRect | null = null;
  private dropRect = () => { this.canvasRect = null; };

  /** `showcase`: no input or fog, the world paused, and the camera panning a loop for a backdrop. */
  constructor(private host: HTMLElement, private callbacks: GameCallbacks, private options: { showcase?: boolean } = {}) {
    this.start().catch(e => {
      console.error(e);
      // A game already replaced (a remount) failing as it is taken down is no failure of play.
      if (!this.destroyed) fatal(e);
    });
    // Play that has failed stops where it is, under the error screen (`fatal.ts`).
    const unhalt = onFatal(() => this.halt());
    // Frames counted for the error check: none to expect until the ticker runs the world, nor once it is stopped.
    const unwatch = watchFrames(() => (this.ticking && this.app.ticker?.started ? this.frames : null));
    this.unfatal = () => { unhalt(); unwatch(); };
  }

  /** Stops the world for good, as it stands: no more frames. */
  private halt() {
    this.halted = true;
    try { this.app.ticker.stop(); } catch { /* not initialised yet: start stops it */ }
  }

  /**
   * The canvas at the screen's density again, after a zoom or the window moved to another screen: Pixi's resizes
   * follow the window's size but keep the density the canvas started at, which the browser would then stretch to the
   * screen, smearing the pixel art. Resized as Pixi resizes, so what is laid out for the screen follows its `resize`
   * event and the frame is drawn at once. A lost context is fitted as it comes back.
   */
  private refit = () => {
    const r = density();
    if (this.contextLost || r === this.app.renderer.resolution) return;
    this.app.renderer.resolution = r;
    this.app.resize();
  };

  /**
   * The WebGL context lost (a GPU reset, a driver update, the browser taking back memory): until it comes back the
   * screen is blank, so the world holds still rather than play on unseen, and nothing is drawn, as a shader compiled
   * meanwhile fails and takes the frames down with it. Nor is the canvas resized, as Pixi draws as it resizes. Once the
   * browser gives the context back Pixi makes its textures and shaders again; one not back within `CONTEXT_WAIT` is
   * play failed (`fatal`), and the error screen offers a reload.
   */
  private onContextLost = () => {
    if (this.contextLost) return;
    this.contextLost = true;
    this.waitForContext();
    this.setPaused(true, 'context');
    this.app.ticker.stop();
    // Pixi's own way to stop following the window, which its type leaves out.
    (this.app as { resizeTo: Window | null }).resizeTo = null;
    this.callbacks.onStatus('Restoring graphics…');
  };

  /**
   * `CONTEXT_WAIT` counted only while the page is shown, from when it is last shown: a browser may take the GPU from a
   * hidden tab and give the context back only once the tab is shown again. Also called on each change of visibility.
   */
  private waitForContext = () => {
    if (this.contextWait) clearTimeout(this.contextWait);
    this.contextWait = null;
    if (this.contextLost && document.visibilityState === 'visible')
      this.contextWait = setTimeout(() => fatal(new Error('The WebGL context was lost and not restored')), CONTEXT_WAIT);
  };

  /** The context back, Pixi's resources made again (`contextChange`, which runs first): fitted to the window as it is now, and play goes on. */
  private onContextRestored = () => {
    if (!this.contextLost) return;
    this.contextLost = false;
    this.waitForContext();
    this.callbacks.onStatus(null);
    this.setPaused(false, 'context');
    if (this.halted) return;
    this.app.renderer.resolution = density();
    // Resizes, laying out for the screen (`relayout`) and drawing, before the ticker's next frame.
    this.app.resizeTo = window;
    this.app.ticker.start();
  };

  private async start() {
    // Every option here is a testing one.
    const params = new URLSearchParams(DEV ? location.search : '');
    this.fogEnabled = !this.options.showcase && params.get('fog') !== '0';
    const resolution = Number(params.get('res') ?? 100);
    // ?theme=autumn,snow repaints the islands, in order, in other maps' themes (see themes.ts).
    const themes = params.get('theme')?.split(',').map(n => THEMES[n.toLowerCase()]).filter(t => t);
    this.outdoor = this.level = this.makeLevel('outdoor', generateWorld(Number(params.get('seed') ?? 7), themes?.length ? themes : undefined));
    const islands = this.world.islands;
    // Every download starts at once, overlapping each other and the renderer's start-up.
    const atlases = Atlases.load();
    const shrubs = fetch(sheetUrl('shrubs')).then(r => r.blob()).then(b => createImageBitmap(b));
    const keys = islands.map(i => groundKey(this.world, i, resolution));
    const baked = islands.map((i, n) => params.get('rebake') === null ? loadBakedGround(i, keys[n]) : Promise.resolve(null));
    for (const p of [atlases, shrubs, ...baked]) p.catch(() => {});

    // Input is the game's own canvas and window listeners; nothing uses Pixi's events. Left on, Pixi would hit-test the
    // whole stage on every pointer move (0.4-1.4 ms outdoors, thousands of nodes; 0.2 in a room).
    await this.app.init({
      resizeTo: window, background: VOID_COLOR, antialias: false, autoDensity: true, resolution: density(),
      eventFeatures: { move: false, globalMove: false, click: false, wheel: false },
    });
    this.app.stage.eventMode = 'none';
    if (this.destroyed) { this.app.destroy(true); return; }
    if (this.halted) this.app.ticker.stop();
    // Pixi's texture units cleared after a lost context; in dev, a warning on a Pixi other than the pinned one.
    attachRenderer(this.app.renderer);
    prewarm(this.app.renderer);
    this.host.appendChild(this.app.canvas);

    this.callbacks.onStatus('Loading sprites…');
    this.atlases = await atlases;
    const shrubImage = await shrubs;
    // The ability bar names keys as this keyboard prints them; long since read by now.
    await layoutReady;
    if (this.destroyed) return;

    const land = new LandMask(this.world);
    const grounds: BakedGround[] = [];
    for (const [n, island] of islands.entries()) {
      let ground = await baked[n];
      if (this.destroyed) return;
      if (!ground) {
        this.callbacks.onStatus(islands.length > 1 ? `Painting island ${n + 1} of ${islands.length}…` : 'Painting the island…');
        ground = await bakeGround(this.world, land, island, resolution);
      }
      grounds.push(ground);
    }
    // For scripts/bake/bake.mjs. Chrome writes WebP losslessly at quality 1, keeping the ground's flat palette exact.
    this.exportGround = () => grounds.map((g, n) => ({ key: keys[n], url: toCanvas(g.image).toDataURL('image/webp', 1) }));
    if (this.destroyed) return;

    this.buildBackdrop();
    const stage = this.app.stage;
    // Effect layers exist only when an effect is on, so the plain game's scene is untouched.
    const fxOn = this.fxNames.size > 0;
    // Each its own render group, so the particles the effects add and remove every few frames rebuild only their
    // layer's draw order, not the level's.
    const layer = (parent: Container) => { const c = new Container({ isRenderGroup: true }); if (fxOn) parent.addChild(c); return c; };
    stage.addChild(this.camera);
    const view = this.outdoor.view;

    view.addChild(buildCliffs(this.world, land));
    const artW = this.world.width * ART_RES, artH = (this.world.height + CLIFF_ROWS) * ART_RES;
    const solid = land.raster(0, 0, this.world.width, this.world.height + CLIFF_ROWS);
    const coast = this.coastline(solid, artW, artH), landTex = landTexture(solid, artW, artH);
    const groundLayer = new Container();
    islands.forEach((island, n) => {
      const texture = Texture.from(grounds[n].image);
      texture.source.scaleMode = 'nearest';
      const sprite = new Sprite(texture);
      sprite.scale.set(B / grounds[n].texelsPerTile);
      sprite.position.set(island.x0 * B, island.y0 * B);
      groundLayer.addChild(sprite);
    });
    // The baked grounds are cut to the art-pixel coastline with alpha and drawn `nearest`, a whole number of texels to
    // an art pixel, so their own edge is the coast's pixel steps at any zoom. A ground baked off that grid (a dev
    // bake at another `?res=`) is cut to it by a stencil instead, which costs a full coast mask every frame.
    if (grounds.some(g => !Number.isInteger(g.texelsPerTile / ART_RES))) {
      const groundMask = new Graphics(coast);
      groundLayer.mask = groundMask;
      view.addChild(groundMask);
    }
    view.addChild(groundLayer);

    view.addChild(buildWallShadows(this.world));
    view.addChild(this.buildSpawn());
    view.addChild(this.shadows, this.outdoor.telegraphs.view);
    this.buildClouds(landTex, coast);
    const onGround = layer(view);
    view.addChild(this.sorted);
    this.foliage = new Foliage(this.world, this.atlases, shrubImage, this.sorted, 3, true);
    this.foliage.gpu(this.app.renderer);
    // Culled by chunk with the blades: off-view walls out of the layer, so its rebuilds needn't collect them.
    buildWalls(this.world, this.atlases, (wall, x, y) => this.foliage.hold(wall, x, y));
    for (const e of this.world.entities) {
      const building = BUILDINGS[e.sprite];
      if (e.sprite === 'stray' || e.ward) continue;
      if (!building) {
        const u = this.addUnit(e.sprite, e.x, e.y, e.flip, e);
        this.units.push(u);
        if (e.marker) this.addMarker(e, this.outdoor, this.headOf(u), 'down', e.label);
        continue;
      }
      const b = building(e);
      this.shadows.addChild(b.shadow);
      this.sorted.addChild(b.body);
      for (const p of b.props ?? []) this.sorted.addChild(p);
      if (b.update) {
        const box = b.box ?? { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }, parts = [b.body, b.shadow];
        if (!b.box) for (const c of parts) {
          const r = c.getLocalBounds();
          if (!(r.width > 0 && r.height > 0)) continue;
          box.x0 = Math.min(box.x0, c.x + r.minX - 2 * B); box.x1 = Math.max(box.x1, c.x + r.maxX + 2 * B);
          box.y0 = Math.min(box.y0, c.y + r.minY - 2 * B); box.y1 = Math.max(box.y1, c.y + r.maxY + 2 * B);
        }
        this.buildings.push({ update: b.update, parts, box, away: null });
      }
      if (e.marker) { const r = b.body.getLocalBounds(); this.addMarker(e, this.outdoor, { x: (e.x + (e.w ?? 1) / 2) * B, y: b.body.y + r.minY }, 'down', e.label); }
    }
    this.groupCamps();
    const den = this.world.entities.find(e => e.sprite === 'cave');
    if (den) this.strays = new Strays(this.world, this.world.entities.filter(e => e.sprite === 'stray'), den, this.sorted, this.shadows, () => {
      if (this.player && this.level === this.outdoor) this.updatePrompt();
    });
    const ward = this.world.entities.find(e => e.ward);
    if (ward) {
      this.ward = new Ward(this.world, this.atlases, ward, this.sorted, this.shadows, this.bars);
      // Sent off on an earlier visit, it keeps watch by the museum from the start.
      if (this.keeping && progress.get('ward')) { this.ward.place(this.time); this.wardSeen = this.ward.seen; }
      else if (ward.marker) this.addMarker(ward, this.outdoor, this.ward.head(), 'down', ward.label);
    }
    this.intro = params.get('intro') !== '0';
    const at = params.get('at')?.split(',').map(Number);
    this.tile = at?.length === 2 && this.world.walkable(at[0], at[1]) ? { x: at[0], y: at[1] } : { ...this.world.start };
    this.spawn = { ...this.tile };
    // Play picks up where it was left outdoors, though a death there still sends the player back to the spawn.
    const kept = this.keeping && !at && !params.get('room') ? progress.get<Point>('at') : undefined;
    // Not on Fish's ground once they're beaten: their memento stands there from the start (left there before it rose).
    const home = this.world.landmarks.fish, onPrize = (p: Point) => !!home && progress.has('beaten', 'outdoor') && p.x === home.x && p.y === home.y;
    // A tile taken since (a camp's, cleared ones included; a stray's home) gives the nearest free one, on foot from it.
    const near = kept && Number.isInteger(kept.x) && Number.isInteger(kept.y) ? this.nearestOnFoot(this.world, kept, p => !onPrize(p)) : null;
    if (near) this.tile = near;
    this.outdoorTile = { ...this.tile };
    this.startIslet = this.isletBelowTavi();
    this.player = this.addUnit('prism', this.tile.x, this.tile.y);
    if (this.keeping) this.restore();
    if (params.get('boss') !== '0') this.makeBoss(this.outdoor);
    this.fishSpot = this.fishApproach();
    this.cam = { x: this.player.x, y: this.player.y };
    const over = layer(view);
    this.outdoor.fog = new FogOfWar(this.world, view, this.app.renderer);
    const explored = this.keeping ? unpackBits(progress.get('fog'), this.outdoor.explored.length) : null;
    if (explored) this.outdoor.explored.set(explored);
    view.addChild(this.bars);
    const top = layer(view);
    // The ambient effect brings its own motes, on the art's grid.
    if (!this.fxNames.has('ambient')) this.buildMotes();
    const screen = layer(stage);
    // Before Pixi first draws the islands, at the next frame (the effects load meanwhile).
    settleLinks();
    if (fxOn) {
      const layers: FxLayers = { ground: onGround, sorted: this.sorted, over, top, screen };
      this.fx = await createFx(this.fxNames, {
        app: this.app, world: this.world, atlases: this.atlases, land, coast, landTexture: landTex, foliage: this.foliage, fog: this.fog, layers,
        camera: this.camera, units: () => this.fxUnitList(), shake: this.fxShake,
        visible: (x, y) => !this.fogEnabled || (this.world.inBounds(x, y) && !!this.visible[y * this.world.width + x]),
        ground: (x0, y0, w, h) => this.groundColors(grounds, x0, y0, w, h),
      });
      // Destroyed while the effects loaded: nothing is left to hook up.
      if (this.destroyed) return;
      // The ambient effect asked for but left out (it failed to load or build): the plain motes, where they'd have been.
      if (this.fxNames.has('ambient') && !this.fx.some(m => m.name === 'ambient')) this.buildMotes(stage.getChildIndex(screen));
      this.app.renderer.on('resize', () => { for (const m of this.fx) m.resize?.(); });
    }
    // Pixi renders as soon as the window resizes, before the next frame's update: the view is laid out for the new
    // size first, so that frame shows no land the fog hasn't reached.
    this.app.renderer.on('resize', this.relayout);
    this.app.renderer.on('resize', this.dropRect);
    window.addEventListener('resize', this.dropRect);
    window.addEventListener('scroll', this.dropRect, { capture: true, passive: true });
    document.addEventListener('fullscreenchange', this.dropRect);
    this.unratio = onRatio(this.refit);
    // After Pixi's own listeners, which keep the context to be given back and make its resources again.
    this.app.canvas.addEventListener('webglcontextlost', this.onContextLost);
    this.app.canvas.addEventListener('webglcontextrestored', this.onContextRestored);
    document.addEventListener('visibilitychange', this.waitForContext);

    if (this.options.showcase) this.startShowcase();
    else {
      window.addEventListener('keydown', this.onKeyDown);
      window.addEventListener('keyup', this.onKeyUp);
      window.addEventListener('blur', this.onBlur);
      this.app.canvas.addEventListener('pointerdown', this.onPointerDown);
      this.app.canvas.addEventListener('pointermove', this.onPointerMove);
      this.app.canvas.addEventListener('contextmenu', this.onContextMenu);
      window.addEventListener('pointerup', this.onPointerUp);
    }
    stage.addChild(this.iris.view);
    this.ticking = true;
    this.app.ticker.add(t => { this.frames++; this.update(t.deltaMS / 1000); });
    this.updateFov(true);
    this.updatePrompt();
    // ?room=coliseum starts in a room, at its door.
    const room = params.get('room');
    if (room && ROOMS[room] && !this.tour) this.switchLevel(this.roomEntry(room)());
    this.callbacks.onStatus(null);
    // Lost while the islands loaded, before the listeners: held as if lost now.
    if ((this.app.renderer as WebGLRenderer).context?.isLost) this.onContextLost();
    if (this.keeping) this.keep();
    if (DEV) (window as unknown as { game: Game }).game = this;
  }

  /** Progress is kept (`save.ts`): not for the showcase, which only pans over the islands. */
  private get keeping() { return progress.enabled && !this.options.showcase; }

  /** What an earlier visit kept, before the first frame: the champion, the purse, the reveals already seen. */
  private restore() {
    const champ = progress.get<string>('champion');
    if (champ && champion(champ)) this.setCharacter(champ, true);
    const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
    this.gems = Math.floor(n(progress.get('gems')));
    this.gold = n(progress.get('gold'));
    this.tributed = Math.floor(n(progress.get('tributed')));
    this.pastStart = progress.get('pastStart') === true;
    const revealed = progress.get<unknown>('revealed');
    if (Array.isArray(revealed)) for (const name of revealed) if (typeof name === 'string') this.revealed.add(name);
    this.showGems();
    this.callbacks.onGold?.(Math.floor(this.gold));
  }

  /** What changes as play goes, read off the game as the save is written. */
  private keep() {
    const provide = (key: string, get: () => unknown) => this.unsave.push(progress.provide(key, get));
    // The champion picked, not one a minigame lent.
    provide('champion', () => this.minigameFrom ?? this.champ);
    provide('gems', () => this.gems);
    provide('gold', () => this.gold);
    provide('tributed', () => this.tributed);
    provide('pastStart', () => this.pastStart || undefined);
    provide('fog', () => packBits(this.outdoor.explored));
    // Dead outdoors, the spawn, where the player would come back; a minigame's game over is no death of the champion's.
    provide('at', () => (this.dead && !this.minigame ? this.spawn : this.level === this.outdoor ? this.tile : this.outdoorTile));
  }

  /**
   * A loop through the heartland's landmarks (the altar and the buildings' middles, in order round their centre so
   * it never crosses itself), the camera starting on it.
   */
  private startShowcase() {
    const r = this.world.islands.find(i => i.name === 'heartland')!.area;
    const marks = this.world.entities
      .filter(e => (e.door || e.sprite === 'altar') && e.x >= r.x0 && e.x < r.x0 + r.width && e.y >= r.y0 && e.y < r.y0 + r.height)
      .map(e => ({ x: (e.x + (e.w ?? 1) / 2) * B, y: (e.y + (e.h ?? 1) / 2) * B }));
    const cx = marks.reduce((t, p) => t + p.x, 0) / marks.length, cy = marks.reduce((t, p) => t + p.y, 0) / marks.length;
    marks.sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
    this.tour = new Tour(marks);
    this.cam = this.tour.at(0);
    this.host.style.willChange = 'transform';
    this.setPaused(true, 'showcase');
  }

  destroy() {
    this.destroyed = true;
    this.unfatal();
    for (const f of this.unsave) f();
    this.unsave = [];
    this.host.classList.remove('attack');
    resetDepths();
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('resize', this.dropRect);
    window.removeEventListener('scroll', this.dropRect, { capture: true });
    document.removeEventListener('fullscreenchange', this.dropRect);
    this.unratio();
    document.removeEventListener('visibilitychange', this.waitForContext);
    if (this.contextWait) clearTimeout(this.contextWait);
    try {
      this.app.canvas.removeEventListener('webglcontextlost', this.onContextLost);
      this.app.canvas.removeEventListener('webglcontextrestored', this.onContextRestored);
      this.app.canvas.removeEventListener('pointerdown', this.onPointerDown);
      this.app.canvas.removeEventListener('pointermove', this.onPointerMove);
      this.app.canvas.removeEventListener('contextmenu', this.onContextMenu);
      window.removeEventListener('pointerup', this.onPointerUp);
      // What the buildings hold out of view goes with the scene, as do the levels not shown.
      this.cullBuildings({ x0: -Infinity, y0: -Infinity, x1: Infinity, y1: Infinity });
      for (const l of this.levels.values()) this.showLevel(l, true);
      this.foliage?.release();
      this.app.destroy(true, { children: true });
    } catch { /* not initialised yet */ }
  }

  private get world() { return this.level.world; }
  private get units() { return this.level.units; }
  private get sorted() { return this.level.sorted; }
  private get shadows() { return this.level.shadows; }
  private get bars() { return this.level.bars; }
  private get visible() { return this.level.visible; }
  private get fog() { return this.outdoor.fog!; }

  /** What a room presented was closed: that room hears it, wherever the player is now. */
  dismissed() {
    const level = this.presenter;
    this.presenter = null;
    level?.room?.dismissed?.();
  }
  /** An entity's dialogue was closed: a room may follow it up, and the ward's brings the view back. */
  talked(e: Entity) {
    if (this.ward?.owns(e)) this.ward.dismiss(this.time);
    this.level.room?.talked?.(e);
  }
  /** A choice in a room's panel over the game: the fight pit's bet, its next fight, or leaving it. */
  roomAct(action: string) { this.level.room?.act?.(action); }
  /** The label of the button that steps back from the room's minigame, while at it, if the room has one. */
  get leaveLabel(): string | null { return (this.engaged && this.level.room?.leaveLabel) || null; }
  leaveRoom() { if (this.engaged) this.level.room?.leave?.(); }
  /** The label of the button that runs the room's minigame again, while at it, if the room has one. */
  get againLabel(): string | null { return (this.engaged && this.level.room?.againLabel) || null; }
  roomAgain() { if (this.engaged) this.level.room?.again?.(); }

  setPaused(paused: boolean, reason: string) {
    if (paused) this.pauses.add(reason);
    else this.pauses.delete(reason);
    this.keys.clear();
    this.queued = null;
  }

  /** The player's champion, by its display name in `CHAMPIONS`. */
  get character() { return this.champ; }
  /** The player's sprite, which keys the ability table. */
  private get sprite() { return champion(this.champ)!.sprite; }

  /**
   * Swaps the player's body for another champion's, keeping its place, facing, breath and share of health. The
   * player's own pick beams it: the old body out where it stands, the new one in (`updateBeaming`); a minigame's or a
   * load's (`force`) swaps at once.
   */
  setCharacter(name: string, force = false) {
    const c = champion(name);
    if (!c || !this.player || name === this.champ) return;
    // A minigame played as one champion keeps it.
    if (this.minigame?.champion && !force) return;
    if (force) { this.swapBody(name, true); return; }
    if (this.dead || this.busy) return;
    this.queued = null;
    this.beaming = { swap: name, t: 0, switched: false, beams: this.beams('out') };
    this.sfx('champ-swap');
  }

  /** The swap itself, mid-beam for the player's own pick. */
  private swapBody(name: string, force: boolean) {
    const c = champion(name)!;
    // Mid-fight, the new kit's spells take on the old kit's cooldowns slot by slot (R-Click, Q, E), a slot the old
    // kit lacks its longest: otherwise a swap would be a fresh set of spells.
    const spells = (sprite: string) => abilitiesFor(sprite).filter(a => a.kind !== 'attack');
    const spent = !force && this.fighting ? spells(this.sprite).map(a => this.readyAt.get(a.id) ?? 0) : null;
    this.champ = name;
    if (spent) spells(c.sprite).forEach((a, i) => this.readyAt.set(a.id, spent[i] ?? Math.max(0, ...spent)));
    // The lowest of its bodies' health: Cassi whole and Issac nearly down don't swap back as both whole.
    const old = this.player, was = this.champions().flatMap(u => (u.health ? [u.health] : [])).sort((a, b) => a.hp - b.hp)[0];
    // A shield up goes with the champion, as its health does.
    const shield = old.health && old.health.shield > 0 && this.playClock < old.health.shieldUntil ? { amount: old.health.shield, until: old.health.shieldUntil } : null;
    const p = this.addUnit(c.sprite, this.tile.x, this.tile.y);
    Object.assign(p, { x: old.x, y: old.y, bob: old.bob });
    this.placeUnit(p, 0);
    p.sprite.scale.set(this.facing * (B / 40), B / 40);
    // A stun outlasts the swap (`stunnedUntil`): its stars move to the new body.
    const stun = this.stuns.get(old);
    if (stun) this.stuns.delete(old);
    this.handOver(old, p);
    this.dropUnit(old);
    if (stun) this.stuns.set(p, stun);
    this.player = p;
    this.empowered = false;
    this.setPartner(c.partner);
    // Otherwise a swap would be a free heal, mid-fight included.
    if (was) for (const u of this.champions()) Object.assign(this.health(u), { hp: was.hp, trail: was.hp, hitAt: was.hitAt });
    if (shield) {
      Object.assign(this.health(p), { shield: shield.amount, shieldUntil: shield.until });
      const body: Caster = { frame: p.frame, get flip() { return Math.sign(p.sprite.scale.x) || 1; } };
      // The bubble carried over, not raised again: no sound until it pops.
      this.effects.push({ effect: shieldBubble(shield.until - this.playClock)(this.effectContext, this.centre(p, true), body), t: 0, owner: p, voice: c.sprite, heard: 2 });
    }
  }

  /** A partner left behind for want of room beside the player (`partnerSpot`) joins it again once there is room. */
  private findPartner() {
    const sprite = champion(this.champ)?.partner;
    if (!sprite || this.partner || this.minigame?.step) return;
    this.setPartner(sprite);
    // It comes back as hurt as the player, as a swap would bring it (one pick, one health).
    const was = this.health(this.player), p = this.partner as { unit: Unit } | null;
    if (p) Object.assign(this.health(p.unit), { hp: was.hp, trail: was.trail, hitAt: was.hitAt });
  }

  private setPartner(sprite?: string) {
    const old = this.partner?.unit;
    this.partner = null;
    const tile = sprite ? this.partnerSpot() : null;
    if (sprite && tile) this.partner = { unit: this.addUnit(sprite, tile.x, tile.y, this.facing < 0), tile, facing: this.facing, move: null, breath: 0, gait: new Gait() };
    if (!old) return;
    if (this.partner) this.handOver(old, this.partner.unit);
    this.dropUnit(old);
  }

  /** The camps' attacks in flight at a body swapped out, to the body that takes its place. */
  private handOver(from: Unit, to: Unit) {
    for (const e of this.effects) if (e.owner === from && e.incoming) e.owner = to;
  }

  /** Behind the player if there's room, else beside it. */
  private partnerSpot(): Point | null {
    const { x, y } = this.tile, f = this.facing;
    const spot = [[-f, 0], [-f, 1], [-f, -1], [0, 1], [0, -1], [f, 1], [f, -1], [f, 0]].find(([dx, dy]) => this.world.walkable(x + dx, y + dy));
    return spot ? { x: x + spot[0], y: y + spot[1] } : null;
  }

  private dropUnit(u: Unit) {
    this.effects = this.effects.filter(e => e.owner !== u || (e.effect.dispose(), false));
    this.hits.delete(u);
    this.bushTime.delete(u);
    this.stuns.get(u)?.orbit.destroy();
    this.stuns.delete(u);
    u.bar?.destroy();
    u.sprite.destroy({ children: true });
    u.shadow.destroy();
    u.extra?.destroy();
  }

  // ------------------------------------------------------------------ setup

  private addUnit(name: string, x: number, y: number, flip = false, entity?: Entity, level = this.level): Unit {
    const frame = this.atlases.sprite('characters', name, 0);
    const sprite = new Body(name, frame);
    const scale = B / 40;
    sprite.scale.set(flip ? -scale : scale, scale);
    // On the ground's art grid, in a container whose scale the hop and the breath squeeze.
    const shadow = new Container(), { rx, ry } = footSize(frame.width), blob = new Sprite(footTexture(rx, ry, FOOT_ALPHA));
    blob.anchor.set(0.5);
    blob.scale.set(B / ART_RES);
    blob.tint = 0x000000;
    shadow.addChild(blob);
    level.shadows.addChild(shadow);
    level.sorted.addChild(sprite);
    mover(sprite);
    const unit: Unit = { entity, sprite, shadow, frame, x: (x + 0.5) * B, y: (y + 0.72) * B, bob: Math.random() * 10 };
    // The altar is two sprites: a floating top over a fixed base.
    if (name === 'altar') {
      const base = this.atlases.sprite('characters', 'altar', 1);
      const s = new Sprite(base.texture);
      s.anchor.set(base.anchorX / base.width, base.anchorY / base.height);
      s.scale.set(scale);
      level.sorted.addChild(s);
      unit.extra = s;
    }
    this.placeUnit(unit, 0);
    return unit;
  }

  private placeUnit(u: Unit, hop: number) {
    u.hop = hop;
    this.positionUnit(u);
    u.sprite.zIndex = u.y;
    u.shadow.scale.set(1 - clamp(hop / B, 0, 0.5) * 0.6);
    if (u.extra) {
      u.extra.position.set(u.x, u.y);
      u.extra.zIndex = u.y - 0.5;
    }
  }

  private positionUnit(u: Unit) {
    const nx = u.nudge?.x ?? 0, ny = u.nudge?.y ?? 0;
    u.sprite.position.set(u.x + nx, u.y - (u.hop ?? 0) - (u.lift ?? 0) + ny);
    u.shadow.position.set(u.x + B * FOOT_OFFSET.x + nx, u.y + B * FOOT_OFFSET.y + ny);
  }

  /**
   * The void and its glow, rendered once into a screen-sized texture at the backbuffer's own resolution and drawn as
   * one opaque sprite, texel for device pixel: the same pixels as drawing the Graphics every frame, without blending
   * its six nested ellipses over the whole screen each time. Rendered again on resize, and after a lost context,
   * which leaves the texture blank.
   */
  private buildBackdrop() {
    const g = new Graphics(), renderer = this.app.renderer;
    const texture = RenderTexture.create({ width: 1, height: 1, resolution: renderer.resolution, scaleMode: 'nearest', dynamic: true });
    this.backdrop = this.app.stage.addChild(new Sprite(texture));
    let stale = true;
    const draw = () => {
      const { width, height } = this.app.screen;
      g.clear();
      g.rect(0, 0, width, height).fill(VOID_COLOR);
      // A faint glow under the island.
      for (let i = 6; i > 0; i--) g.ellipse(width / 2, height * 0.55, width * 0.12 * i, height * 0.1 * i).fill({ color: 0x1b2420, alpha: 0.05 });
      texture.resize(width, height, renderer.resolution);
      renderer.render({ container: g, target: texture, clear: true });
      stale = false;
    };
    draw();
    renderer.on('resize', draw);
    // A restored context brings the texture back empty: rendered again before the next frame is drawn.
    renderer.runners.contextChange.add({ contextChange: () => { stale = true; } });
    this.app.ticker.add(() => { if (stale) draw(); }, undefined, UPDATE_PRIORITY.HIGH);
  }

  /** The spawn's tiles, marked as the visualiser marks them: its decal on each, at the ground's 25 pixels a tile. */
  private buildSpawn(): Container {
    const c = new Container(), r = this.world.spawn, f = this.atlases.sprite('tiles', 'decal-spawntile');
    for (let y = r.y0; y < r.y0 + r.height; y++) for (let x = r.x0; x < r.x0 + r.width; x++) {
      const s = new Sprite(f.texture);
      s.anchor.set(f.anchorX / f.width, f.anchorY / f.height);
      s.scale.set(B / 25);
      s.position.set((x + 0.5) * B, (y + 0.5) * B);
      c.addChild(s);
    }
    return c;
  }

  /** The baked ground over a rect of art pixels, averaged down to one colour per art pixel, from the island at its middle. */
  private groundColors(grounds: BakedGround[], x0: number, y0: number, w: number, h: number): ImageData {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    const mx = (x0 + w / 2) / ART_RES, my = (y0 + h / 2) / ART_RES;
    const n = this.world.islands.findIndex(i => mx >= i.x0 && mx < i.x0 + i.width && my >= i.y0 && my < i.y0 + i.height);
    if (n >= 0) {
      const island = this.world.islands[n], k = grounds[n].texelsPerTile / ART_RES;
      ctx.drawImage(grounds[n].image, (x0 - island.x0 * ART_RES) * k, (y0 - island.y0 * ART_RES) * k, w * k, h * k, 0, 0, w, h);
    }
    return ctx.getImageData(0, 0, w, h);
  }

  /**
   * The islands' land on the art-pixel grid, the outline the ground is cut to, in runs along each row; a run the rows
   * below repeat is one tall rect, so the masks cut to it stencil far fewer.
   */
  private coastline(solid: Uint8Array, W: number, H: number): GraphicsContext {
    const g = new GraphicsContext();
    const px = B / ART_RES;
    // Runs open from an earlier row, by their span (from * W + to), with the row they opened on.
    let open = new Map<number, number>();
    const close = (span: number, y0: number, y1: number) => {
      const from = Math.floor(span / W), to = span % W;
      g.rect(from * px, y0 * px, (to + 1 - from) * px, (y1 - y0) * px);
    };
    for (let y = 0; y < H; y++) {
      const next = new Map<number, number>();
      for (let x = 0; x < W; x++) {
        if (!solid[y * W + x]) continue;
        const from = x;
        while (x + 1 < W && solid[y * W + x + 1]) x++;
        const span = from * W + x;
        next.set(span, open.get(span) ?? y);
        open.delete(span);
      }
      for (const [span, y0] of open) close(span, y0, y);
      open = next;
    }
    for (const [span, y0] of open) close(span, y0, H);
    return g.fill(0xffffff);
  }

  /**
   * Slow cloud shadows drifting over the ground, on the art-pixel grid in two flat steps like the ground. `clouds` is
   * clipped to the land (`clipToLand`).
   */
  private buildClouds(landTex: LandTexture, coast: GraphicsContext) {
    const tiles = 16, N = tiles * ART_RES, period = 4;
    const c = document.createElement('canvas');
    c.width = c.height = N;
    const ctx = c.getContext('2d')!;
    const img = ctx.createImageData(N, N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const v = periodicFbm((x / N) * period, (y / N) * period, period, 11, 5);
      img.data[(y * N + x) * 4 + 3] = v > 0.62 ? 255 : v > 0.55 ? 128 : 0;
    }
    ctx.putImageData(img, 0, 0);
    const texture = Texture.from(c);
    texture.source.scaleMode = 'nearest';
    this.clouds = new TilingSprite({ texture, width: this.world.width * B, height: this.world.height * B });
    this.clouds.tileScale.set(B / ART_RES);
    this.clouds.tint = 0x0a1408;
    this.clouds.alpha = 0.16;
    // Only over land.
    this.outdoor.view.addChild(...clipToLand(this.clouds, landTex, coast, this.app.renderer));
  }

  private makeLevel(name: string, world: World): Level {
    const n = world.width * world.height;
    const level: Level = {
      name, world, view: new Container(), sorted: new Container(), shadows: new Container(), bars: new Container(), units: [],
      explored: new Uint8Array(n), visible: new Uint8Array(n), telegraphs: new Telegraphs(),
    };
    level.sorted.sortableChildren = true;
    // The layers whose Graphics are redrawn as they change (health bars, warnings, channel rings), or whose children
    // come and go, each their own render group: Pixi rebuilds the draw order of a batched Graphics' whole group when
    // it is redrawn, and this keeps that to the layer rather than the level, its sorted thousands included.
    level.shadows.isRenderGroup = level.bars.isRenderGroup = level.telegraphs.view.isRenderGroup = true;
    // Its own render group, so the camera's moves reach the GPU as one transform rather than recomputing every
    // node's, and a change of order inside it rebuilds only its own instructions.
    level.view.isRenderGroup = true;
    this.camera.addChild(level.view);
    this.levels.set(name, level);
    return level;
  }

  /**
   * A level shown or not: one not shown is out of the tree, not hidden, as Pixi still walks a hidden render group's
   * transforms and buffers every frame, so every room visited would cost a little for good. It goes back in among
   * the camera's levels in the order they were made.
   */
  private showLevel(level: Level, on: boolean) {
    const v = level.view;
    if (!on) { if (v.parent) v.removeFromParent(); return; }
    if (v.parent) return;
    let i = 0;
    for (const l of this.levels.values()) {
      if (l === level) break;
      if (l.view.parent === this.camera) i++;
    }
    this.camera.addChildAt(v, i);
  }

  /** A room's level, built on first entry. */
  private room(name: string): Level {
    const built = this.levels.get(name);
    if (built) return built;
    const def = ROOMS[name], world = def.world(), level = this.makeLevel(name, world), ground = new Container(), over = new Container();
    level.view.addChild(ground, level.shadows, level.telegraphs.view, level.sorted, over, level.bars);
    this.showLevel(level, false);
    // `fighters()`'s array, and its entries, reused from call to call.
    const fighters: LitFighter[] = [], kept: LitFighter[] = [];
    const lit = (u: Unit) => {
      let b = kept[fighters.length];
      if (!b) kept.push((b = { sprite: '', frame: u.frame, x: 0, y: 0, alpha: 0, flip: 1, fighter: true, key: u.sprite }));
      b.sprite = u.entity?.sprite ?? ''; b.frame = u.frame; b.x = u.x; b.y = u.y;
      b.alpha = u.sprite.visible ? u.sprite.alpha : 0; b.flip = Math.sign(u.sprite.scale.x) || 1; b.key = u.sprite;
      fighters.push(b);
    };
    const ctx: RoomContext = {
      atlases: this.atlases, world, ground, shadows: level.shadows, sorted: level.sorted, over,
      renderer: this.app.renderer, time: () => this.time, playTime: () => this.playClock, fightTime: () => this.fightTime,
      busy: () => this.busy,
      engage: on => {
        if (this.level !== level || on === this.engaged) return;
        this.engaged = on;
        this.keys.clear();
        this.queued = null;
        this.callbacks.onEngaged?.(on);
        if (!on) this.callbacks.onHint?.(null);
      },
      hint: text => { if (this.level === level && this.engaged) this.callbacks.onHint?.(text); },
      present: change => {
        // Not over a menu, dialogue, the iris or a beam, nor as a step lands on a way out.
        if (this.level !== level || this.paused || this.busy || this.exitAt(this.tile.x, this.tile.y)) return false;
        this.presenter = level;
        this.callbacks.onPresent?.(change);
        return true;
      },
      panel: p => { if (this.level === level || !p) this.callbacks.onPanel?.(p); },
      fighters: () => {
        // The level's creatures, then the player's bodies not among them; each entry kept and filled again.
        fighters.length = 0;
        const mine = this.level === level ? this.champions() : NO_UNITS;
        for (const u of level.units) if (!u.dead && (u.entity || mine.includes(u)) && (u.foe || mine.includes(u))) lit(u);
        for (const u of mine) if (!level.units.includes(u)) lit(u);
        return fighters;
      },
      blocked: (x, y) => this.targets().some(t => t.tile.x === x && t.tile.y === y),
      shake: amount => { if (this.level === level) this.kick = Math.max(this.kick, amount); },
      refresh: () => { if (this.level === level) this.updatePrompt(); },
      playerTile: () => ({ ...this.tile }),
      place: (a, b) => { if (this.level === level) this.placeTwins(a, b); },
      twins: () => (this.level === level && this.partner ? { a: this.player.sprite, b: this.partner.unit.sprite } : null),
      arcade: this.arcade.api,
      marker: (at, dir, id) => {
        const key = {}, kept = id && `${name}.${id}`;
        if (kept && this.keeping && progress.has('arrows', kept)) return { dismiss: () => {} };
        this.addMarker(key, level, at, dir, kept || undefined);
        return { dismiss: () => this.dismissMarker(key) };
      },
      saved: savedFor(name),
      light: spec => {
        if (level.night) throw new Error(`room ${name} asked for a second light`);
        return (level.night = Night.lightRoom(this.app.renderer, this.atlases, over, level.sorted, () => ctx.fighters(), spec));
      },
    };
    const scene = (level.room = def.build(ctx)), night = level.night;
    // A dark room's spells draw over its dark, and its fighters take its lift and darkness, unless it says otherwise.
    if (night) {
      scene.effectLayer ??= () => night.effects;
      scene.fighterFilter ??= () => night.lift;
      scene.darkness ??= () => night.level;
    }
    // A minigame's breakable camps are units of its own world.
    if (level.room.minigame?.breakables) for (const e of world.entities) if (CAMPS.has(e.sprite)) level.units.push(this.addUnit(e.sprite, e.x, e.y, false, e, level));
    // Rooms paint their own bodies, so their markers hang over the footprint's top edge.
    for (const e of world.entities) if (e.marker) this.addMarker(e, level, { x: (e.x + (e.w ?? 1) / 2) * B, y: e.y * B });
    this.makeBoss(level);
    return level;
  }

  /** An arrow over `e` until it is used; with an `id`, its dismissal is kept, and one dismissed before never shows. */
  private addMarker(e: object, level: Level, at: Point, dir: MarkerDirection = 'down', id?: string) {
    if (id && this.keeping && progress.has('arrows', id)) return;
    if (id) this.markerIds.set(e, id);
    const m = new Marker(at, this.markers.size * 0.37, dir);
    // In a room a down arrow hangs over its light as well, so a dark room doesn't dim it.
    (dir === 'down' && level !== this.outdoor ? level.bars : level.sorted).addChild(m.view);
    this.markers.set(e, m);
  }

  /** The top middle of a unit's drawn pixels, in world pixels. */
  private headOf(u: Unit): Point {
    const f = u.frame, c = contentBounds(f), k = u.sprite.scale.x;
    return { x: u.x + (c.left + c.width / 2 - f.anchorX) * k, y: u.y - (f.anchorY - c.top) * Math.abs(k) };
  }

  /**
   * The sword cursor while a click would attack a monster or a boss: the camp the click would pick (`targetAt`, so in
   * range and in sight) is one. Not over gem and gold clusters, which are camps but no enemy.
   */
  private updateCursor() {
    const attack = abilitiesFor(this.sprite).find(a => a.kind === 'attack');
    const live = !!this.pointer && !!attack && !this.engaged && !this.paused && !this.busy && (!this.minigame || (this.minigame.combat && !this.minigame.held?.()));
    const target = live ? this.targetAt(attack!.range, this.tileAt(this.pointer!), this.worldAt(this.pointer!)) : null;
    const on = !!target && (!!target.foe || target.entity!.sprite in MONSTER_STATS);
    if (on === this.attackCursor) return;
    this.attackCursor = on;
    this.host.classList.toggle('attack', on);
  }

  private dismissMarker(e: object) {
    this.markers.get(e)?.dismiss(this.time);
    const id = this.markerIds.get(e);
    if (id && this.keeping) progress.add('arrows', id);
  }

  private updateMarkers() {
    for (const [e, m] of this.markers)
      if (!m.update(this.time)) { m.view.destroy(); this.markers.delete(e); }
  }

  private roomEntry(name: string): () => Portal {
    return () => ({ level: name, ...this.room(name).room!.entry });
  }

  /** Dust motes and fireflies drifting in screen space, at three parallax depths; on top of the stage, or from child `at` on. */
  private buildMotes(at?: number) {
    for (let i = 0; i < 70; i++) {
      const depth = 0.3 + Math.random() * 0.7;
      const g = new Graphics().circle(0, 0, 0.8 + depth * 1.6).fill({ color: i % 5 === 0 ? 0xf5e6a8 : 0xd9e8d0 });
      g.alpha = 0;
      if (at === undefined) this.app.stage.addChild(g);
      else this.app.stage.addChildAt(g, at + i);
      this.motes.push({ g, x: Math.random(), y: Math.random(), vx: (Math.random() - 0.3) * 0.006, vy: -0.002 - Math.random() * 0.004, phase: Math.random() * 10, depth });
    }
  }

  // ------------------------------------------------------------------ input

  private onKeyDown = (e: KeyboardEvent) => {
    const k = keyOf(e);
    // Tab advances dialogue: a spare one would take the focus out of the page, and the keys with it.
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' ', 'tab'].includes(k)) e.preventDefault();
    // Beaming, the player has no say until it lands.
    if (this.beaming) return;
    // At a minigame, E, Enter or Escape steps back from it; a walking key steps back and walks.
    if (this.engaged) {
      if (['e', 'enter', 'escape'].includes(k)) { if (!e.repeat) this.level.room?.leave?.(); return; }
      if (!['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) return;
      this.level.room?.leave?.();
      this.keys.add(k);
      return;
    }
    // In a minigame, Escape asks to leave it.
    if (k === 'escape' && this.minigame) {
      if (!e.repeat && !this.paused && !this.busy) this.arcade.leave();
      return;
    }
    // Not on auto-repeat, so holding the key that closed a dialogue doesn't reopen it.
    if ((k === 'e' || k === 'enter') && !e.repeat && !this.paused && !this.travel && this.prompt) {
      this.dismissMarker(this.prompt);
      if (this.prompt.door) { if (!this.travel && !this.beaming && !this.dead) sound.play('door'); this.travelTo(this.roomEntry(this.prompt.door)); }
      else if (this.minigame?.descent && this.prompt.sprite === 'mine-ladder') this.mineDescend();
      else if (this.minigame?.descent && this.prompt.sprite === 'mine-altar') this.mineBank();
      else if (this.level === this.outdoor && this.strays?.owns(this.prompt)) this.strays.pet(this.prompt, this.playClock);
      else if (this.level === this.outdoor && this.ward?.owns(this.prompt) && this.ward.waiting) this.launchWard();
      else if (this.canTribute(this.prompt)) this.startTribute(this.prompt);
      // While a giving plays, the altar waits for it.
      else if (this.level === this.outdoor && this.prompt.sprite === 'altar' && this.tribute) return;
      else if (this.level === this.outdoor && this.prompt.sprite === 'altar' && this.tributed)
        this.callbacks.onInteract({ ...this.prompt, lines: [...(this.prompt.lines ?? []), `${this.tributed} ${this.tributed === 1 ? 'gem' : 'gems'} given here so far.`] });
      else if (!this.level.room?.use?.(this.prompt)) this.callbacks.onInteract(this.prompt);
      return;
    }
    if (!this.paused && !this.busy && this.minigame?.key?.(k, e.repeat)) return;
    const ability = abilitiesFor(this.sprite).find(a => a.key === k);
    if (ability) {
      if (!e.repeat && !this.paused && !this.travel) this.trigger(ability, this.keyTarget(ability));
      return;
    }
    // Zoom goes by what the key prints, as AZERTY's - and = aren't where a US keyboard has them (its - is on the 6).
    if (e.key === '=' || e.key === '+') this.zoom = clamp(this.zoom * 1.15, MIN_ZOOM, MAX_ZOOM);
    if (e.key === '-') this.zoom = clamp(this.zoom / 1.15, MIN_ZOOM, MAX_ZOOM);
    if (DEV && k === 'f') { this.fogEnabled = !this.fogEnabled; this.updateFov(); }
    if (DEV && k === 'p' && !e.repeat) {
      this.bossFrozen = !this.bossFrozen;
      // Warnings already laid would hang on the floor until it resumes.
      if (this.bossFrozen) this.level.telegraphs.clear();
      console.info(`bosses ${this.bossFrozen ? 'frozen' : 'resumed'} (P)`);
    }
    this.keys.add(k);
  };
  private onKeyUp = (e: KeyboardEvent) => this.keys.delete(keyOf(e));
  private onBlur = () => this.keys.clear();
  private onContextMenu = (e: Event) => e.preventDefault();

  private onPointerDown = (e: PointerEvent) => {
    this.pointer = { x: e.clientX, y: e.clientY };
    if (this.engaged) {
      e.preventDefault();
      if (!this.paused && !this.busy) this.toRoom('down', e);
      return;
    }
    const ability = abilitiesFor(this.sprite).find(a => a.button === e.button);
    if (!ability || this.paused || this.busy) return;
    e.preventDefault();
    this.trigger(ability, this.tileAt(this.pointer), this.worldAt(this.pointer));
  };
  private onPointerMove = (e: PointerEvent) => {
    this.pointer = { x: e.clientX, y: e.clientY };
    if (this.engaged && !this.paused && !this.busy) this.toRoom('move', e);
  };
  private onPointerUp = (e: PointerEvent) => { if (this.engaged) this.toRoom('up', e); };
  /** Changing level, through the iris or beaming. */
  private get busy() { return !!this.travel || !!this.beaming; }
  /** A pointer event for the room's minigame, at its world pixel. */
  private toRoom(kind: 'down' | 'move' | 'up', e: PointerEvent) {
    const w = this.worldAt({ x: e.clientX, y: e.clientY });
    this.level.room?.pointer?.(kind, w.x * B, w.y * B, e.button, e.buttons);
  }

  /** A screen point in tiles, tile (x, y) spanning [x, x + 1). */
  private worldAt(p: { x: number; y: number }): Point {
    // The showcase moves the host by a CSS transform every frame: its box is read live.
    const r = this.tour ? this.app.canvas.getBoundingClientRect() : (this.canvasRect ??= this.app.canvas.getBoundingClientRect());
    const s = this.camera.scale.x;
    return { x: (p.x - r.left - this.camera.position.x) / s / B, y: (p.y - r.top - this.camera.position.y) / s / B };
  }
  private tileAt(p: { x: number; y: number }): Point {
    const w = this.worldAt(p);
    return { x: Math.floor(w.x), y: Math.floor(w.y) };
  }

  /** A keyed dash goes the held way, else toward the pointer, else ahead; other keyed spells aim at the pointer. */
  private keyTarget(ability: Ability): Point {
    const [dx, dy] = this.heldDirection(), { x, y } = this.tile;
    if (ability.kind === 'dash' && (dx || dy)) return { x: x + dx * ability.range, y: y + dy * ability.range };
    return this.pointer ? this.tileAt(this.pointer) : { x: x + this.facing * ability.range, y };
  }

  /** `at`, the exact point clicked, makes unit casts take only a camp near it; keyed casts take the nearest. */
  private trigger(ability: Ability, tile: Point, at?: Point) {
    // A minigame without combat: attacks and spells do nothing.
    if (this.minigame && !this.minigame.combat) return;
    if (this.move) this.queued = { ability, tile, at };
    else this.cast(ability, tile, at);
  }

  private heldDirection(): [number, number] {
    const k = this.keys;
    const dx = (+(k.has('d') || k.has('arrowright'))) - (+(k.has('a') || k.has('arrowleft')));
    const dy = (+(k.has('s') || k.has('arrowdown'))) - (+(k.has('w') || k.has('arrowup')));
    return [dx, dy];
  }

  // ------------------------------------------------------------------ frame

  private update(dt: number) {
    // Any shader link still under way at load.
    settleLinks();
    dt = Math.min(dt, 0.05);
    this.time += dt;
    if (!this.paused) this.playClock += dt;
    // A way out stepped onto while play was held is taken once it resumes, before a key still held can step off it.
    if (this.exitDue && !this.paused && !this.busy && !this.move) { this.exitDue = false; this.checkExits(); }
    // The partner first, so a step the player starts it on this frame (`follow`) waits for the next one, as the
    // player's own does: the two then land in the same frame.
    this.stepPartner(dt);
    this.stepPlayer(dt);
    this.guardPartner();
    this.updateCamera(dt);
    this.animateUnits(dt);
    this.updateBeaming(dt);
    this.updateCamps();
    this.updateMine(dt);
    this.updateBoss(dt);
    this.updateEffects(dt);
    this.updateHits();
    this.updateHealth(dt);
    this.updateStuns();
    this.updateAbilityHud();
    this.updateAbilityBar();
    this.updateMarkers();
    this.updateCursor();
    const view = this.viewRect(), outdoors = this.level === this.outdoor, feet = this.playerFeet;
    feet.x = this.player.x; feet.y = this.player.y;
    if (outdoors) {
      this.foliage.update(this.time, dt, feet, view);
      // Whole art pixels, so the clouds' steps stay on the ground's grid as they drift.
      const px = B / ART_RES;
      this.clouds.tilePosition.set(Math.round((this.time * 9) / px) * px, Math.round((this.time * 4) / px) * px);
      if (this.ward) this.updateWard();
      this.fog.update(dt, this.time, view);
      for (const b of this.buildings) b.update(this.time, this.player, view);
      this.cullBuildings(view);
    }
    // Out of every room's sight, a stray that bolted comes home. On the play clock, as its pets and frights: held with play.
    this.strayOut = outdoors;
    this.strays?.update(this.paused ? 0 : dt, this.playClock, this.straySeen);
    if (outdoors) {
      this.updatePrize(dt);
    } else if (!this.minigame) {
      this.updateRoom(this.roomFrameOf(dt, this.time));
      // Rubble comes and goes in a room with sight, so what the player sees is cast again whenever it or the tiles change.
      if (this.level.room!.sight) this.updateFov();
    } else if (!this.paused || this.survey) {
      // A minigame holds still, its clock too, while play is held; showing a new map whole, it is drawn as it stands,
      // no time passing, so its guards and their sight show from the start.
      const step = this.paused ? 0 : dt;
      this.updateRoom(this.roomFrameOf(step, this.playClock));
      // Rubble comes and goes in a room with sight, so what the player sees is cast again whenever it or the tiles change.
      if (this.level.room!.sight) this.updateFov();
    }
    this.updateMotes(dt);
    this.updateSparkles(dt, view);
    this.updateGemFlights(dt);
    this.updateTribute(dt);
    this.updateTravel(dt);
    // A game's rules wait for the iris to open.
    if (this.minigame && !this.busy && !this.dead) this.arcade.tick();
    if (this.deathScene && !this.deathScene.update(dt, this.app.screen.width, this.app.screen.height)) this.deathScene = null;
    // The effects belong to the islands, but for the grade, which is the camera's.
    if (this.fx.length) {
      const f = this.fxFrameOf(dt);
      for (const m of this.fx) if (outdoors || m.name === 'grade') m.update(f);
    }
    // Their camera shake too, which a room never sees.
    if (!outdoors) this.fxShake.x = this.fxShake.y = 0;
    // The place's bed: the island's outdoors, the room's inside. The showcase is silent. Where the player is now, not
    // at the frame's start: a door taken this frame has already switched the level (and its world).
    const out = this.level === this.outdoor;
    const bed = this.options.showcase ? null : this.bed(out, dt);
    sound.ambience(bed);
    // And its music, none in a fight with a boss; a little lower while monsters are awake.
    sound.music(!bed || this.fighting || (!out && NO_MUSIC.has(this.level.name)) ? null : BED_MUSIC[bed] ?? (out ? 'music-meadow' : 'music-rooms'));
    sound.combat(this.level.units.some(u => u.awake && !u.dead));
    sound.update();
    // Last, once everything has moved.
    settleDepths();
  }

  // ------------------------------------------------------------------ levels

  /** Through the iris to a portal, resolved once the view is covered (a room is built then, out of sight). */
  private travelTo(to: () => Portal) {
    if (this.travel || this.beaming || this.dead) return;
    this.travel = { to, t: 0, switched: false };
    this.queued = null;
  }

  private updateTravel(dt: number) {
    const tr = this.travel, { width, height } = this.app.screen;
    if (!tr) return;
    tr.t += dt;
    if (!tr.switched && tr.t >= IRIS_CLOSE + IRIS_HOLD && !this.move) {
      tr.switched = true;
      this.switchLevel(tr.to());
      tr.t = IRIS_CLOSE + IRIS_HOLD;
    }
    const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
    const open = tr.switched ? smooth((tr.t - IRIS_CLOSE - IRIS_HOLD) / IRIS_OPEN) : 1 - smooth(tr.t / IRIS_CLOSE);
    // Centred on the player's body, a little above the feet.
    const s = this.camera.scale.x, cx = this.camera.position.x + this.player.x * s, cy = this.camera.position.y + (this.player.y - B * 0.55) * s;
    const far = Math.hypot(Math.max(cx, width - cx), Math.max(cy, height - cy));
    this.iris.draw(width, height, cx, cy, open * (far + 2), (B / ART_RES) * s);
    if (tr.switched && open >= 1) { this.travel = null; this.iris.view.visible = false; }
  }

  /** Moves the player, its partner and the camera to a portal's level and tile at once; `snapFog` off eases the fog open. */
  private switchLevel(p: Portal, snapFog = true) {
    if (this.engaged) this.level.room?.leave?.();
    this.frameT = 0;
    this.framing = null;
    const from = this.level, to = p.level === 'outdoor' ? this.outdoor : this.room(p.level);
    if (from === this.outdoor) this.outdoorTile = { ...this.tile };
    this.clearCombat(from);
    if (from !== to && from.boss?.started && !from.boss.defeated) this.resetBoss(from);
    this.showLevel(from, false);
    this.showLevel(to, true);
    this.level = to;
    this.backdrop.tint = to === this.outdoor ? 0xffffff : 0x000000;
    this.tile = { x: p.x, y: p.y };
    if (p.facing) this.facing = p.facing;
    this.carry(this.player, this.tile);
    this.player.sprite.scale.x = this.facing * Math.abs(this.player.sprite.scale.x);
    const f = this.partner;
    if (f) {
      const spot = this.partnerSpot();
      f.move = null;
      f.facing = this.facing;
      if (spot) { f.tile = spot; this.carry(f.unit, spot); f.unit.sprite.scale.x = f.facing * Math.abs(f.unit.sprite.scale.x); }
      else this.setPartner(champion(this.champ)!.partner);
    } else this.findPartner();
    if (from !== to) {
      if (from.room?.minigame) this.endMinigame(from.room.minigame);
      if (to.room?.minigame) this.beginMinigame(to);
    }
    this.roomZoom = this.roomView()?.zoom ?? 1;
    this.cam = this.cameraTarget();
    this.updateCamera(0);
    this.updateFov(snapFog);
    this.updatePrompt();
    // The crowd greets whoever walks in.
    to.room?.cheer?.();
  }

  /**
   * Everything in flight on a level called off: spells, stars, flashes, warnings and loot. What was chasing the player
   * loses it. Changing level and respawning both start clean.
   */
  private clearCombat(level: Level) {
    for (const e of this.effects) e.effect.dispose();
    this.effects = [];
    for (const s of this.stuns.values()) s.orbit.destroy();
    this.stuns.clear();
    for (const u of this.hits.keys()) { u.sprite.tint = 0xffffff; this.positionUnit(u); }
    this.hits.clear();
    for (const u of level.units) { u.awake = undefined; if (u.bar) u.bar.view.visible = false; }
    level.telegraphs.clear();
    for (const f of this.gemFlights) f.g.destroy();
    this.gemFlights = [];
    // A giving cut short has given all the same.
    this.endTribute();
    this.stunnedUntil = 0;
    this.move = this.queued = null;
  }

  /** Moves a unit's sprite, shadow and bar into this level's layers, standing on a tile. */
  private carry(u: Unit, t: Point) {
    this.sorted.addChild(u.sprite);
    this.shadows.addChild(u.shadow);
    if (u.bar) this.bars.addChild(u.bar.view);
    u.x = (t.x + 0.5) * B;
    u.y = (t.y + 0.72) * B;
    u.nudge = undefined;
    if (u === this.player) this.gait.ground();
    else if (u === this.partner?.unit) this.partner.gait.ground();
    this.placeUnit(u, 0);
  }

  private exitAt(x: number, y: number) {
    return this.world.exits.find(e => x >= e.x0 && x < e.x0 + e.width && y >= e.y0 && y < e.y0 + e.height);
  }

  /** Stepping onto an exit: its portal, or back out of the door into this room. */
  private checkExits() {
    const exit = this.exitAt(this.tile.x, this.tile.y);
    if (!exit) return;
    // A minigame's ways out lead back to the arcade, asking first mid-run.
    if (this.minigame) { this.arcade.leave(); return; }
    const name = this.level.name;
    if (!this.travel && !this.beaming && !this.dead) sound.play('door');
    this.travelTo(() => {
      if (exit.to) return exit.to;
      const door = this.outdoor.world.entities.find(e => e.door === name);
      return door ? { level: 'outdoor', ...this.outdoor.world.doorstep(door) } : { level: 'outdoor', ...this.spawn };
    });
  }

  // ------------------------------------------------------------------ teleport

  /** Whether the teleport menu may open: in play, and not already changing level. */
  get canTeleport() { return !!this.player && !this.dead && !this.paused && !this.busy; }
  /** The player is changing level: through the iris, or beaming out or in. */
  get changingLevel() { return this.busy; }

  /**
   * Beams the player to one of the teleport menu's places (`TELEPORTS`' ids), from any level: out where it stands,
   * then in outdoors at the place. A fight it leaves waits again, fresh, as one walked away from does.
   */
  teleport(id: string): boolean {
    if (!this.player || this.dead || this.busy || !this.destination(id)) return false;
    this.queued = null;
    // Out of view (at the war room's table, framed on it), there is nothing to watch go: it lands at once.
    const v = this.viewRect({ x0: 0, y0: 0, x1: 0, y1: 0 }), p = this.player, seen = p.x >= v.x0 + B && p.x <= v.x1 - B && p.y >= v.y0 + B && p.y <= v.y1 - 2 * B;
    this.beaming = { to: () => this.destination(id) ?? { level: 'outdoor', ...this.outdoor.world.start }, t: seen ? 0 : BEAM_OUT, switched: false, beams: this.beams('out') };
    if (seen) this.sfx('teleport-out');
    return true;
  }

  /**
   * Where a teleport lands, outdoors: the spawn; the walkable tile in front of a room's door (as walking out of it
   * does); or on the walk into Fish's clearing, facing it.
   */
  private destination(id: string): Portal | null {
    const w = this.outdoor.world, home = (this.lair ?? this.fishLair())?.home;
    const door = w.entities.find(e => e.door === id);
    const at = id === 'spawn' ? w.start : id === 'fish' ? this.fishSpot : door ? w.doorstep(door) : null;
    const spot = at && this.nearestWalkable(w, at);
    if (!spot) return null;
    return { level: 'outdoor', ...spot, facing: id === 'fish' && home ? Math.sign(home.x - spot.x) || undefined : undefined };
  }

  /** The walkable tile nearest a point, a few tiles out at most. */
  private nearestWalkable(w: World, p: Point): Point | null {
    for (let r = 0; r < 4; r++)
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++)
        if (Math.max(Math.abs(dx), Math.abs(dy)) === r && w.walkable(p.x + dx, p.y + dy)) return { x: p.x + dx, y: p.y + dy };
    return null;
  }

  /**
   * The walkable tile nearest a point that `ok` allows, the point itself first, a few steps out at most over open
   * ground (bodies and camps aside, never across a wall or water).
   */
  private nearestOnFoot(w: World, p: Point, ok: (p: Point) => boolean): Point | null {
    const open = (x: number, y: number) => w.at(x, y) === Tile.Ground || w.at(x, y) === Tile.Bush;
    if (!open(p.x, p.y)) return null;
    const seen = new Set([p.y * w.width + p.x]);
    for (let ring = [{ x: p.x, y: p.y }], r = 0; r < 4 && ring.length; r++) {
      const next: Point[] = [];
      for (const c of ring) {
        if (w.walkable(c.x, c.y) && ok(c)) return c;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const x = c.x + dx, y = c.y + dy, i = y * w.width + x;
          if ((dx || dy) && w.inBounds(x, y) && open(x, y) && !seen.has(i)) { seen.add(i); next.push({ x, y }); }
        }
      }
      ring = next;
    }
    return null;
  }

  /**
   * On the shortest walk from the spawn into Fish's clearing, the tile nearest the crew from which every tile within
   * FISH_MARGIN still leaves it asleep. Measured on the fresh crew, before anything has moved.
   */
  private fishApproach(): Point | null {
    const w = this.outdoor.world, home = (this.lair ?? this.fishLair())?.home, boss = this.outdoor.boss;
    if (!home) return null;
    const W = w.width, from = new Int32Array(W * w.height).fill(-2), start = home.y * W + home.x, goal = w.start.y * W + w.start.x;
    // Over open ground, bodies and camps aside: they stand on the way, not across it.
    const open = (x: number, y: number) => w.at(x, y) === Tile.Ground || w.at(x, y) === Tile.Bush;
    from[start] = -1;
    for (let q = [start], i = 0; i < q.length && from[goal] === -2; i++) {
      const c = q[i], x = c % W, y = (c / W) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const n = (y + dy) * W + x + dx;
        if ((dx || dy) && open(x + dx, y + dy) && from[n] === -2) { from[n] = c; q.push(n); }
      }
    }
    if (from[goal] === -2) return null;
    const path: Point[] = [];
    for (let c = goal; c >= 0; c = from[c]) path.push({ x: c % W, y: (c / W) | 0 });
    path.reverse();
    const wakes = (p: Point) => (boss ? boss.wakes(p) : cheb(p, home) <= FISH_WAKE);
    const near = (p: Point) => {
      for (let dy = -FISH_MARGIN; dy <= FISH_MARGIN; dy++) for (let dx = -FISH_MARGIN; dx <= FISH_MARGIN; dx++) if (wakes({ x: p.x + dx, y: p.y + dy })) return true;
      return false;
    };
    return path.find(p => w.walkable(p.x, p.y) && !near(p)) ?? null;
  }

  /** A beam on each of the player's bodies, in this level. */
  private beams(dir: 'out' | 'in'): Beam[] {
    const layer = this.level.room?.effectLayer?.() ?? this.sorted;
    const tiles = this.partner ? [this.tile, this.partner.tile] : [this.tile];
    return tiles.map(t => new Beam(this.atlases, layer, this.shadows, { x: t.x, y: t.y + 0.22 }, dir));
  }

  /**
   * Beams out where the player stands, then, once it has gone (and any step has landed), moves it, the camera and the
   * fight off at once, and beams it in at the far end, the fog easing open round it.
   */
  private updateBeaming(dt: number) {
    const b = this.beaming;
    if (!b) return;
    b.t += dt;
    for (const beam of b.beams) beam.clock += dt;
    if (!b.switched && b.t >= BEAM_OUT && !this.move && !this.partner?.move) {
      for (const beam of b.beams) beam.destroy();
      // A champion swap beams back in where it stood, as the new champion, without the teleport's sounds.
      if (b.swap) this.swapBody(b.swap, false);
      else {
        const from = this.level;
        if (from.boss?.started && !from.boss.defeated) this.resetBoss(from);
        this.unseenFor = 0;
        this.fightZoom = 1;
        this.kick = 0;
        this.switchLevel(b.to!(), false);
        // The beam's own ground shows at once; the rest of the sight eases open round it.
        if (this.level.fog) this.fog.open(this.tile.x, this.tile.y, ARRIVAL_SIGHT);
      }
      b.switched = true;
      b.t = 0;
      b.beams = this.beams('in');
      if (!b.swap) this.sfx('teleport-in');
    }
    const t = b.switched ? Math.min(1, b.t / BEAM_IN) : Math.min(1, b.t / BEAM_OUT), bodies = this.champions();
    b.beams.forEach((beam, i) => { const u = bodies[i]; if (u) this.pose(u, beam.update(t)); });
    if (b.switched && t >= 1) {
      for (const beam of b.beams) beam.destroy();
      for (const u of bodies) this.pose(u, null);
      this.beaming = null;
    }
  }

  /** A body as a beam draws it, over its pose for this frame (a step's or a breath's), or back to its own. */
  private pose(u: Unit, p: BeamPose | null) {
    u.lift = p?.lift ?? 0;
    u.sprite.alpha = p?.alpha ?? 1;
    if (p) {
      u.sprite.scale.x *= p.sx;
      u.sprite.scale.y *= p.sy;
      u.shadow.scale.x *= 1 - (0.5 * p.lift) / B;
    }
    this.positionUnit(u);
  }

  /** Every creature and prop, the player and its partner included, refreshed once a frame. */
  private fxUnitList(): FxUnit[] {
    if (this.fxUnitsAt === this.time) return this.fxUnits;
    this.fxUnitsAt = this.time;
    const list: FxUnit[] = this.outdoor.units.map(u => ({ name: u.entity!.sprite, x: u.x, y: u.y, body: u.sprite, entity: u.entity }));
    if (this.level !== this.outdoor) return (this.fxUnits = list);
    list.push({ name: this.sprite, x: this.player.x, y: this.player.y, body: this.player.sprite });
    if (this.partner) list.push({ name: 'partner', x: this.partner.unit.x, y: this.partner.unit.y, body: this.partner.unit.sprite });
    return (this.fxUnits = list);
  }

  private fxMove(fx: number, fy: number, tx: number, ty: number, kind: MoveKind) {
    if (this.level !== this.outdoor) return;
    for (const m of this.fx) m.move?.({ x: fx, y: fy }, { x: tx, y: ty }, kind);
    // Brushing into a bush or out of one, as fx/rustle.ts shivers its blades (by its tiles): softer leaving, harder in a dash.
    const bush = (x: number, y: number) => this.world.isBush(Math.floor(x / B), Math.floor(y / B - 0.22));
    const into = bush(tx, ty), out = bush(fx, fy);
    if (into || out) sound.play('step-bush', { gain: (into ? 1 : 0.6) * (kind === 'dash' ? 1.4 : 1) });
  }

  /** The player where its move has got to: along its line, hopping and squashing with the hop (a dash slides flat). */
  private posePlayer(m: Move) {
    const p = this.player, t = Math.min(1, m.t);
    p.x = lerp(m.fx, m.tx, t);
    p.y = lerp(m.fy, m.ty, t);
    // A step hops on the walk's beat; a dash slides flat, as the visualiser's does, but for a hop still coming down.
    this.hop(p, this.facing, this.gait.bounce);
  }

  /** A body raised `bounce` (0 to 1) of a hop, stretched up through it. */
  private hop(u: Unit, facing: number, bounce: number) {
    this.placeUnit(u, bounce * B * 0.16);
    const s = B / 40;
    u.sprite.scale.set(facing * s * (1 + 0.06 * bounce), s * (1 - 0.05 * bounce));
  }

  /**
   * A step a held key chains on in the frame the last one landed starts `spare` ms in: the time the frame ran past
   * the landing. Started at its beginning, the walk would stand still for most of a frame at some tiles (whenever a
   * step's frames add up a hair short of its length, and so land a frame later), while the camera's easing carried on
   * toward the player, so the player jerked back a few pixels on screen. The partner's step, started with it, starts
   * as far in.
   */
  private carrySpare(spare: number) {
    if (spare <= 0 || !this.move) return;
    this.move.t = spare / this.move.dur;
    this.posePlayer(this.move);
    // `stepPartner` has run this frame, so a partner's move still at 0 is the one just started with this step.
    const f = this.partner?.move;
    if (f && f.t === 0) {
      f.t = spare / f.dur;
      this.stepPartner(0);
    }
  }

  /** Outdoors, the island whose bed plays, and one the player has stood on for `for` seconds that may take over. */
  private bedIsland: { bed: string; next: string; for: number } | null = null;

  /** The bed for where the player is: the room's, or the island's once its theme has held a moment. */
  private bed(outdoors: boolean, dt: number): string | null {
    if (!outdoors) { this.bedIsland = null; return ROOM_BEDS[this.level.name] ?? null; }
    const here = ISLAND_BEDS.get(this.world.islandAt(this.tile.x, this.tile.y).theme) ?? 'amb-meadow';
    const b = (this.bedIsland ??= { bed: here, next: here, for: 0 });
    if (here !== b.next) { b.next = here; b.for = 0; }
    b.for += dt;
    if (b.next !== b.bed && b.for >= BED_HOLD) b.bed = b.next;
    return b.bed;
  }

  /** The footstep for the ground under the player: by the island's theme outdoors, a floor in a room. */
  private ground(): string {
    if (this.level !== this.outdoor) return 'step-floor';
    const t = this.world.islandAt(this.tile.x, this.tile.y).theme;
    return t === SNOW ? 'step-snow' : t === BARREN || t === SLATE ? 'step-stone' : t === AUTUMN ? 'step-leaves' : 'step-grass';
  }

  /** A sound from a tile, placed against the player's. */
  private sfx(event: string, at?: Point, o: { rate?: number; gain?: number } = {}) {
    sound.play(event, { ...o, dx: at ? at.x - this.tile.x : 0, dy: at ? at.y - this.tile.y : 0 });
  }

  private stepPlayer(dt: number) {
    const p = this.player;
    // The hop's beat, with a footstep as each lands; one still in the air once the walk stops comes down in place.
    const landed = this.gait.update(dt, !!this.move && !this.move.dash);
    if (landed) sound.play(this.ground());
    if (!this.move && (landed || this.gait.airborne)) this.hop(p, this.facing, this.gait.bounce);
    let spare = 0;
    if (this.move) {
      const m = this.move;
      m.t += (dt * 1000) / m.dur;
      this.posePlayer(m);
      if (m.t >= 1) {
        spare = (m.t - 1) * m.dur;
        this.move = null;
        if (this.level === this.outdoor) for (const fx of this.fx) fx.land?.({ x: p.x, y: p.y }, m.dash ? 'dash' : 'step');
        if (m.dash) sound.play(this.ground(), { gain: 1.6, rate: 0.85 });
        this.minigame?.landed?.();
        this.updateFov();
        this.updatePrompt();
        if (this.paused) this.exitDue = true;
        else this.checkExits();
        this.findPartner();
        const q = this.queued;
        this.queued = null;
        if (q && !this.paused) this.cast(q.ability, q.tile, q.at);
      }
      if (this.move) return;
    }
    if (this.paused || this.busy || this.engaged || this.playClock < this.stunnedUntil || this.minigame?.held?.()) return;
    let [dx, dy] = this.heldDirection();
    if (!dx && !dy) return;
    const { x, y } = this.tile;
    const walk = this.minigame?.step;
    if (walk) {
      this.stepTwins(walk(dx, dy), dx, dy);
      this.carrySpare(spare);
      return;
    }
    // Slide along walls when a diagonal is blocked.
    if (!this.world.walkable(x + dx, y + dy)) {
      if (dx && dy && this.world.walkable(x + dx, y)) dy = 0;
      else if (dx && dy && this.world.walkable(x, y + dy)) dx = 0;
      else { if (dx) this.facing = dx; this.bump(x + dx, y + dy); return; }
    }
    if (dx) this.facing = dx;
    this.tile = { x: x + dx, y: y + dy };
    this.move = { fx: p.x, fy: p.y, tx: (this.tile.x + 0.5) * B, ty: (this.tile.y + 0.72) * B, t: 0, dur: dx && dy ? DIAGONAL_MS : STEP_MS };
    const reach = this.exitAt(this.tile.x, this.tile.y)?.reach;
    if (reach !== undefined) {
      const m = this.move;
      m.tx = lerp(m.fx, m.tx, reach);
      m.ty = lerp(m.fy, m.ty, reach);
      this.checkExits();
    }
    this.follow(x, y, this.move.dur);
    this.fxMove(p.x, p.y, this.move.tx, this.move.ty, 'step');
    this.carrySpare(spare);
  }

  /**
   * A minigame's own step (the Mirror Hall's): Cassi and Issac each to where the room says, in time, a body that stays put standing flat for
   * the step's length (so a held key waits for it). A body a wall stops bumps it: it leans the way it was sent, eased
   * in like a step, and springs back eased out, on whole sprite pixels, over the step's length. A placing (undo,
   * restart) or the next step replaces the body's tile, which ends its bump (`carry` stands it flat).
   */
  private stepTwins(to: { a: Point; b: Point } | null, dx: number, dy: number) {
    if (!to) { if (dx) this.facing = dx; return; }
    const p = this.player, f = this.partner, dur = dx && dy ? DIAGONAL_MS : STEP_MS;
    const still = (a: Point, b: Point) => a.x === b.x && a.y === b.y;
    const bump = (u: Unit, tile: () => Point, sx: number) => {
      // How far it leans, in sprite pixels: 6 straight, 4 a side on a diagonal. Out over the first 40%, back over the rest.
      const art = B / 40, lean = dx && dy ? 4 : 6, own = tile(), out = 0.4;
      const place = (k: number) => {
        u.nudge = k ? { x: Math.round(sx * lean * k) * art, y: Math.round(dy * lean * k) * art } : undefined;
        this.positionUnit(u);
      };
      this.effects.push({
        t: 0, owner: u,
        effect: {
          durationMs: dur, impactMs: dur * out,
          sample: ms => {
            // Placed again (which stands it flat) or stepping on: the bump is over.
            if (tile() !== own) return;
            const t = Math.min(1, Math.max(0, ms / dur)), r = (t - out) / (1 - out);
            place(t < out ? (t / out) ** 2 : (1 - r) * (1 - r) * (1 + 2 * r));
          },
          dispose: () => { if (tile() === own) place(0); },
        },
      });
    };
    // A bump the last step left a frame short of its end is over.
    p.nudge = undefined;
    if (f) f.unit.nudge = undefined;
    const stay = still(to.a, this.tile);
    if (dx) this.facing = dx;
    this.tile = { ...to.a };
    this.move = { fx: p.x, fy: p.y, tx: (to.a.x + 0.5) * B, ty: (to.a.y + 0.72) * B, t: 0, dur, dash: stay };
    if (stay) bump(p, () => this.tile, dx);
    if (!f) return;
    if (dx) f.facing = -dx;
    const fStay = still(to.b, f.tile);
    f.tile = { ...to.b };
    f.move = { fx: f.unit.x, fy: f.unit.y, tx: (to.b.x + 0.5) * B, ty: (to.b.y + 0.72) * B, t: 0, dur, dash: fStay };
    if (fStay) bump(f.unit, () => f.tile, -dx);
  }

  /** Stands the player and its partner on two tiles at once (the Mirror Hall's start, undo or restart). */
  private placeTwins(a: Point, b: Point) {
    this.move = this.queued = null;
    this.tile = { ...a };
    this.carry(this.player, a);
    const f = this.partner;
    if (f) {
      f.move = null;
      f.tile = { ...b };
      f.facing = -this.facing;
      this.carry(f.unit, b);
      f.unit.sprite.scale.x = f.facing * Math.abs(f.unit.sprite.scale.x);
    }
  }

  /**
   * The partner steps into the tile the player just left, in time with it, unless a blow is coming down on that tile
   * (the player has just stepped out of it): then onto another free tile beside the player, a step from its own.
   */
  private follow(x: number, y: number, dur: number, dash = false) {
    const f = this.partner;
    if (!f || (f.tile.x === x && f.tile.y === y)) return;
    let to: Point | null = { x, y };
    if (this.level.telegraphs.threatens(to, this.fightTime)) to = this.partnerRefuge(f.tile, dash ? 2 : 1, { x, y }) ?? to;
    if (to.x === f.tile.x && to.y === f.tile.y) return;
    this.partnerTo(to, dur, dash);
  }

  private partnerTo(to: Point, dur: number, dash = false) {
    const f = this.partner!;
    if (to.x !== f.tile.x) f.facing = Math.sign(to.x - f.tile.x);
    f.tile = { ...to };
    f.move = { fx: f.unit.x, fy: f.unit.y, tx: (to.x + 0.5) * B, ty: (to.y + 0.72) * B, t: 0, dur, dash };
  }

  /**
   * A tile for the partner clear of every warning: beside the player, within `reach` of `from`, nearest `near`; its own
   * tile counts if it is beside the player and clear. Null if none.
   */
  private partnerRefuge(from: Point, reach: number, near: Point): Point | null {
    const tg = this.level.telegraphs, now = this.fightTime, me = this.tile;
    let best: Point | null = null, bestD = Infinity;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const p = { x: me.x + dx, y: me.y + dy };
      if ((!dx && !dy) || Math.max(Math.abs(p.x - from.x), Math.abs(p.y - from.y)) > reach) continue;
      if (!(p.x === from.x && p.y === from.y) && !this.world.walkable(p.x, p.y)) continue;
      if (tg.threatens(p, now)) continue;
      const d = Math.hypot(p.x - near.x, p.y - near.y);
      if (d < bestD) { bestD = d; best = p; }
    }
    return best;
  }

  /**
   * The partner, standing on a warning it has had PARTNER_SEES to notice, steps off it, as a player steering it would:
   * the player steers only its lead body here.
   */
  private guardPartner() {
    const f = this.partner;
    if (!f || f.move || this.paused || this.busy || this.playClock < this.stunnedUntil) return;
    if (!this.level.telegraphs.threatens(f.tile, this.fightTime, PARTNER_SEES)) return;
    const to = this.partnerRefuge(f.tile, 1, f.tile);
    if (to && (to.x !== f.tile.x || to.y !== f.tile.y)) this.partnerTo(to, STEP_MS);
  }

  private stepPartner(dt: number) {
    const f = this.partner, m = f?.move;
    if (!f) return;
    // Its own hop, on the same beat as the player's: the two start walking together, so they hop together.
    const landed = f.gait.update(dt, !!m && !m.dash);
    if (!m) { if (landed || f.gait.airborne) this.hop(f.unit, f.facing, f.gait.bounce); return; }
    m.t += (dt * 1000) / m.dur;
    const t = Math.min(1, m.t), u = f.unit;
    u.x = lerp(m.fx, m.tx, t);
    u.y = lerp(m.fy, m.ty, t);
    this.hop(u, f.facing, f.gait.bounce);
    if (m.t >= 1) f.move = null;
  }

  /**
   * Where the camera heads: above the player's feet, and in a room held over its middle and kept inside it. `room`:
   * `roomView()`, if the caller has it already.
   */
  private cameraTarget(room?: { x: number; y: number; zoom: number } | null): Point {
    if (this.tour) return this.tour.at(this.time * SHOWCASE_SPEED * B);
    const view = room === undefined ? this.roomView() : room;
    if (view) return this.steered(view);
    let px = this.player.x, py = this.player.y - B * 0.4;
    const c = this.level.room?.camera, foe = this.focus();
    // In a fight the view holds the boss too, over the middle of the two.
    if (foe) { const w = foe.weight ?? 0.5; px += (foe.x - px) * w; py += (foe.y - B * 0.4 - py) * w; }
    // While the ward shows, the view holds on it, leading it as it flies by as much as the camera's easing trails.
    const shot = this.wardShot();
    if (shot) { px = lerp(px, shot.x + shot.vx / FOLLOW, shot.hold); py = lerp(py, shot.y + shot.vy / FOLLOW, shot.hold); }
    if (!c) return { x: px, y: py };
    const { width, height } = this.app.screen, scale = this.viewScale();
    const hw = width / 2 / scale, hh = height / 2 / scale, b = c.bounds, h = c.hold;
    let x = clamp(px, h.x0, h.x1), y = clamp(py, h.y0, h.y1);
    x = clamp(x, px - Math.max(0, hw - c.margin), px + Math.max(0, hw - c.margin));
    y = clamp(y, py - Math.max(0, hh - c.margin), py + Math.max(0, hh - c.margin));
    x = b.x1 - b.x0 <= 2 * hw ? (b.x0 + b.x1) / 2 : clamp(x, b.x0 + hw, b.x1 - hw);
    y = b.y1 - b.y0 <= 2 * hh ? (b.y0 + b.y1) / 2 : clamp(y, b.y0 + hh, b.y1 - hh);
    return { x, y };
  }

  /**
   * A room's own view (`RoomScene.view`), laid out for the player's zoom of 1, at the player's zoom. Zoomed in, on each
   * axis where the room outspans the view, it closes on the point of the player's body that sits where the body sits
   * in the room's view (its feet when low on the screen, its head when high), so the body stays where the room put
   * it, and keeps inside the room's bounds. Zoomed out, the room's view already holds the player, and is kept as it is
   * (the hall's edges each move one way as the player walks, which keeping to its bounds would break).
   */
  private steered(v: Point): Point {
    const b = this.level.room!.camera.bounds, { width, height } = this.app.screen, scale = this.viewScale(), z = this.zoom, p = this.player;
    if (z <= 1) return { x: v.x, y: v.y };
    // `lo` to `hi`: the body's extent on the axis, in world pixels.
    const axis = (want: number, lo: number, hi: number, half: number, b0: number, b1: number) => {
      if (b1 - b0 < 2 * half) return want;
      const f = clamp(((lo + hi) / 2 - (want - half * z)) / (2 * half * z), 0, 1), at = lo + (hi - lo) * f;
      return clamp(at + (want - at) / z, b0 + half, b1 - half);
    };
    return {
      x: axis(v.x, p.x - B / 2, p.x + B / 2, width / 2 / scale, b.x0, b.x1),
      y: axis(v.y, p.y - 1.6 * B, p.y, height / 2 / scale, b.y0, b.y1),
    };
  }

  /** Where a room that steers the view by place wants it for where the player stands; never in a fight. */
  private roomView() {
    return this.fighting ? null : this.level.room?.view?.(this.player) ?? null;
  }

  /** What the camera keeps in view with the player: a fight's boss, or a room's moment. */
  private focus(): (Point & { weight?: number }) | null {
    return this.fightFocus() ?? this.level.room?.focus?.() ?? (this.level === this.outdoor ? this.near(this.prize?.memento.framing(this.time)) : null) ?? null;
  }

  /** A point the view could frame with the player: not one it has been beamed far from. */
  private near(p: Point | null | undefined): Point | null {
    return p && Math.hypot(p.x - this.player.x, p.y - this.player.y) < VIEW_TILES * B ? p : null;
  }

  /** The boss body a fight's camera keeps in view, in world pixels: the nearest seen one. */
  private fightFocus(): Point | null {
    if (!this.fighting) return null;
    let best: Point | null = null, far = Infinity;
    for (const u of this.units) {
      const f = u.foe;
      if (!f || f.kind !== 'boss' || f.dead || f.hidden) continue;
      const d = Math.hypot(u.x - this.player.x, u.y - this.player.y);
      if (d < far) { far = d; best = { x: u.x, y: u.y }; }
    }
    return best;
  }

  private viewScale() {
    const { width, height } = this.app.screen;
    if (this.tour) return Math.min(width, height) / (SHOWCASE_TILES * B);
    const scale = (height / (VIEW_TILES * B)) * this.zoom * this.fightZoom * this.roomZoom, out = this.wardShot()?.out ?? 0;
    // Out over the ward's sight, by its logarithm as a minigame's framing glides, unless the view already shows it.
    const fit = Math.min(width, height) / (WARD_VIEW * B);
    return out > 0 && fit < scale ? Math.exp(lerp(Math.log(scale), Math.log(fit), out)) : scale;
  }

  /** What the ward, showing, has the camera frame (`Ward.shot`); outdoors only. */
  private wardShot() { return this.level === this.outdoor ? this.ward?.shot(this.time) ?? null : null; }

  private updateCamera(dt: number) {
    // A fight eases the view out until both the player and the boss fit, with room round them.
    const foe = this.focus(), { width, height } = this.app.screen;
    let want = 1;
    if (foe) {
      const base = (height / (VIEW_TILES * B)) * this.zoom;
      // Eased out only as far as the view reaches toward it.
      const reach = Math.min(1, 2 * (foe.weight ?? 0.5));
      const dx = reach * Math.abs(foe.x - this.player.x) + 6 * B, dy = reach * Math.abs(foe.y - this.player.y) + 6 * B;
      want = clamp(Math.min(width / (dx * base), height / (dy * base)), FIGHT_ZOOM, 1);
    }
    this.fightZoom += (want - this.fightZoom) * (1 - Math.exp(-dt * 2.5));
    // A room's zoom for the player's place eases at the centre's own rate, so the two move as one. Its last sliver
    // (under half a device pixel at the screen's edge) lands at once: against a centre rounded to whole pixels, an
    // easing tail that small only flickers the edges by a pixel.
    const k = 1 - Math.exp(-dt * FOLLOW), room = this.roomView(), zoomTo = room?.zoom ?? 1;
    this.roomZoom = Math.abs(zoomTo - this.roomZoom) * height * this.app.renderer.resolution < 1 ? zoomTo : this.roomZoom + (zoomTo - this.roomZoom) * k;
    const target = this.cameraTarget(room);
    this.cam.x += (target.x - this.cam.x) * k;
    this.cam.y += (target.y - this.cam.y) * k;
    let scale = this.viewScale(), cx = this.cam.x, cy = this.cam.y;
    // A minigame's framing: the view glides out to it and back, centre and zoom together (zoom by its logarithm, so
    // it moves evenly through the scales).
    const frame = this.engaged ? this.level.room?.frame?.() ?? null : null;
    if (frame) this.framing = frame;
    this.frameT = clamp(this.frameT + (frame ? dt : -dt) / FRAME_GLIDE, 0, 1);
    const f = this.framing, e = this.frameT * this.frameT * (3 - 2 * this.frameT);
    if (f && e > 0) {
      const fits = (r: Rect) => Math.min(width / (r.x1 - r.x0), height / (r.y1 - r.y0));
      // A screen that shows all of `fill` at two or more screen pixels an art pixel frames it exactly, rather than
      // closing in on `show`; a smaller one frames `show`, at whole screen pixels to an art pixel where there are two
      // or more, so the minigame's pixels come out even.
      const whole = (fits(f.fill) * B) / ART_RES >= 2, r = whole ? f.fill : f.show;
      let fit = fits(r);
      const art = (fit * B) / ART_RES;
      if (!whole && art >= 2) fit = (Math.floor(art) * ART_RES) / B;
      scale = Math.exp(lerp(Math.log(scale), Math.log(fit), e));
      cx = lerp(cx, (r.x0 + r.x1) / 2, e);
      cy = lerp(cy, (r.y0 + r.y1) / 2, e);
    }
    // A minigame's new map, whole (`survey`), at whole screen pixels to an art pixel where there are two or more; it
    // ends at once where the map already fits the play view.
    const sv = this.survey;
    if (sv) {
      if (!sv.held && !this.busy) sv.t += dt;
      const r = sv.rect;
      let fit = Math.min(width / (r.x1 - r.x0), height / (r.y1 - r.y0));
      const art = (fit * B) / ART_RES;
      if (art >= 2) fit = (Math.floor(art) * ART_RES) / B;
      const g = clamp((sv.t - SURVEY_BEAT) / SURVEY_GLIDE, 0, 1), e = (1 - g) ** 3, play = scale;
      if (fit < play) {
        scale = Math.exp(lerp(Math.log(play), Math.log(fit), e));
        cx = lerp(cx, (r.x0 + r.x1) / 2, e);
        cy = lerp(cy, (r.y0 + r.y1) / 2, e);
      }
      if (!sv.held && (g >= 1 || fit >= play)) this.endSurvey();
    }
    this.camera.scale.set(scale);
    this.kick *= Math.exp(-dt * 12);
    const kx = this.kick > 0.004 ? (Math.random() * 2 - 1) * this.kick * B : 0, ky = this.kick > 0.004 ? (Math.random() * 2 - 1) * this.kick * B : 0;
    const x = width / 2 - (cx + this.fxShake.x + kx) * scale, y = height / 2 - (cy + this.fxShake.y + ky) * scale;
    // On whole device pixels, so a step of the camera moves every edge by the same whole pixels: rounded to CSS
    // pixels, at 125% or 150% each step is 1.25 or 1.5 device pixels and the art's nearest-sampled edges crawl.
    const r = this.app.renderer.resolution, px = Math.round(x * r) / r, py = Math.round(y * r) / r;
    this.camera.position.set(px, py);
    // The showcase's pan is too slow for whole pixels, which step visibly: the world renders on whole pixels as ever,
    // and the compositor carries the canvas the remaining fraction, scaled a pixel past each edge so none shows.
    if (this.tour) {
      const k = 1 + 2 / Math.min(width, height);
      this.host.style.transform = `translate(${x - px}px, ${y - py}px) scale(${k})`;
    }
  }

  /**
   * What depends on the screen's size, laid out again at once with no time passing: the camera, and outdoors the
   * blades and walls culled to the view, the fog's quad and its edge.
   */
  private relayout = () => {
    if (!this.player || this.destroyed) return;
    this.updateCamera(0);
    if (this.level !== this.outdoor) return;
    const view = this.viewRect(), feet = this.playerFeet;
    feet.x = this.player.x; feet.y = this.player.y;
    this.foliage.update(this.time, 0, feet, view);
    this.cullBuildings(view);
    this.fog.update(0, this.time, view);
    const f = this.fxFrameOf(0);
    for (const m of this.fx) if (m.name === 'fogedge') m.update(f);
  };

  /**
   * Out of view, a building's body and shadow hand their children over to `away`; back in view they take them back
   * in order, ahead of any the building added meanwhile, so the scene is as if they had never left. The body and
   * shadow themselves keep their places, so no sorted layer's order moves. A body that is a render group of its own
   * (the brain in a vat's) is then empty, so Pixi's walk of it each frame costs nothing.
   */
  private cullBuildings(view: ViewRect) {
    for (const b of this.buildings) {
      const r = b.box, seen = r.x1 > view.x0 && r.x0 < view.x1 && r.y1 > view.y0 && r.y0 < view.y1;
      if (seen === !b.away) continue;
      // In order: Pixi's `removeChildren` returns them last first.
      if (!seen) { b.away = b.parts.map(c => { const kids = [...c.children]; c.removeChildren(); return kids; }); continue; }
      b.parts.forEach((c, n) => {
        let i = 0;
        for (const k of b.away![n]) if (!k.destroyed && !k.parent) c.addChildAt(k, i++);
      });
      b.away = null;
    }
  }

  /** The world rect on screen, a tile larger each way (two below), into `v`: the frame's rect, worked out again on each call. */
  private viewRect(v: ViewRect = this.viewBox): ViewRect {
    const s = this.camera.scale.x, { width, height } = this.app.screen;
    const x0 = -this.camera.position.x / s, y0 = -this.camera.position.y / s;
    v.x0 = x0 - B; v.y0 = y0 - B; v.x1 = x0 + width / s + B; v.y1 = y0 + height / s + 2 * B;
    return v;
  }

  /** The effects' frame, filled for now (the view as `viewRect` last worked it out). */
  private fxFrameOf(dt: number): FxFrame {
    const f = this.fxFrame;
    f.dt = dt; f.time = this.time; f.scale = this.camera.scale.x; f.player.x = this.player.x; f.player.y = this.player.y;
    return f;
  }

  /**
   * A room's frame: night falls or lifts, the room moves its pieces, then its light map is drawn, once everything in it
   * stands where it's drawn this frame (`RoomContext.light`).
   */
  private updateRoom(f: Parameters<RoomScene['update']>[0]) {
    const level = this.level, night = level.night;
    night?.fade(f.dt);
    level.room!.update(f);
    night?.draw(f.dt);
  }

  /** A room's frame, filled for now (the view as `viewRect` last worked it out). */
  private roomFrameOf(dt: number, time: number) {
    const f = this.roomFrame;
    f.dt = dt; f.time = time; f.player.x = this.player.x; f.player.y = this.player.y;
    return f;
  }

  private animateUnits(dt: number) {
    // A breath is the clock's alone, so one out of view can skip it and be right again on coming into view.
    const v = this.viewRect(), m = 2 * B;
    for (const u of this.units) {
      if (u.entity?.sprite === 'altar') {
        // Raised and trembling while it takes a tribute.
        const t = this.tribute?.altar === u ? this.tribute.anim : null;
        u.sprite.position.y = u.y - B * (0.08 + 0.05 * Math.cos(this.time * 1.6) + (t?.lift ?? 0));
        if (t) u.sprite.position.x = u.x + t.shake * (B / ART_RES);
      }
      else if (u.x < v.x0 - m || u.x > v.x1 + m || u.y < v.y0 - m || u.y > v.y1 + m) continue;
      // Each creature breathes at its own tempo, within 8% of the period, so neighbours drift in and out of step.
      else this.breathe(u, this.time / (BREATH_PERIOD * (0.92 + 0.016 * u.bob)));
    }
    if (!this.move && !this.gait.airborne) {
      this.player.sprite.scale.set(this.facing * (B / 40), B / 40);
      this.playerBreath += dt / (BREATH_PERIOD * 0.85);
      this.breathe(this.player, this.playerBreath);
    }
    if (this.sinking !== null && !this.move) this.sink(clamp((this.time - this.sinking) / SINK_TIME, 0, 1));
    const f = this.partner;
    if (f && !f.move && !f.gait.airborne) {
      f.unit.sprite.scale.set(f.facing * (B / 40), B / 40);
      f.breath += dt / (BREATH_PERIOD * 0.85);
      this.breathe(f.unit, f.breath);
    }
  }

  /** The player's body `k` of the way down a hole: shrinking toward its feet and fading as it drops away, eased. */
  private sink(k: number) {
    const p = this.player, e = k * k * (3 - 2 * k), s = (B / 40) * (1 - 0.6 * e);
    p.sprite.scale.set(this.facing * s, s);
    p.sprite.alpha = 1 - e;
    p.lift = -0.15 * B * e;
    this.positionUnit(p);
  }

  /** Up out of a hole, whole. */
  private unsink() {
    if (this.sinking === null) return;
    this.sinking = null;
    this.player.lift = 0;
    this.player.sprite.alpha = this.player.shadow.alpha = 1;
  }

  private breathe(u: Unit, phase: number) {
    const lift = u.sprite.breathe(phase + u.bob);
    // The shadow draws in a touch as the body rises.
    u.shadow.scale.set(1 - 0.04 * lift, 1);
  }

  private updatePrompt() {
    let found: Entity | null = null;
    for (const e of this.world.entities)
      if (e.label && this.world.reach(e, this.tile.x, this.tile.y) <= 1) found = e;
    const label = found && this.canTribute(found) ? 'Tribute' : found?.label ?? null;
    if (found !== this.prompt || label !== this.promptLabel) {
      this.prompt = found;
      this.promptLabel = label;
      this.callbacks.onPrompt(found && label !== found.label ? { ...found, label: label! } : found);
    }
  }

  /** The islands' altar takes the gems carried, one giving at a time. */
  private canTribute(e: Entity) {
    return this.level === this.outdoor && e.sprite === 'altar' && this.gems > 0 && !this.tribute;
  }

  /** Gems carried, as the purse counts them: those still flying to the altar included. */
  private showGems() {
    const n = this.gems + (this.tribute?.anim.remaining ?? 0);
    if (n === this.shownGems) return;
    this.shownGems = n;
    this.callbacks.onGems?.(n);
  }

  /**
   * The gems carried given to the altar (`tribute.ts`): gone from the champion at once, Prism's Focus with them, the
   * purse counting them down as they land.
   */
  private startTribute(e: Entity) {
    const altar = this.outdoor.units.find(u => u.entity === e);
    if (!altar) return;
    const gems = this.gems, art = B / 40;
    this.gems = 0;
    this.tributed += gems;
    const anim = new Tribute({
      from: () => ({ x: this.player.x, y: this.player.y - B * 0.55 }),
      crystal: () => ({ x: altar.sprite.position.x, y: altar.sprite.position.y - GLYPH * art }),
      foot: { x: altar.x, y: altar.y },
      landed: () => this.showGems(),
      burst: () => { if (this.level === this.outdoor) { this.kick = Math.max(this.kick, 0.12); this.sfx('tribute-burst', { x: altar.x / B - 0.5, y: altar.y / B - 0.5 }); } },
    }, gems);
    this.outdoor.sorted.addChild(anim.view);
    this.outdoor.shadows.addChild(anim.ground);
    this.tribute = { anim, altar };
    this.sfx('tribute-give');
    this.updatePrompt();
  }

  private updateTribute(dt: number) {
    const t = this.tribute;
    if (!t || t.anim.update(dt)) return;
    this.endTribute();
  }

  private endTribute() {
    const t = this.tribute;
    if (!t) return;
    t.anim.destroy();
    t.altar.sprite.position.x = t.altar.x;
    this.tribute = null;
    this.showGems();
    if (this.level === this.outdoor) this.updatePrompt();
  }

  // ------------------------------------------------------------------ abilities

  /** Casts toward a tile if the ability is ready; returns whether it went off. */
  cast(ability: Ability, tile: Point, at?: Point): boolean {
    if (this.playClock < (this.readyAt.get(ability.id) ?? 0) || this.playClock < this.stunnedUntil) return false;
    // Nor while the minigame holds the player (fallen in the Dash Gauntlet, waiting for its overlay).
    if (this.minigame?.held?.()) return false;
    const done = ability.kind === 'ground' ? this.castGround(ability, tile)
      : ability.kind === 'unit' ? this.castUnit(ability, tile, at)
      : ability.kind === 'attack' ? this.castAttack(ability, tile, at)
      : ability.kind === 'self' ? this.castSelf(ability)
      : this.dash(ability, tile);
    if (!done) return false;
    this.readyAt.set(ability.id, this.playClock + (this.minigame?.breakables?.spent.includes(ability.id) ? Infinity : ability.cooldown));
    this.level.room?.cheer?.();
    // A fight starting startles the strays near it.
    if (this.level === this.outdoor) this.strays?.disturb(this.tile, this.playClock);
    return true;
  }

  /** A unit's feet, in tiles with tile centres on whole numbers. */
  private feet(u: Unit): Point { return { x: u.x / B - 0.5, y: u.y / B - 0.5 }; }

  /** A unit's sprite centre, the visualiser's origin and destination for spells; `live` follows the unit as it moves. */
  private centre(u: Unit, live = false): Origin {
    const f = u.frame, offsetX = ((f.width / 2 - f.anchorX) / 40) * Math.sign(u.sprite.scale.x), offsetY = (f.anchorY - f.height / 2) / 40;
    if (!live) return { ...this.feet(u), offsetX, offsetY };
    // Where the body is drawn, hopping or lunging.
    return {
      get x() { return (u.x + (u.nudge?.x ?? 0)) / B - 0.5; },
      get y() { return (u.y - (u.hop ?? 0) + (u.nudge?.y ?? 0)) / B - 0.5; },
      offsetX, offsetY,
    };
  }

  private campAt(x: number, y: number, unseen = false): Unit | undefined {
    return this.units.find(u => this.targetable(u, unseen) && u.entity!.x === x && u.entity!.y === y);
  }

  /** A camp, or a boss's body that is in play (its fight started); `unseen` takes hidden ones too, as area spells do. */
  private targetable(u: Unit, unseen = false): boolean {
    const e = u.entity;
    if (!e || u.dead) return false;
    if (u.foe) return !u.foe.dead && !u.foe.invulnerable && (unseen || !u.foe.hidden) && (u.foe.kind !== 'boss' || !!this.level.boss?.started);
    return CAMPS.has(e.sprite);
  }

  /** Stars over a unit until the stun wears off; a second stun only extends it. */
  private stun(u: Unit) {
    if (u.dead) return;
    if (u.foe) { this.hitFoe(u, 0, true); return; }
    this.wake(u);
    this.callOff(u);
    const s = this.stuns.get(u);
    if (s) s.until = this.playClock + STUN_SECONDS;
    else { this.stuns.set(u, { orbit: new StunOrbit(this.effectContext), until: this.playClock + STUN_SECONDS }); this.sfx('stun', u.entity); }
  }

  private updateStuns() {
    for (const [u, s] of this.stuns) {
      // A boss body's stun keeps the fight's clock, as the boss does.
      if ((u.foe ? this.fightTime : this.playClock) >= s.until) { s.orbit.destroy(); this.stuns.delete(u); continue; }
      s.orbit.place({ x: u.sprite.position.x / B - 0.5, y: u.sprite.position.y / B - 0.5 }, u.frame.anchorY / 40);
    }
  }

  /**
   * The camp in range and in sight that the click picks: with `at`, one whose sprite is within CLICK_LEEWAY of it, the
   * closest (between overlapping sprites, the one centred nearest); else the one nearest the clicked tile.
   */
  private targetAt(range: number, click: Point, at?: Point): Unit | null {
    const { x, y } = this.tile, w = this.world;
    let target: Unit | null = null, best = Infinity;
    for (const u of this.units) {
      const e = u.entity;
      if (!e || !this.targetable(u) || Math.max(Math.abs(e.x - x), Math.abs(e.y - y)) > range || !this.visible[e.y * w.width + e.x]) continue;
      let d = Math.hypot(e.x - click.x, e.y - click.y);
      if (at) {
        const f = u.frame, left = u.x / B - (u.sprite.scale.x < 0 ? f.width - f.anchorX : f.anchorX) / 40, top = u.y / B - f.anchorY / 40;
        const right = left + f.width / 40, bottom = top + f.height / 40;
        const gap = Math.hypot(Math.max(left - at.x, 0, at.x - right), Math.max(top - at.y, 0, at.y - bottom));
        if (gap > CLICK_LEEWAY) continue;
        d = gap + 1e-3 * Math.hypot((left + right) / 2 - at.x, (top + bottom) / 2 - at.y);
      }
      if (d < best) { best = d; target = u; }
    }
    return target;
  }

  /** Turns the player toward a unit now, so a spell's origin is on the side it faces. */
  private faceUnit(u: Unit) {
    const e = u.entity!;
    if (e.x !== this.tile.x) this.facing = Math.sign(e.x - this.tile.x);
    this.player.sprite.scale.x = this.facing * Math.abs(this.player.sprite.scale.x);
  }

  private castUnit(ability: UnitAbility, click: Point, at?: Point): boolean {
    const target = this.targetAt(ability.range, click, at);
    if (!target) return false;
    this.faceUnit(target);
    // As cast: a champion swapped in while it flies doesn't lend it its own.
    const damage = this.damage(ability.id), scale = this.gemScale(ability.id);
    this.effects.push({
      effect: ability.effect(this.effectContext, this.centre(this.player), this.centre(target)), t: 0, voice: this.sprite,
      onImpact: () => {
        if (ability.damage) this.hit(target, damage, scale);
        if (ability.stun) this.stun(target);
      },
    });
    return true;
  }

  private castAttack(ability: AttackAbility, click: Point, at?: Point): boolean {
    const target = this.targetAt(ability.range, click, at);
    if (!target) return false;
    this.faceUnit(target);
    const stun = this.empowered, e = target.entity!, damage = this.damage('attack');
    this.empowered = false;
    const effect = ability.effect ? ability.effect(this.effectContext, this.centre(this.player), this.centre(target)) : this.ram(e);
    this.effects.push({
      effect, t: 0, voice: this.sprite,
      onImpact: () => {
        this.hit(target, damage);
        if (stun) this.stun(target);
        if (ability.splash) for (const u of this.units)
          if (u !== target && this.targetable(u, true) && Math.max(Math.abs(u.entity!.x - e.x), Math.abs(u.entity!.y - e.y)) <= 1) this.hit(u, damage);
      },
    });
    return true;
  }

  /** The visualiser's melee lunge: the player's body eases toward the target, then springs back. */
  private ram(to: Point): Effect { return this.lunge(this.player, to, this.tile); }

  /** The visualiser's melee lunge for any body, from `from` (its tile) toward `to`. */
  private lunge(u: Unit, to: Point, from: Point = u.entity ?? this.tile): Effect {
    const c = MELEE_RAM, player = u === this.player, dx = (to.x - from.x) * B * c.distance, dy = (to.y - from.y) * B * c.distance;
    // The blow lands with what the body strikes with.
    const hit = VOICES[player ? this.sprite : u.entity?.sprite ?? '']?.melee ?? 'hit-punch';
    const place = (d: number) => {
      // A champion swapped mid-lunge is gone.
      if (player && u !== this.player) return;
      u.nudge = d ? { x: dx * d, y: dy * d } : undefined;
      this.positionUnit(u);
    };
    return voiced({
      impactMs: c.impactMs,
      durationMs: c.impactMs + c.returnMs,
      sample: ms => place(ms <= c.impactMs ? (Math.max(0, ms) / c.impactMs) ** 2 : (1 - Math.min(1, (ms - c.impactMs) / c.returnMs)) ** 3),
      dispose: () => place(0),
    }, { hit, at: to });
  }

  private castSelf(ability: SelfAbility): boolean {
    const caster = ability.partner ? this.partner?.unit : this.player;
    if (!caster) return false;
    if (ability.resets) this.readyAt.delete('attack');
    if (ability.empowers) this.empowered = true;
    const body: Caster = { frame: caster.frame, get flip() { return Math.sign(caster.sprite.scale.x) || 1; } };
    if (ability.shield) {
      const h = this.health(caster);
      h.shield = ability.shield.amount;
      h.shieldUntil = this.playClock + ability.shield.seconds;
    }
    const heal = ability.heal;
    this.effects.push({
      effect: ability.effect(this.effectContext, this.centre(caster, true), body), t: 0, owner: caster,
      voice: ability.partner ? champion(this.champ)?.partner : this.sprite,
      onImpact: heal ? () => { const h = this.health(caster); h.hp = Math.min(1, h.hp + heal); } : undefined,
    });
    return true;
  }

  // ------------------------------------------------------------------ health

  private health(u: Unit) {
    return (u.health ??= { hp: 1, trail: 1, shield: 0, hitAt: -Infinity, shieldUntil: 0 });
  }

  /** A camp struck: it shakes, monsters flinch, and it loses a share of its health, dying at none. */
  private hit(u: Unit, damage = 0, scale = 1) {
    // A dead champion's blows land on nothing.
    if (u.dead || this.dead) return;
    if (u.foe) { this.hitFoe(u, damage, false); return; }
    this.wake(u);
    this.hits.set(u, this.time);
    const breakable = !!this.minigame?.breakables;
    this.hurt(u, breakable ? 1 : this.mineDealt(u, damage) ?? (CAMP_HIT * scale) / (u.tough?.hp ?? 1));
    // A cluster rings as it's struck, a gem one as crystal, a gold one as coin.
    const cluster = CLUSTER_SOUNDS[u.entity!.sprite];
    if (cluster) this.sfx(cluster, u.entity, { gain: u.health!.hp > 0 ? 1 : 1.4 });
    if (u.health!.hp > 0) return;
    if (MONSTERS.has(u.entity!.sprite) || CAMPS.has(u.entity!.sprite)) this.killed();
    if (MONSTERS.has(u.entity!.sprite)) this.sfx('monster-death', u.entity, { rate: MONSTER_PITCH[u.entity!.sprite] });
    u.dead = { at: this.playClock, unseen: 0 };
    this.callOff(u);
    this.world.vacate(u.entity!);
    this.stuns.get(u)?.orbit.destroy();
    this.stuns.delete(u);
    // A breakable camp readies the champion's spells, as Vendetta's passive does a kill, and pays nothing.
    if (breakable) { for (const a of abilitiesFor(this.sprite)) if (a.kind !== 'attack') this.readyAt.delete(a.id); return; }
    // A group cleared pays out its gems and gold to the champion, as a capture would.
    const group = u.group ?? [u];
    if (group.every(m => m.dead)) this.takeRewards(group);
  }

  /** Gems (pink diamonds) and gold (squares) flying from a cleared group's camps to the player. */
  private takeRewards(group: Unit[]) {
    this.minigame?.descent?.loot(group.reduce((s, m) => s + (CAMP_GEMS[m.entity!.sprite] ?? 0), 0));
    for (const m of group) this.flyLoot({ x: m.x, y: m.y }, CAMP_GEMS[m.entity!.sprite] ?? 0, CAMP_GOLD[m.entity!.sprite] ?? 0);
  }

  /**
   * Gems and gold flying from a point (a body's feet, world pixels) as pink diamonds and gold squares: to the player,
   * who takes them, or to `to` for show.
   */
  private flyLoot(from: Point, gems: number, gold: number, to?: () => Point) {
    const bits = [...Array<number>(Math.min(to ? 12 : 6, Math.ceil(gems / 4))).fill(GEM_COLOR), ...Array<number>(Math.min(6, Math.ceil(gold / 10))).fill(GOLD_COLOR)];
    bits.forEach((color, k) => {
      const g = new Graphics().rect(-1.5, -1.5, 3, 3).fill(color);
      if (color === GEM_COLOR) g.rotation = Math.PI / 4;
      g.zIndex = 1e9;
      this.sorted.addChild(g);
      this.gemFlights.push({ g, from: { x: from.x + (Math.random() - 0.5) * B * 0.6, y: from.y - B * 0.4 }, t: -k * 0.05 - Math.random() * 0.1, lift: 0.6 + Math.random() * 0.8, to, gold: color === GOLD_COLOR });
    });
    if (to) return;
    // Vesper Vale's passive: +33% gold.
    gold *= this.sprite === 'xayah' ? 1.33 : 1;
    // The mine's are its run's own (its `loot`), never the champion's purse.
    if (this.minigame?.descent) return;
    if (gems) { this.gems += gems; this.showGems(); if (this.level === this.outdoor) this.updatePrompt(); }
    if (gold) { this.gold += gold; this.callbacks.onGold?.(Math.floor(this.gold)); }
  }

  private updateGemFlights(dt: number) {
    for (let i = this.gemFlights.length - 1; i >= 0; i--) {
      const f = this.gemFlights[i];
      f.t += dt / 0.65;
      const t = clamp(f.t, 0, 1), e = t * t * (3 - 2 * t), to = f.to?.() ?? { x: this.player.x, y: this.player.y - B * 0.5 };
      f.g.visible = f.t > 0;
      f.g.position.set(lerp(f.from.x, to.x, e), lerp(f.from.y, to.y, e) - Math.sin(Math.PI * t) * B * f.lift);
      if (f.t >= 1) {
        // A bit reaching the player: a small tinkle or clink each, a spray of them a shimmer.
        if (!f.to) this.sfx(f.gold ? 'loot-gold' : 'loot-gem');
        f.g.destroy();
        this.gemFlights.splice(i, 1);
      }
    }
  }

  /** Prism's passive: each carried gem adds 1.5 Focus, so her spells hit camps that much harder. */
  private gemScale(ability: string) {
    return this.sprite === 'prism' && ability !== 'attack' ? (PRISM_FOCUS + 1.5 * this.gems) / PRISM_FOCUS : 1;
  }

  /** Takes `amount` of max health, the shield absorbing first, down to `floor`. */
  private hurt(u: Unit, amount: number, floor = 0) {
    const h = this.health(u), absorbed = Math.min(h.shield, amount);
    h.shield -= absorbed;
    // Rounded, so eight eighths come to exactly none.
    h.hp = Math.max(floor, Math.round((h.hp - (amount - absorbed)) * 1e9) / 1e9);
    h.hitAt = this.playClock;
  }

  /** The thud of a blow on one of the player's bodies. */
  private ouch(body: Unit) {
    this.sfx('hurt', body === this.player ? undefined : this.partner?.tile);
  }

  /** Hurts the player by a fraction of its max health, for testing heals. */
  hurtPlayer(amount = 0.5) { this.hurt(this.player, amount, Math.min(this.health(this.player).hp, 0.02)); }

  /**
   * A dead camp fades out, then waits for its tile to stay out of sight before it returns at full health. A group
   * cleared (paid out) returns as one, once every camp in it could: one back alone could be cleared, and paid, again.
   */
  private updateDead(u: Unit, dt: number) {
    const d = u.dead!, e = u.entity!, fade = clamp(1 - (this.playClock - d.at) / DEATH_FADE, 0, 1);
    u.sprite.alpha = u.shadow.alpha = fade;
    u.sprite.visible = u.shadow.visible = fade > 0;
    if (u.bar) u.bar.view.visible = false;
    // The mine's dead stay dead.
    if (u.tough) return;
    d.unseen = this.visible[e.y * this.world.width + e.x] ? 0 : d.unseen + dt;
    // The Dash Gauntlet's clusters each grow back on their own clock, and pay nothing.
    const group = this.minigame?.breakables ? [u] : u.group ?? [u];
    if (!group.every(m => m.dead)) { if (this.mayRevive(u)) this.revive(u); return; }
    if (group.every(m => this.mayRevive(m))) for (const m of group) this.revive(m);
  }

  /** A dead camp faded out, its time out of sight (or the minigame's regrowth) served, and its tile clear of the player and any body. */
  private mayRevive(u: Unit): boolean {
    const d = u.dead!, e = u.entity!, regrow = this.minigame?.breakables?.regrow;
    const taken = (t: Point) => t.x === e.x && t.y === e.y;
    if (this.playClock - d.at < DEATH_FADE || (regrow !== undefined ? this.playClock - d.at < regrow : d.unseen < CAMP_RESPAWN)) return false;
    const at = this.world.entityAt(e.x, e.y);
    return !taken(this.tile) && !(this.partner && taken(this.partner.tile)) && (at < 0 || at === e.id);
  }

  /** A dead camp back at full health. */
  private revive(u: Unit) {
    u.dead = u.health = u.awake = undefined;
    u.sprite.alpha = u.shadow.alpha = 1;
    u.sprite.visible = u.shadow.visible = true;
    this.world.occupy(u.entity!);
  }


  private updateHealth(dt: number) {
    const w = this.world, units = this.units, champions = this.champions(), n = units.length + champions.length;
    for (let k = 0; k < n; k++) {
      const u = k < units.length ? units[k] : champions[k - units.length];
      // Out of sight only while play runs: a camp doesn't come back under a menu.
      if (u.dead) { this.updateDead(u, this.paused ? 0 : dt); continue; }
      const f = u.foe;
      if (f) {
        // A boss's body shows its own health; props and fallen ones show none.
        const h = this.health(u);
        h.hp = f.hp;
        h.shield = f.shield;
        h.hitAt = this.playClock;
        if (f.kind !== 'boss' || f.dead || f.hidden || f.invulnerable) { settle(h, dt); if (u.bar) u.bar.view.visible = false; continue; }
      }
      const h = u.health;
      if (!h) continue;
      // A boss body's shield is its foe's, which keeps its own time.
      if (!f && h.shield && this.playClock >= h.shieldUntil) h.shield = 0;
      // No healing back mid-fight.
      if (h.hp < 1 && this.playClock - h.hitAt >= RECOVER && !f && !u.tough && !((this.fighting || this.minigame?.descent) && !u.entity)) h.hp = 1;
      // In a fight every body wears its bar, full or not, as in the visualiser: red for the boss's, blue for ours, so a
      // boss body of the player's own champion still reads as the enemy.
      const marked = this.fighting && (!!f || !u.entity);
      const shown = (settle(h, dt) || marked) && (!u.entity || !this.fogEnabled || !this.level.fog || !!this.visible[u.entity.y * w.width + u.entity.x]);
      if (!shown) { if (u.bar) u.bar.view.visible = false; continue; }
      if (!u.bar) {
        const camp = !!u.entity && !f;
        u.bar = new HealthBar(this.atlases, camp ? HEALTH_BAR.campColor : f ? ENEMY_COLOR : HEALTH_BAR.teamColor, camp ? HEALTH_BAR.campDamageColor : HEALTH_BAR.championDamageColor);
        this.bars.addChild(u.bar.view);
      }
      u.bar.view.visible = true;
      // The player's bodies' bars fade with them as they beam.
      if (!u.entity) u.bar.view.alpha = u.sprite.alpha;
      u.bar.place(u.x + (u.nudge?.x ?? 0), u.y - (u.hop ?? 0) - (u.lift ?? 0) + (u.nudge?.y ?? 0), u.frame.anchorY);
      u.bar.draw(h);
    }
  }

  // ------------------------------------------------------------------ camps

  /** The player's bodies: the player, and Issac behind Cassi. */
  private champions(): readonly Unit[] {
    // Made again only when a body changes; a caller holding the old array keeps it as it was.
    const c = this.championList, p = this.partner?.unit;
    if (c[0] !== this.player || c[1] !== p || c.length !== (p ? 2 : 1)) this.championList = p ? [this.player, p] : [this.player];
    return this.championList;
  }

  private groupCamps() {
    const at = new Map<string, Unit>();
    for (const u of this.units) if (u.entity && CAMPS.has(u.entity.sprite)) at.set(`${u.entity.x},${u.entity.y}`, u);
    for (const u of at.values()) {
      if (u.group) continue;
      const group = (u.group = [u]);
      for (let i = 0; i < group.length; i++) {
        const e = group[i].entity!;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const v = at.get(`${e.x + dx},${e.y + dy}`);
          if (v && !v.group) { v.group = group; group.push(v); }
        }
      }
    }
  }

  /** Damage or a stun to any camp wakes its group's sleeping monsters. */
  private wake(u: Unit) {
    if (this.level === this.outdoor && u.entity) this.strays?.disturb(u.entity, this.playClock);
    let woke: Unit | null = null;
    for (const m of u.group ?? []) if (!m.dead && !m.awake && MONSTERS.has(m.entity!.sprite)) { m.awake = { quiet: 0, fresh: true }; woke ??= m; }
    // One voice for the group, the first that woke.
    if (woke) this.sfx('monster-wake', woke.entity, { rate: MONSTER_PITCH[woke.entity!.sprite] });
  }

  /**
   * The game's camp phase, once a round: each awake monster attacks the nearest champion in its range, the player
   * winning ties, unless stunned; one that has found nobody in range SLEEP_PHASES phases running falls asleep.
   */
  private updateCamps() {
    const round = Math.floor(this.playClock / ROUND);
    if (round === this.campRound) return;
    this.campRound = round;
    // Not through the iris or a beam: nothing lands on a player changing level.
    if (this.paused || this.busy) return;
    const bodies = this.champions(), tiles = this.partner ? [this.tile, this.partner.tile] : [this.tile];
    for (const u of this.units) {
      const a = u.awake, e = u.entity!;
      if (!a || u.dead) continue;
      const range = MONSTER_STATS[e.sprite].range;
      let target: Unit | null = null, best = Infinity;
      for (const [i, t] of tiles.entries()) {
        const d = Math.max(Math.abs(t.x - e.x), Math.abs(t.y - e.y));
        if (d <= range && d < best && this.mineSees(e, t)) { best = d; target = bodies[i]; }
      }
      a.quiet = target || a.fresh ? 0 : a.quiet + 1;
      a.fresh = false;
      if (a.quiet >= SLEEP_PHASES && !u.tough) u.awake = undefined;
      else if (target && !this.stuns.has(u)) this.campAttack(u, target);
    }
  }

  /** A monster's attack on one of the player's bodies, which takes its Strength over the champion's base health. */
  private campAttack(u: Unit, target: Unit) {
    const name = target === this.player ? this.sprite : champion(this.champ)!.partner!;
    const damage = this.mineTaken(u, name) ?? (MONSTER_STATS[u.entity!.sprite].strength * (u.tough?.dmg ?? 1)) / BASE_HEALTH[name];
    const slow = SLOW_ATTACKS[u.entity!.sprite];
    // Their warnings run on the fight clock, which P's freeze stops: frozen, they would pile up unlanded.
    if (slow) { if (!this.bossFrozen) this.slowAttack(u, target === this.player ? this.tile : this.partner!.tile, slow); return; }
    const partner = target !== this.player;
    this.effects.push({
      effect: CAMP_ATTACKS[u.entity!.sprite](this.effectContext, this.centre(u), this.centre(target, true)), t: 0, owner: target, incoming: true,
      onImpact: () => {
        if (this.dead || this.busy) return;
        // On whichever body is there now: a champion swapped in mid-flight takes it, at its own health's share.
        const body = partner ? this.partner?.unit : this.player, now = partner ? champion(this.champ)?.partner : this.sprite;
        if (!body || !now) return;
        this.sfx('monster-attack', u.entity, { rate: MONSTER_PITCH[u.entity!.sprite] });
        this.ouch(body);
        const dealt = body === target ? damage : this.mineTaken(u, now) ?? (MONSTER_STATS[u.entity!.sprite].strength * (u.tough?.dmg ?? 1)) / BASE_HEALTH[now];
        this.hits.set(body, this.time);
        this.hurt(body, dealt);
        this.thorns(body, u);
        if (body.health!.hp <= 0) this.die(u.entity!.sprite, MONSTER_NAMES[u.entity!.sprite]);
      },
    });
  }

  /** Killed by `killer`: the game pauses behind the death screen. Cassi and Issac fall together. */
  /**
   * The heavy camps' attacks, ours: thrown at where the champion stands when the camp phase comes, warned on the
   * ground, and landing a windup later on whoever is still there. A golem's rock strikes one tile; a monolith's beam
   * the whole line through the champion to the end of its range. Killing or stunning the camp first calls it off.
   */
  private slowAttack(u: Unit, at: Point, c: { windup: number; line: boolean }) {
    const e = u.entity!, w = this.world, range = MONSTER_STATS[e.sprite].range;
    const tiles = c.line ? lineTiles(e, at, range).filter(p => w.isLand(p.x, p.y) && !w.isWall(p.x, p.y)) : [at];
    if (!tiles.length) return;
    const end = tiles[tiles.length - 1];
    const effect = CAMP_ATTACKS[e.sprite](this.effectContext, this.centre(u), { x: end.x, y: end.y + 0.22, offsetX: 0, offsetY: 0.42 });
    // Started late, so it lands as the warning flashes.
    this.effects.push({ effect, t: Math.min(0, effect.impactMs - c.windup * 1000), source: u });
    this.level.telegraphs.add({
      tiles, from: this.fightTime, at: this.fightTime + c.windup, color: DANGER, owner: u,
      onStrike: () => {
        if (this.dead || this.busy) return;
        this.sfx('monster-slam', end, { rate: e.sprite === 'monolith' ? 0.8 : 1 });
        for (const t of this.targets()) {
          if (t.dashing || !onTiles(tiles, t.tile)) continue;
          const body = t.partner ? this.partner!.unit : this.player, name = t.partner ? champion(this.champ)!.partner! : this.sprite;
          this.hits.set(body, this.time);
          this.ouch(body);
          this.hurt(body, this.mineTaken(u, name) ?? (MONSTER_STATS[e.sprite].strength * (u.tough?.dmg ?? 1)) / BASE_HEALTH[name]);
          this.thorns(body, u);
          this.kick = Math.max(this.kick, 0.05);
          if (body.health!.hp <= 0) { this.die(e.sprite, MONSTER_NAMES[e.sprite]); return; }
        }
      },
    });
  }

  /**
   * Ren's passive on a camp that struck him: 0.2x his Focus back, as a share of one of his own blows (a camp loses a
   * fixed share of its health to each).
   */
  private thorns(body: Unit, camp: Unit) {
    if (this.sprite !== 'ren' || body !== this.player || camp.dead) return;
    // The Deep Mine deals blows in the game's units, with Focus grown by the run's shards.
    const focus = this.minigame?.descent?.stats?.(this.sprite).focus ?? STATS.ren.focus;
    this.hit(camp, REN_THORNS * focus, (REN_THORNS * STATS.ren.focus) / STATS.ren.strength);
  }

  /** A camp's warnings and the attacks still winding up behind them, called off. */
  private callOff(u: Unit) {
    this.level.telegraphs.cancel(u, this.fightTime);
    this.effects = this.effects.filter(f => f.source !== u || f.t >= 0 || (f.effect.dispose(), false));
  }

  /** Killed by `sprite`, which the death screen calls `name` (a boss's is a proper name). */
  private die(sprite: string, name: string, proper = false, verb?: string) {
    if (this.dead) return;
    if (this.engaged) this.level.room?.leave?.();
    this.dead = true;
    // In a minigame, the arcade's game-over overlay rather than the death screen; Restart starts the level again. The
    // gems carried in from outdoors are kept: a game's own are its own (the Deep Mine's run).
    const mg = this.minigame;
    if (mg) {
      const v = verb ?? this.nextVerb(), article = proper ? '' : /^[aeiou]/i.test(name) ? 'an ' : 'a ';
      mg.died?.();
      this.arcade.api.fail('Game Over', `${this.champ} ${champion(this.champ)!.partner ? 'were' : 'was'} ${v} by ${article}${name}.`);
      return;
    }
    this.setPaused(true, 'death');
    this.sfx('death');
    // Caught carrying them: they are gone.
    if (this.gems) { this.gems = 0; this.showGems(); }
    const c = champion(this.champ)!;
    this.deathScene?.view.destroy({ children: true });
    this.deathScene = new DeathScene(this.atlases, c.partner ? [c.sprite, c.partner] : [c.sprite], sprite, VOID_COLOR, BREATH_PERIOD);
    this.app.stage.addChild(this.deathScene.view);
    this.callbacks.onDeath({ champion: this.champ, plural: !!c.partner, verb: verb ?? this.nextVerb(), monster: name, proper });
  }

  /** A random verb: each of VERBS once, in a shuffled order, before any comes again, and never the same twice running. */
  private nextVerb(): string {
    if (!this.verbBag.length) {
      const bag = [...VERBS];
      for (let i = bag.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [bag[i], bag[j]] = [bag[j], bag[i]]; }
      // Popped from the end: keep the last round's verb from leading this one.
      if (bag[bag.length - 1] === this.lastVerb) [bag[0], bag[bag.length - 1]] = [bag[bag.length - 1], bag[0]];
      this.verbBag = bag;
    }
    return (this.lastVerb = this.verbBag.pop()!);
  }

  /** Back where the player started, at full health with every ability ready, and every monster asleep. */
  respawn() {
    if (!this.dead) return;
    this.dead = false;
    this.deathScene?.leave();
    // A fight left half done waits, fresh, for the next visit.
    const lvl = this.level;
    if (lvl.boss?.started) this.resetBoss(lvl);
    if (lvl !== this.outdoor) this.switchLevel({ level: 'outdoor', ...this.spawn });
    else this.clearCombat(lvl);
    this.empowered = false;
    this.readyAt.clear();
    this.tile = { ...this.spawn };
    this.facing = 1;
    this.newBody();
    for (const u of this.units) u.awake = undefined;
    this.roomZoom = this.roomView()?.zoom ?? 1;
    this.cam = this.cameraTarget();
    this.updateFov(true);
    this.updatePrompt();
    this.setPaused(false, 'death');
    this.sfx('respawn');
  }

  /** A fresh body for the player's champion (and its partner) where it stands: after a death. */
  private newBody() {
    const old = this.player;
    this.player = this.addUnit(this.sprite, this.tile.x, this.tile.y);
    this.dropUnit(old);
    this.setPartner(champion(this.champ)!.partner);
  }

  // ------------------------------------------------------------------ minigames

  /** The level's minigame, if it is one. */
  private get minigame(): Minigame | undefined { return this.level.room?.minigame; }
  /** In a minigame: T asks to leave it rather than opening the teleport menu. */
  get inMinigame() { return !!this.minigame; }
  /** T in a minigame, and its Exit Minigame button: as Escape. */
  leaveMinigame() { if (this.minigame && !this.paused && !this.busy) this.arcade.leave(); }
  /** A minigame's Rules button: its rules overlay again, play held until Start. */
  showMinigameRules() { if (this.minigame && !this.paused && !this.busy) this.arcade.rules(); }
  /** A minigame's Restart button: the level again, as R. */
  restartMinigameNow() { if (this.minigame && !this.paused && !this.busy) this.arcade.api.restart(); }
  /** Whether C may change champion: not over the arcade's overlays, and in a minigame only in play (a win's overlay may be due) where it allows. */
  get canChooseChampion() {
    const mg = this.minigame;
    return !this.arcade.holding && (!mg || (this.arcade.playing && (mg.canChoose ? mg.canChoose() : !mg.champion)));
  }

  /** Into a minigame's room: its champion, its abilities spent, and its level from the start. */
  private beginMinigame(level: Level) {
    const mg = level.room!.minigame!;
    if (mg.champion) { this.minigameFrom = this.champ; this.setCharacter(mg.champion, true); }
    this.arcade.entered(level.name, this.intro);
    this.callbacks.onMinigame?.(true);
    this.startMinigame(level, false);
  }

  /**
   * Out of a minigame's room: its HUD away, the champion as it was, and every ability ready (the game's spent ones
   * among them): the cooldowns it came in with were cleared on the way in.
   */
  private endMinigame(mg: Minigame) {
    mg.stop();
    this.unsink();
    this.endSurvey();
    this.arcade.exited();
    this.callbacks.onMinigame?.(false);
    if (this.minigameFrom) this.setCharacter(this.minigameFrom, true);
    this.minigameFrom = null;
    this.readyAt.clear();
  }

  /**
   * The minigame's level from its start: bodies whole, abilities ready (its spent ones spent), the player placed. A
   * `fresh` level (coming in, or Next Level) opens on its whole map: held under the rules coming in, timed after a win.
   */
  private startMinigame(level: Level, again: boolean, fresh = !again) {
    const mg = level.room!.minigame!;
    this.empowered = false;
    this.readyAt.clear();
    this.unsink();
    for (const id of mg.breakables?.spent ?? []) this.readyAt.set(id, Infinity);
    if (mg.breakables) for (const u of level.units) if (u.dead && u.entity) this.revive(u);
    for (const u of this.champions()) if (u.health) Object.assign(u.health, { hp: 1, trail: 1, shield: 0 });
    let at = mg.start(again) ?? { ...level.room!.entry };
    if (mg.descent) at = { ...at, ...this.mineFloor(level, 0) };
    if (fresh) this.beginSurvey(mg, !again);
    else this.endSurvey();
    // At a minigame's table, the player stays where it stands.
    if (this.engaged) return;
    this.move = this.queued = null;
    if (at.facing) this.facing = at.facing;
    if (at.partner) { this.placeTwins({ x: at.x, y: at.y }, at.partner); return; }
    this.tile = { x: at.x, y: at.y };
    this.carry(this.player, this.tile);
    const f = this.partner, spot = f && this.partnerSpot();
    if (f && spot) { f.move = null; f.tile = spot; this.carry(f.unit, spot); }
  }

  /** A new map shown whole, play held until the view has eased in (`survey`); none for a game without `overview`. */
  private beginSurvey(mg: Minigame, held: boolean) {
    const r = this.intro ? mg.overview?.() : undefined;
    if (!r) { this.endSurvey(); return; }
    // Room round the map, and over it for the status strip.
    this.survey = { rect: { x0: r.x0 - B, y0: r.y0 - 2.5 * B, x1: r.x1 + B, y1: r.y1 + B }, t: 0, held };
    this.setPaused(true, 'survey');
  }

  private endSurvey() {
    if (!this.survey) return;
    this.survey = null;
    this.setPaused(false, 'survey');
  }

  /** The arcade's Restart (`fresh`: Next Level): the level again, a player that died standing again. */
  private restartMinigame(fresh = false) {
    const lvl = this.level;
    if (!lvl.room?.minigame || this.busy) return;
    this.clearCombat(lvl);
    if (this.dead) { this.dead = false; this.newBody(); }
    this.arcade.restarted();
    this.startMinigame(lvl, true, fresh);
    this.cam = this.cameraTarget();
    this.updateCamera(0);
    this.updateFov(true);
    this.updatePrompt();
  }

  /** The arcade's Exit: back to it (a player that died standing again first), through the iris. */
  private exitMinigame(to: Portal) {
    if (this.dead) { this.dead = false; this.newBody(); }
    this.travelTo(() => to);
  }

  // ------------------------------------------------------------------ a descent (the Deep Mine)

  /** Lays out the descent's floor n and puts in its monsters, the last floor's gone: where the player stands. */
  private mineFloor(level: Level, n: number): Point {
    const mine = level.room!.minigame!.descent!;
    for (const u of level.units) { this.mineSteps.delete(u); this.dropUnit(u); }
    level.units.length = 0;
    level.telegraphs.clear();
    const plan = mine.lay(n);
    for (const pack of plan.packs) {
      const group: Unit[] = [];
      for (const t of pack.tiles) {
        const e = level.world.add({ sprite: pack.sprite, x: t.x, y: t.y });
        const u = this.addUnit(pack.sprite, t.x, t.y, t.x > plan.entry.x, e, level);
        u.tough = { hp: pack.hp, dmg: pack.dmg };
        u.group = group;
        group.push(u);
        level.units.push(u);
      }
    }
    // A floor is cleared once no monster on it lives (`updateMine`), at once for one where none was placed, so its
    // ladder still rises; the top has its own.
    this.mineCleared = n === 0;
    return plan.entry;
  }

  /** Down the ladder: a little health back, and the next floor, through the iris. */
  private mineDescend() {
    const lvl = this.level, mine = this.minigame?.descent;
    if (!mine || this.busy || this.dead) return;
    for (const u of this.champions()) { const h = this.health(u); h.hp = Math.min(1, h.hp + mine.ladderHeal); }
    this.travelTo(() => {
      const at = this.mineFloor(lvl, mine.floor + 1);
      this.beginSurvey(lvl.room!.minigame!, false);
      return { level: lvl.name, ...at, facing: 1 };
    });
  }

  /** The altar: the run banked, and back to the top at full health. */
  private mineBank() {
    const lvl = this.level, mine = this.minigame?.descent;
    if (!mine || this.busy || this.dead) return;
    mine.bank();
    this.travelTo(() => {
      for (const u of this.champions()) if (u.health) Object.assign(u.health, { hp: 1, trail: 1, shield: 0 });
      return { level: lvl.name, ...this.mineFloor(lvl, 0), facing: 1 };
    });
  }

  /** A mine monster where its step has got to: along its line, hopping. */
  private poseMineStep(u: Unit, s: Move) {
    const t = Math.min(1, s.t);
    u.x = lerp(s.fx, s.tx, t);
    u.y = lerp(s.fy, s.ty, t);
    this.placeUnit(u, Math.sin(Math.PI * t) * B * 0.12);
  }

  /**
   * The mine's monsters: each wakes with the player near (or on a hit, as camps do), then walks after it, a step at a
   * time on the shortest way round walls and holes, until it has the player in its range; stunned, it holds. Once
   * every monster is dead, the floor's ladder rises.
   */
  private updateMine(dt: number) {
    const mine = this.minigame?.descent;
    if (!mine) return;
    let dist: Int32Array | null = null;
    const w = this.world, others = this.partner ? [this.tile, this.partner.tile] : [this.tile];
    const names = this.bodyNames();
    mine.play?.(names);
    for (const u of this.units) {
      const e = u.entity;
      if (!e || u.dead || !MONSTERS.has(e.sprite)) continue;
      const s = this.mineSteps.get(u);
      // A step that lands chooses the next at once, starting it the time the frame ran past the landing (`spare`, ms),
      // so a monster walking on doesn't stand still a frame at each tile.
      let spare = 0;
      if (s) {
        s.t += (dt * 1000) / s.dur;
        this.poseMineStep(u, s);
        if (s.t < 1) continue;
        spare = (s.t - 1) * s.dur;
        this.mineSteps.delete(u);
      }
      if (this.paused || this.busy || this.dead) continue;
      const d = Math.min(...others.map(t => Math.max(Math.abs(t.x - e.x), Math.abs(t.y - e.y))));
      if (!u.awake) { if (d <= mine.wake) this.wake(u); else continue; }
      // It stops once a body is in its range and in its sight; out of sight, it comes round the pillar.
      const range = MONSTER_STATS[e.sprite].range;
      if (this.stuns.has(u) || (d <= range && others.some(t => cheb(t, e) <= range && this.mineSees(e, t)))) continue;
      dist ??= this.mineDistances();
      let next: Point | null = null, best = dist[e.y * w.width + e.x];
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const x = e.x + dx, y = e.y + dy, v = dist[y * w.width + x];
        if (!w.inBounds(x, y) || v < 0 || v >= best || !w.walkable(x, y) || others.some(t => t.x === x && t.y === y)) continue;
        best = v;
        next = { x, y };
      }
      if (!next) continue;
      const dur = (mine.step[e.sprite] ?? 0.5) * 1000 * (next.x !== e.x && next.y !== e.y ? 1.3 : 1);
      if (next.x !== e.x) u.sprite.scale.x = Math.sign(next.x - e.x) * Math.abs(u.sprite.scale.x);
      w.vacate(e);
      e.x = next.x;
      e.y = next.y;
      w.occupy(e);
      const step: Move = { fx: u.x, fy: u.y, tx: (next.x + 0.5) * B, ty: (next.y + 0.72) * B, t: spare / dur, dur };
      this.mineSteps.set(u, step);
      if (spare > 0) this.poseMineStep(u, step);
    }
    if (!this.mineCleared && !this.dead && this.units.every(u => u.dead || !MONSTERS.has(u.entity!.sprite))) {
      this.mineCleared = true;
      // A Health shard given away from spawn raises max health only, as in the game: the health had stays the same.
      const before = names.map(n => mine.stats?.(n).health ?? 1);
      mine.clear(this.tile);
      this.champions().forEach((b, i) => {
        const h = this.health(b), ratio = before[i] / (mine.stats?.(names[i]).health ?? 1);
        h.hp *= ratio;
        h.trail *= ratio;
      });
      this.updatePrompt();
    }
  }

  /** The player's bodies by sprite: the champion's, and its partner's (Issac) after it. */
  private bodyNames(): string[] {
    const partner = this.partner ? champion(this.champ)?.partner : undefined;
    return partner ? [this.sprite, partner] : [this.sprite];
  }

  /**
   * Whether a mine monster at `from` sees a body at `to`: walls block sight, holes don't, by the game's symmetric
   * shadowcast. Outside the mine, camps attack whatever is in range.
   */
  private mineSees(from: Point, to: Point): boolean {
    if (!this.minigame?.descent) return true;
    const w = this.world;
    let seen = false;
    computeFov(to.x, to.y, cheb(from, to), (x, y) => !w.inBounds(x, y) || w.isWall(x, y), (x, y) => { if (x === from.x && y === from.y) seen = true; });
    return seen;
  }

  /** A blow on a mine monster, in the game's units over its health grown with depth; null for any other camp. */
  private mineDealt(u: Unit, damage: number): number | null {
    const mine = this.minigame?.descent;
    return mine?.dealt && u.tough ? mine.dealt(u.entity!.sprite, damage) / u.tough.hp : null;
  }

  /** A mine monster's blow on a body (by sprite), over its health grown by the run's shards; null for any other camp. */
  private mineTaken(u: Unit, sprite: string): number | null {
    const mine = this.minigame?.descent;
    return mine?.taken && u.tough ? mine.taken(u.entity!.sprite, sprite) * u.tough.dmg : null;
  }

  /**
   * What the player's ability deals in the mine, in the game's units: Strength or Focus grown by the run's shards,
   * Prism's Focus by the run's gems (her passive), Heart of Ruin's by its missing health. Null outside the mine.
   */
  private mineDamage(ability: string): number | null {
    const mine = this.minigame?.descent, base = STATS[this.sprite];
    if (!mine?.stats || !base) return null;
    const plain = abilityDamage(this.sprite, ability, 1, 0);
    if (!plain) return 0;
    const now = mine.stats(this.sprite), ruin = abilityDamage(this.sprite, ability, this.health(this.player).hp, 0) / plain;
    const grown = ability === 'attack' ? now.strength / base.strength : (now.focus + (this.sprite === 'prism' ? 1.5 * (mine.gems ?? 0) : 0)) / base.focus;
    return plain * grown * ruin;
  }

  /**
   * Steps from the player to each floor tile, round walls, holes and the clusters, which never move (monsters, which
   * step aside in time, don't block it); -1 where none.
   */
  private mineDistances(): Int32Array {
    const w = this.world, W = w.width, dist = new Int32Array(W * w.height).fill(-1), queue = [this.tile.y * W + this.tile.x];
    for (const u of this.units) if (!u.dead && u.entity && !MONSTERS.has(u.entity.sprite)) dist[u.entity.y * W + u.entity.x] = -2;
    dist[queue[0]] = 0;
    for (let i = 0; i < queue.length; i++) {
      const k = queue[i], x = k % W, y = (k - x) / W;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy, n = ny * W + nx;
        if ((!dx && !dy) || !w.inBounds(nx, ny) || dist[n] !== -1 || w.at(nx, ny) !== Tile.Ground) continue;
        dist[n] = dist[k] + 1;
        queue.push(n);
      }
    }
    return dist;
  }

  private get effectContext(): EffectContext {
    const w = this.world;
    return {
      atlases: this.atlases,
      layer: this.level.room?.effectLayer?.() ?? this.sorted,
      // Only fog hides effects: a room's sight limits what the player can target, not what it sees drawn.
      visible: p => !this.fogEnabled || !this.level.fog || !!this.visible[Math.round(p.y) * w.width + Math.round(p.x)],
    };
  }

  /** Clicks beyond range land at the range's edge, on the line toward the click. Walls and sight don't block it. */
  private castGround(ability: GroundAbility, click: Point): boolean {
    const { x, y } = this.tile;
    let dx = click.x - x, dy = click.y - y;
    const d = Math.max(Math.abs(dx), Math.abs(dy));
    if (d > ability.range) { dx = Math.round((dx * ability.range) / d); dy = Math.round((dy * ability.range) / d); }
    const tx = x + dx, ty = y + dy;
    if (!this.world.isLand(tx, ty)) return false;
    if (dx) this.facing = Math.sign(dx);
    const tiles: Point[] = [];
    for (let j = -ability.radius; j <= ability.radius; j++)
      for (let i = -ability.radius; i <= ability.radius; i++) if (this.world.isLand(tx + i, ty + j)) tiles.push({ x: tx + i, y: ty + j });
    // From the caster's sprite centre, as the visualiser's origin; the feet sit 0.22 of a tile below the tile centre.
    const f = this.player.frame;
    const origin = { x, y: y + 0.22, offsetX: ((f.width / 2 - f.anchorX) / 40) * this.facing, offsetY: (f.anchorY - f.height / 2) / 40 };
    // Area spells strike unseen bodies too, as the game's do.
    const hit = this.units.filter(u => this.targetable(u, true) && tiles.some(t => t.x === u.entity!.x && t.y === u.entity!.y));
    const damage = this.damage(ability.id), scale = this.gemScale(ability.id);
    this.effects.push({
      effect: ability.effect(this.effectContext, origin, tiles), t: 0, voice: this.sprite,
      onImpact: () => {
        for (const u of hit) { this.hit(u, damage, scale); if (ability.stun) this.stun(u); }
        // The effects belong to the islands: a room's barrage leaves no ring, scorch or shake in them.
        if (this.level === this.outdoor) for (const m of this.fx) m.impact?.(tiles);
      },
    });
    return true;
  }

  /**
   * The game's dash: up to `range` king steps to a free tile, crossing anything but walls and camps (the void counts
   * as a hole). Lands on the tile clicked or, failing that, the reachable one nearest it.
   */
  private dash(ability: DashAbility, click: Point): boolean {
    const w = this.world, from = this.tile;
    const foes = new Set(this.units.filter(u => u.foe && !u.foe.hidden).map(u => u.entity));
    const camp = (x: number, y: number) => {
      const id = w.entityAt(x, y);
      return id >= 0 && (CAMPS.has(w.entities[id].sprite) || !!BUILDINGS[w.entities[id].sprite] || foes.has(w.entities[id]));
    };
    const seen = new Set([`${from.x},${from.y}`]);
    let frontier = [from], best: Point | null = null, bestScore = Infinity;
    const far = (p: Point) => Math.hypot(p.x - click.x, p.y - click.y);
    for (let step = 0; step < ability.range; step++) {
      const next: Point[] = [];
      for (const p of frontier) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const q = { x: p.x + dx, y: p.y + dy }, key = `${q.x},${q.y}`;
        if (seen.has(key) || !w.inBounds(q.x, q.y) || w.isWall(q.x, q.y) || camp(q.x, q.y)) continue;
        seen.add(key);
        next.push(q);
        // Nearest the click first, then farthest from the start.
        const score = far(q) - Math.hypot(q.x - from.x, q.y - from.y) * 1e-3;
        if (w.walkable(q.x, q.y) && score < bestScore) { best = q; bestScore = score; }
      }
      frontier = next;
    }
    // A minigame where dashes fall (the Dash Gauntlet's): exactly the tile aimed at, pulled in along the line to the
    // dash's reach, if a path reaches it; a hole there takes the champion down (`sinking`).
    let sink = false;
    if (this.minigame?.breakables?.fall) {
      const dx = click.x - from.x, dy = click.y - from.y, d = Math.max(Math.abs(dx), Math.abs(dy)), r = ability.range;
      const aim = d > r ? { x: from.x + Math.round((dx * r) / d), y: from.y + Math.round((dy * r) / d) } : { x: click.x, y: click.y };
      if ((aim.x === from.x && aim.y === from.y) || !seen.has(`${aim.x},${aim.y}`)) return false;
      sink = !w.isLand(aim.x, aim.y);
      if (!sink && !w.walkable(aim.x, aim.y)) return false;
      best = aim;
    }
    if (!best || far(best) >= far(from)) return false;
    const p = this.player;
    if (sink) this.sinking = this.time + DASH_MOTION.durationMs / 1000;
    if (best.x !== from.x) this.facing = Math.sign(best.x - from.x);
    this.tile = best;
    // A dash slips through blows landing as it goes, and for a moment after.
    this.dodgeUntil = this.playClock + DODGE;
    this.move = { fx: p.x, fy: p.y, tx: (best.x + 0.5) * B, ty: (best.y + 0.72) * B, t: 0, dur: DASH_MOTION.durationMs, dash: true };
    this.follow(from.x, from.y, DASH_MOTION.durationMs, true);
    this.fxMove(p.x, p.y, this.move.tx, this.move.ty, 'dash');
    const feet = (t: Point) => ({ x: t.x, y: t.y + 0.22 });
    this.effects.push({ effect: dashTrail(this.effectContext, p.frame, this.facing, feet(from), feet(best)), t: 0, voice: this.sprite });
    if (ability.slam) this.slam(best);
    return true;
  }

  /** Heart of Ruin's landing: the land around the tile, each struck onto the camp standing there or the ground. */
  private slam(at: Point) {
    const tiles: Point[] = [], targets: Origin[] = [], hit: Unit[] = [];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const t = { x: at.x + dx, y: at.y + dy };
      if ((!dx && !dy) || !this.world.isLand(t.x, t.y)) continue;
      const camp = this.campAt(t.x, t.y, true);
      if (camp) hit.push(camp);
      tiles.push(t);
      targets.push(camp ? this.centre(camp) : { ...t, offsetX: 0, offsetY: 0 });
    }
    const damage = this.damage('dash');
    this.effects.push({
      effect: ruinSlam(this.effectContext, tiles, targets), t: 0, voice: this.sprite,
      onImpact: () => { for (const u of hit) { this.hit(u, damage); this.stun(u); } },
    });
  }

  private updateEffects(dt: number) {
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const e = this.effects[i];
      // While play is held (a menu, dialogue, a reveal, the death screen), every effect holds where it is, drawn as
      // it stands, as the boss's warnings wait on the fight's clock: nothing lands on or for a player who can't play,
      // and nothing flies on to land later.
      if (!this.paused) e.t += dt * 1000;
      e.effect.sample(e.t);
      if (this.paused) continue;
      // Its sounds, heard as it starts (one started late, once it reaches its start) and as it lands.
      if (!e.heard && e.t >= 0) { e.heard = 1; this.effectSound(e, 'cast'); }
      if (e.heard === 1 && e.t >= e.effect.impactMs) { e.heard = 2; this.effectSound(e, 'hit'); }
      if (e.onImpact && e.t >= e.effect.impactMs) { e.onImpact(); e.onImpact = undefined; }
      if (e.t >= e.effect.durationMs) { this.effectSound(e, 'end'); e.effect.dispose(); this.effects.splice(i, 1); }
    }
  }

  /** One of an effect's sounds, where it is, pitched for its caster; a boss's a little under the player's own. */
  private effectSound(e: (typeof this.effects)[number], which: 'cast' | 'hit' | 'end') {
    const s = e.effect.sound, event = s?.[which];
    if (!s || !event) return;
    const at = which === 'cast' ? s.from ?? s.at : s.at ?? s.from;
    this.sfx(event, at, { rate: (s.rate ?? 1) * voiceRate(e.voice, event), gain: e.foe ? FOE_GAIN : 1 });
  }

  /**
   * The visualiser's hit shake, in whole sprite pixels, plus a red flash in two steps on monsters. Prism's barrage
   * (1x Focus) is under 14% of every camp's health, so the shake takes the visualiser's floor.
   */
  private updateHits() {
    const s = IMPACT_SHAKE, art = B / 40;
    for (const [u, at] of this.hits) {
      const age = this.time - at, done = age >= s.durationMs / 1000;
      const shake = chirp(age, s.durationMs / 1000, s.minDamageFraction, s.startHz, s.endHz) * s.amplitude * 40;
      u.sprite.position.x = u.x + (u.nudge?.x ?? 0) + Math.round(shake) * art;
      // Monsters, bosses and the player's own bodies flinch red.
      const base = u.foe?.tint ?? 0xffffff;
      if (!u.entity || u.foe || MONSTERS.has(u.entity.sprite)) u.sprite.tint = done ? base : age < 0.09 ? 0xff4a4a : age < 0.18 ? 0xff9a9a : base;
      if (done) this.hits.delete(u);
    }
  }

  /** How many of its HUD's steps an ability's cooldown has left. */
  private cooldownStep(a: Ability) {
    return clamp(Math.ceil((((this.readyAt.get(a.id) ?? 0) - this.playClock) / a.cooldown) * COOLDOWN_STEPS), 0, COOLDOWN_STEPS);
  }

  /** Tells the HUD when the champion changes or a cooldown passes one of its steps. */
  private updateAbilityHud() {
    const abilities = abilitiesFor(this.sprite), shown = this.shown;
    if (shown && shown.character === this.sprite) {
      let same = true;
      for (let i = 0; i < shown.steps.length && same; i++) same = i < abilities.length && shown.steps[i] === this.cooldownStep(abilities[i]);
      if (same) return;
    }
    const steps = abilities.map(a => this.cooldownStep(a));
    this.shown = { character: this.sprite, steps };
    this.callbacks.onAbilities(abilities.map((a, i) => ({ id: a.id, name: a.name, input: a.key ? keyName(a.key) : a.input, icon: a.icon, step: steps[i] })));
  }

  /**
   * The ability bar shows outdoors and in a boss's room (the coliseum, the cave), not in the rooms where nothing
   * fights, and not at all until the player first leaves the start islet past Tavi. Only the bar: the abilities
   * still cast. Through the iris or a beam it keeps what it was until the level has changed behind it, and comes
   * back only once the change is over, so it arrives on an open view.
   */
  private updateAbilityBar() {
    const t = this.tile;
    if (!this.pastStart && (this.level !== this.outdoor || !this.startIslet.has(t.y * this.outdoor.world.width + t.x))) this.pastStart = true;
    const wanted = (this.pastStart && (this.level === this.outdoor || !!this.level.boss || !!this.level.beaten)) || !!this.minigame?.combat;
    const change = this.travel ?? this.beaming;
    const shown = !change || this.barShown === null ? wanted : change.switched && !wanted ? false : this.barShown;
    if (shown === this.barShown) return;
    this.barShown = shown;
    this.callbacks.onAbilityBar?.(shown);
  }

  /** The land joined to the start at or south of Tavi's row: the islet and its neck up to her. */
  private isletBelowTavi(): Set<number> {
    const w = this.outdoor.world, tavi = w.entities.find(e => e.label === 'Tavi'), out = new Set<number>();
    if (!tavi) return out;
    const land = (x: number, y: number) => y >= tavi.y && (w.at(x, y) === Tile.Ground || w.at(x, y) === Tile.Bush);
    const stack = [w.start];
    out.add(w.start.y * w.width + w.start.x);
    while (stack.length) {
      const p = stack.pop()!;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const x = p.x + dx, y = p.y + dy, i = y * w.width + x;
        if (!out.has(i) && land(x, y)) { out.add(i); stack.push({ x, y }); }
      }
    }
    return out;
  }

  // ------------------------------------------------------------------ bosses

  /** A room's boss, waiting: Mite in the coliseum, at the floor's far end from the door; BattleCats in the cave. */
  private makeBoss(level: Level) {
    // Beaten on an earlier visit: no fight, its prize standing.
    if (this.keeping && progress.has('beaten', level.name)) {
      level.beaten = true;
      if (level === this.outdoor) this.fishMemento(true);
      else level.room?.won?.();
      return;
    }
    if (level === this.outdoor) {
      const lair = (this.lair ??= this.fishLair());
      if (lair) level.boss = new Fish(this.arenaFor(level), lair.home);
      return;
    }
    if (level.name === 'cave' && level.room) { level.boss = new BattleCats(this.arenaFor(level), level.room as CaveScene); return; }
    if (level.name !== 'coliseum' || !level.room) return;
    const entry = level.room.entry, w = level.world;
    let y = 0;
    while (y < w.height && !w.walkable(entry.x, y)) y++;
    level.boss = new Mite(this.arenaFor(level), { x: entry.x, y: y + 1 }, entry);
  }

  /** A fresh boss in place of one fought: its bodies leave, its warnings go. */
  private resetBoss(level: Level) {
    const boss = level.boss;
    if (!boss || boss.defeated) return;
    // A channel's sound still running ends with the fight.
    sound.stop('recall-start');
    boss.dispose(this.arenaFor(level));
    level.telegraphs.clear();
    for (const f of this.fading.filter(f => f.level === level)) this.dropFoe(f);
    this.fading = this.fading.filter(f => f.level !== level);
    level.boss = undefined;
    // A fresh fight starts by day.
    level.room?.night?.(false, true);
    level.room?.reset?.();
    this.makeBoss(level);
  }

  private get fighting() { const b = this.level.boss; return !!b && b.started && !b.defeated; }

  /** Called once the reveal has played. */
  endReveal() {
    const boss = this.level.boss;
    this.setPaused(false, 'reveal');
    if (boss && !boss.started) boss.start(this.arenaFor(this.level));
  }

  private updateBoss(dt: number) {
    const level = this.level, boss = level.boss, live = !this.paused && !this.dead && !this.busy && !this.bossFrozen;
    if (live) this.fightTime += dt;
    this.trackBushes();
    level.telegraphs.update(this.fightTime);
    this.poseFoes(true);
    if (boss && live) {
      const arena = this.arenaFor(level);
      if (!boss.started && boss.wakes(this.tile)) {
        if (this.revealed.has(level.name) || !this.callbacks.onReveal) boss.start(arena);
        else {
          this.revealed.add(level.name);
          if (this.keeping) progress.add('revealed', level.name);
          this.setPaused(true, 'reveal');
          this.callbacks.onReveal(boss.reveal);
          this.sfx('reveal');
        }
      } else boss.update(arena, dt);
      // Out of sight of every body long enough, the fight is off; a boss that keeps up keeps it on.
      if (boss.started && !boss.defeated) {
        // A room is left only by its door, which ends the fight anyway: in one, hiding from sight doesn't.
        const seen = !!level.room || boss.foes.some(f => !f.dead && !f.hidden && this.visible[f.entity.y * level.world.width + f.entity.x]);
        this.unseenFor = seen ? 0 : this.unseenFor + dt;
        if (this.unseenFor >= FIGHT_LOST) {
          this.unseenFor = 0;
          this.resetBoss(level);
          // The fight is off: a stun it laid on the player goes with it, as `clearCombat`'s does.
          this.stunnedUntil = 0;
          this.stuns.get(this.player)?.orbit.destroy();
          this.stuns.delete(this.player);
        }
      } else this.unseenFor = 0;
    }
    this.updateFoes(dt);
    // A reset fight has a fresh boss by now.
    this.updateBossBar(level.boss);
  }

  private updateBossBar(boss?: Boss) {
    const bar = boss?.bar() ?? null, key = bar ? `${bar.hp.toFixed(3)},${bar.lives},${bar.stacks},${bar.shield.toFixed(3)},${bar.name},${bar.bag}` : '';
    if (key !== this.shownBar) { this.shownBar = key; this.callbacks.onBoss?.(bar); }
  }

  private foeUnit(level: Level, foe: Foe) { return level.units.find(u => u.foe === foe); }

  private arenaFor(level: Level): Arena {
    const known = this.arenas.get(level);
    if (known) return known;
    const game = this;
    const arena: Arena = {
      get time() { return game.fightTime; },
      world: level.world,
      get ctx() { return game.effectContext; },
      telegraphs: level.telegraphs,
      targets: viewer => (viewer ? game.targets().filter(t => sees(level.world, viewer, t)) : game.targets()),
      spawn: (sprite, tile, maxHealth, kind = 'boss', label = '') => {
        const e = level.world.add({ sprite, x: tile.x, y: tile.y });
        const foe = new Foe(e, maxHealth, kind, label), u = game.addUnit(sprite, tile.x, tile.y, false, e, level);
        u.foe = foe;
        level.units.push(u);
        return foe;
      },
      remove: foe => {
        const u = game.foeUnit(level, foe);
        foe.dead = true;
        foe.channel = null;
        // A body gone strikes no more: its warnings still pending are called off.
        level.telegraphs.cancel(foe, game.fightTime);
        level.world.vacate(foe.entity);
        if (foe.kind === 'boss' && game.level === level) game.sfx('body-fall', foe.tile, { gain: FOE_GAIN });
        if (u) game.fading.push({ u, level, at: game.time });
      },
      move: (foe, to, seconds, dash = false) => game.moveFoe(level, foe, to, seconds, dash),
      place: (foe, to) => game.moveFoe(level, foe, to, 0, false),
      strike: (tiles, damage, by, stun, thorns) => {
        let any = false;
        for (const t of game.targets()) if (!t.dashing && onTiles(tiles, t.tile)) { game.hurtBody(t.partner ? game.partner!.unit : game.player, damage, by, stun, thorns); any = true; }
        return any;
      },
      hurt: (t, damage, by) => game.hurtBody(t.partner ? game.partner!.unit : game.player, damage, by),
      play: (effect, onImpact) => { if (game.level === level) game.effects.push({ effect, t: 0, onImpact, foe: true }); else effect.dispose(); },
      lunge: (foe, tile) => { const u = game.foeUnit(level, foe); if (u && game.level === level) game.effects.push({ effect: game.lunge(u, tile), t: 0, owner: u, voice: foe.sprite, foe: true }); },
      bubble: (foe, seconds) => {
        const u = game.foeUnit(level, foe);
        if (!u || game.level !== level) return;
        const body: Caster = { frame: u.frame, get flip() { return Math.sign(u.sprite.scale.x) || 1; } };
        game.effects.push({ effect: shieldBubble(seconds)(game.effectContext, game.centre(u, true), body), t: 0, owner: u, voice: foe.sprite, foe: true });
      },
      centre: foe => { const u = game.foeUnit(level, foe); return u ? game.centre(u, true) : { ...foe.tile, offsetX: 0, offsetY: 0.4 }; },
      targetCentre: t => game.centre(t.partner ? game.partner!.unit : game.player, true),
      free: (x, y) => level.world.walkable(x, y) && (level.room?.arena?.(x, y) ?? true) && !game.targets().some(t => t.tile.x === x && t.tile.y === y),
      crowd: kind => { const r = level.room; if (kind === 'roar' && r?.roar) r.roar(); else r?.cheer?.(); },
      banner: (title, subtitle, victory) => {
        if (victory && game.level === level) game.sfx('victory');
        game.callbacks.onBanner?.(title, subtitle, victory);
      },
      heal: amount => { for (const u of game.champions()) { const h = game.health(u); h.hp = Math.min(1, h.hp + amount); } },
      shake: amount => { game.kick = Math.max(game.kick, amount); },
      night: on => level.room?.night?.(on),
      trophy: () => {
        if (game.keeping) progress.add('beaten', level.name);
        return level.room ? level.room.trophy?.() : game.fishMemento();
      },
      loot: (from, gems, gold, to) => {
        if (game.level !== level) return;
        const at = (p: Point) => ({ x: (p.x + 0.5) * B, y: (p.y + 0.72) * B });
        const dest = !to ? undefined : to instanceof Foe ? () => { const u = game.foeUnit(level, to); return u ? { x: u.x, y: u.y - B * 0.5 } : at(to.tile); } : () => ({ x: at(to).x, y: at(to).y - B * 0.6 });
        game.flyLoot(at(from), gems, gold, dest);
      },
      sound: (event, at) => { if (game.level === level) game.sfx(event, at, { gain: FOE_GAIN }); },
      hush: event => sound.stop(event),
      hitFoe: (foe, damage, stun) => { const u = game.foeUnit(level, foe); if (u && !foe.dead) game.hitFoe(u, damage, stun, false); },
    };
    this.arenas.set(level, arena);
    return arena;
  }

  /** The player's bodies as a boss sees them; none while dead. */
  private targets(): Target[] {
    if (this.dead) return [];
    const body = (u: Unit, tile: Point, partner: boolean): Target => {
      const b = this.bushTime.get(u), reach = partner ? 1 : abilitiesFor(this.sprite).find(a => a.kind === 'attack')?.range ?? 1;
      return { tile, hp: this.health(u).hp, dashing: this.playClock < this.dodgeUntil, partner, bush: b?.bush ?? -1, hidden: this.hiddenInBush(u), reach, stunned: Math.max(0, this.stunnedUntil - this.playClock) };
    };
    const list = [body(this.player, this.tile, false)];
    const f = this.partner;
    if (f) list.push(body(f.unit, f.tile, true));
    return list;
  }

  /** Keeps each body's time in its bush cluster: a step into another cluster, or off bushes, starts it again. */
  private trackBushes() {
    const bodies = this.bushBodies, tiles = this.bushTiles;
    bodies[0] = this.player; tiles[0] = this.tile;
    bodies.length = tiles.length = 1;
    if (this.partner) { bodies.push(this.partner.unit); tiles.push(this.partner.tile); }
    for (let i = 0; i < bodies.length; i++) {
      const u = bodies[i], tile = tiles[i], bush = bushCluster(this.level.world, tile), b = this.bushTime.get(u);
      if (!b || b.bush !== bush) this.bushTime.set(u, { bush, since: this.fightTime });
    }
  }

  /** In one bush cluster long enough that a boss body outside it can't see it. */
  private hiddenInBush(u: Unit) {
    const b = this.bushTime.get(u);
    return !!b && b.bush >= 0 && this.fightTime - b.since >= BUSH_HIDE;
  }

  /**
   * A boss's blow on one of the player's bodies: `damage` of a 1000-health champion (times BOSS_DAMAGE), scaled to this
   * one's base health.
   */
  private hurtBody(u: Unit, damage: number, by: Foe, stun = 0, thorns = true) {
    if (this.dead || this.busy) return;
    const name = u === this.player ? this.sprite : champion(this.champ)!.partner!;
    this.hits.set(u, this.time);
    this.ouch(u);
    this.hurt(u, (damage * BOSS_DAMAGE * 1000) / BASE_HEALTH[name]);
    this.kick = Math.max(this.kick, 0.03 + damage * 0.25);
    // Marcella is immune to stuns, as in the game; and as there, stuns don't stack: one landing while the champion is
    // already stunned is wasted.
    if (stun > 0 && this.champ !== 'Marcella' && this.playClock >= this.stunnedUntil) {
      this.stunnedUntil = this.playClock + stun;
      const s = this.stuns.get(this.player);
      if (s) s.until = this.stunnedUntil;
      else { this.stuns.set(this.player, { orbit: new StunOrbit(this.effectContext), until: this.stunnedUntil }); this.sfx('stun'); }
    }
    // Ren's passive: a blow on him deals 0.2x his Focus back to the body that struck, even as he falls (not a blow
    // no body struck: a falling rock).
    if (thorns && this.sprite === 'ren' && u === this.player && damage > 0 && !by.dead && by.kind === 'boss') {
      const att = this.foeUnit(this.level, by);
      if (att) this.hitFoe(att, REN_THORNS * STATS.ren.focus, false);
    }
    if (u.health!.hp <= 0) this.die(by.sprite, this.level.boss?.name ?? by.sprite, true);
  }

  /** Vendetta's passive: killing a champion or monster readies both her abilities. */
  private killed() {
    if (this.sprite !== 'vendetta') return;
    for (const a of abilitiesFor(this.sprite)) if (a.kind !== 'attack') this.readyAt.delete(a.id);
  }

  /** A blow on a boss's body: its shield first, then health; its boss decides what follows. */
  private hitFoe(u: Unit, damage: number, stun: boolean, byPlayer = true) {
    const f = u.foe!, boss = this.level.boss;
    if (f.dead || f.invulnerable || this.dead) return;
    if (damage > 0) {
      this.hits.set(u, this.time);
      const d = damage / f.maxHealth, absorbed = Math.min(f.shield, d), was = f.hp;
      f.shield -= absorbed;
      f.hp = Math.max(0, f.hp - (d - absorbed));
      if (was > 0 && f.hp <= 0 && byPlayer) this.killed();
    }
    // Frozen, a boss reacts only to a knockout (or gold broken), never by moving.
    if (this.bossFrozen && f.hp > 0) return;
    const was = f.stunnedUntil;
    boss?.hit(this.arenaFor(this.level), f, damage, stun, byPlayer);
    if (f.stunnedUntil > was && f.stunnedUntil > this.fightTime) {
      const until = f.stunnedUntil, s = this.stuns.get(u);
      if (s) s.until = until;
      else { this.stuns.set(u, { orbit: new StunOrbit(this.effectContext), until }); this.sfx('stun', f.tile); }
    }
  }

  private moveFoe(level: Level, foe: Foe, to: Point, seconds: number, dash: boolean) {
    const w = level.world, e = foe.entity, from = foe.tile, u = this.foeUnit(level, foe);
    w.vacate(e);
    e.x = to.x;
    e.y = to.y;
    w.occupy(e);
    if (to.x !== from.x) foe.facing = Math.sign(to.x - from.x);
    if (!u) return;
    const tx = (to.x + 0.5) * B, ty = (to.y + 0.72) * B;
    if (seconds <= 0) { foe.motion = null; u.x = tx; u.y = ty; this.placeUnit(u, 0); return; }
    foe.motion = { from: { x: u.x, y: u.y }, to: { x: tx, y: ty }, t0: foe.stepFrom(this.fightTime), dur: seconds, dash, hop: dash ? 0 : 0.16 };
    if (dash && level === this.level)
      this.effects.push({ effect: dashTrail(this.effectContext, u.frame, foe.facing, { x: from.x, y: from.y + 0.22 }, { x: to.x, y: to.y + 0.22 }), t: 0, voice: foe.sprite, foe: true });
  }

  /**
   * Boss bodies along their motions. Run before the boss acts (`landing`), so a body whose motion ends this frame can
   * step on at once, from the moment it landed (`Foe.landedAt`); and again after, to place a step it has just begun.
   */
  private poseFoes(landing: boolean) {
    for (const u of this.units) {
      const f = u.foe;
      if (!f) continue;
      if (landing) f.landedAt = null;
      const m = f.motion;
      if (!m) continue;
      const t = Math.min(1, (this.fightTime - m.t0) / m.dur);
      u.x = lerp(m.from.x, m.to.x, t);
      u.y = lerp(m.from.y, m.to.y, t);
      this.placeUnit(u, Math.sin(Math.PI * t) * B * m.hop);
      if (t >= 1) {
        f.motion = null;
        f.landedAt = m.t0 + m.dur;
      }
    }
  }

  /** Boss bodies follow their motion and tint, hidden ones fade from view, and channels draw their rings. */
  private updateFoes(dt: number) {
    const s = B / 40, fade = 1 - Math.exp(-dt * FADE);
    // A room's light may lift the fighters' bodies out of the dark at night (`liftBody`).
    const lit = this.level.room?.fighterFilter?.() ?? null;
    // Warnings are painted on the floor and dim with it in the dark: they draw firmer, never glow.
    this.level.telegraphs.boost = 1 + 0.8 * (this.level.room?.darkness?.() ?? 0);
    for (const u of this.champions()) liftBody(u.sprite, lit);
    for (const u of this.units) if (u.foe) liftBody(u.sprite, lit);
    this.poseFoes(false);
    for (const u of this.units) {
      const f = u.foe;
      if (!f) continue;
      if (f.shield && this.fightTime >= f.shieldUntil) f.shield = 0;
      u.sprite.scale.set(f.facing * s * f.scale, s * f.scale);
      if (!this.hits.has(u)) u.sprite.tint = f.tint;
      if (!f.dead) {
        const want = f.hidden ? 0 : 1;
        u.sprite.alpha += (want - u.sprite.alpha) * fade;
        u.shadow.alpha = u.sprite.alpha;
      }
      let ring = this.rings.get(f);
      if (f.channel && !f.dead) {
        if (!ring) { ring = new Graphics(); this.rings.set(f, ring); this.level.shadows.addChild(ring); }
        const c = f.channel, n = Math.min(1, (this.fightTime - c.from) / (c.until - c.from));
        channelRing(ring, u.x, u.y - B * 0.22, n, c.color);
      } else if (ring) { ring.destroy(); this.rings.delete(f); }
    }
    for (let i = this.fading.length - 1; i >= 0; i--) {
      const f = this.fading[i], a = clamp(1 - (this.time - f.at) / DEATH_FADE, 0, 1);
      f.u.sprite.alpha = f.u.shadow.alpha = Math.min(f.u.sprite.alpha, a);
      if (f.u.bar) f.u.bar.view.visible = false;
      if (a <= 0) { this.dropFoe(f); this.fading.splice(i, 1); }
    }
    // In a dark room the light map draws the fighters' footing with their cast shadows, on the art's grid: the
    // day's soft blob gives way to it as night falls.
    const dark = this.level.room?.darkness?.() ?? 0;
    // Hidden in a bush from a boss fighting: drawn faint, as an unseen foe is, though never gone.
    const fight = this.level.boss?.started && !this.level.boss.defeated;
    // A body sinking into a hole keeps the fade `sink` gives it, and casts no shadow over the hole.
    const sunk = this.sinking !== null ? this.player : null;
    if (!this.beaming) for (const u of this.champions()) if (u !== sunk) u.sprite.alpha += ((fight && this.hiddenInBush(u) ? 0.5 : 1) - u.sprite.alpha) * fade;
    for (const u of this.champions()) u.shadow.alpha = u === sunk ? 0 : u.sprite.alpha * (1 - dark);
    for (const u of this.units) if (u.foe) u.shadow.alpha = u.sprite.alpha * (1 - dark);
  }

  private dropFoe(f: { u: Unit; level: Level }) {
    const units = f.level.units, i = units.indexOf(f.u);
    if (i >= 0) units.splice(i, 1);
    if (f.u.foe) { this.rings.get(f.u.foe)?.destroy(); this.rings.delete(f.u.foe); f.level.world.release(f.u.foe.entity); }
    this.dropUnit(f.u);
  }

  /** Walking into an unseen boss body shows it, as acting onto a hidden unit's tile does in the game. */
  private bump(x: number, y: number) {
    const id = this.world.entityAt(x, y);
    if (this.minigame?.descent && id >= 0 && this.world.entities[id]?.sprite === 'mine-ladder') { this.mineDescend(); return; }
    const u = this.units.find(u => u.foe && !u.foe.dead && u.foe.hidden && u.entity!.x === x && u.entity!.y === y);
    if (u) u.foe!.revealedUntil = this.fightTime + 2.5;
  }

  /**
   * Fish beaten: their memento rises in their clearing once the victory banner has cleared; `standing`, beaten on an
   * earlier visit, it stands there already.
   */
  private fishMemento(standing = false) {
    const lair = this.lair ?? this.fishLair();
    if (this.prize || !lair) return;
    const w = this.outdoor.world, home = lair.home;
    this.prize = {
      at: standing ? -1 : this.time + PRIZE_AFTER,
      memento: fishMemento({
        atlases: this.atlases, sorted: this.outdoor.sorted, shadows: this.outdoor.shadows, tile: home, theme: w.islandAt(home.x + 0.5, home.y + 0.5).theme,
        blades: this.foliage.blades, claim: b => this.foliage.claim(b), shake: a => { if (this.level === this.outdoor) this.kick = Math.max(this.kick, a); },
      }),
    };
    if (!standing) return;
    w.add({ sprite: 'memento', x: home.x, y: home.y, label: FISH_PLAQUE.label, lines: FISH_PLAQUE.lines });
    this.prize.memento.stand(this.time);
  }

  private updatePrize(dt: number) {
    const p = this.prize, w = this.outdoor.world;
    if (!p) return;
    const t = p.memento.tile;
    if (p.at >= 0 && this.time >= p.at && w.walkable(t.x, t.y) && !this.targets().some(b => b.tile.x === t.x && b.tile.y === t.y)) {
      p.at = -1;
      // Its tile is taken from the start, so no one walks into it.
      const e = w.add({ sprite: 'memento', x: t.x, y: t.y });
      p.memento.arrive(this.time, () => {
        e.label = FISH_PLAQUE.label;
        e.lines = FISH_PLAQUE.lines;
        if (this.level === this.outdoor) this.updatePrompt();
      });
    }
    p.memento.update(this.time, dt);
  }

  /** Fish's crew, waiting where the world puts them: the clearing in the cove isle's thicket, where Cassi hides. */
  private fishLair(): { home: Point } | null {
    const home = this.outdoor.world.landmarks.fish;
    return home ? { home } : null;
  }

  /** What the player's ability deals to a boss, in the game's units. */
  private damage(ability: string) { return this.mineDamage(ability) ?? abilityDamage(this.sprite, ability, this.health(this.player).hp, this.gems); }

  // ------------------------------------------------------------------ fog

  /** What a room with sight was last cast for: the level, its tiles' version and the player's tile. */
  private fovCast = { level: null as Level | null, version: -1, x: NaN, y: NaN };

  private updateFov(snap = false) {
    const w = this.world;
    if (!this.level.fog && !this.level.room?.sight) { this.visible.fill(1); this.level.explored.fill(1); return; }
    // A room with sight (no fog, no ward) casts again only once the player's tile or its tiles change: cast every frame,
    // it would cast the same.
    const c = this.fovCast;
    if (!this.level.fog) {
      if (c.level === this.level && c.version === w.version && c.x === this.tile.x && c.y === this.tile.y) return;
      c.level = this.level; c.version = w.version; c.x = this.tile.x; c.y = this.tile.y;
    } else c.level = null;
    this.visible.fill(0);
    computeFov(this.tile.x, this.tile.y, Math.ceil(SIGHT_RADIUS), (x, y) => !w.inBounds(x, y) || w.isWall(x, y), (x, y) => {
      if (!w.inBounds(x, y) || Math.hypot(x - this.tile.x, y - this.tile.y) > SIGHT_RADIUS) return;
      const i = y * w.width + x;
      this.visible[i] = 1;
      this.level.explored[i] = 1;
    });
    // The ward's sight is the player's too, as far as its fog has cleared.
    if (this.level === this.outdoor && this.ward) {
      const s = this.ward.sight;
      for (let k = 0; k < this.wardSeen; k++) this.visible[s[k]] = this.level.explored[s[k]] = 1;
    }
    // A room with sight has no fog to draw: walls only hide what can be targeted.
    if (this.level.fog) this.fog.retarget(this.level.explored, this.fogEnabled, snap);
  }

  // ------------------------------------------------------------------ the ward

  /** Sends the ward off to its spot by the museum; play waits while it shows what it sees. */
  private launchWard() {
    this.ward!.launch(this.time);
    this.sfx('ward-launch');
    if (this.keeping) progress.set('ward', true);
    this.setPaused(true, 'ward');
    this.updatePrompt();
    this.callbacks.onCutscene?.(true);
  }

  /** The ward's flight and show: its sight opens the fog as it clears, and it speaks once nothing else holds the screen. */
  private updateWard() {
    const w = this.ward!, event = w.update(this.time, this.pauses.size === 1 && this.pauses.has('ward'));
    if (w.seen !== this.wardSeen) { this.wardSeen = w.seen; this.updateFov(); }
    if (event === 'talk') this.callbacks.onInteract(w.entity);
    else if (event === 'done') { this.setPaused(false, 'ward'); this.callbacks.onCutscene?.(false); }
  }

  // ------------------------------------------------------------------ ambience

  private updateMotes(dt: number) {
    const { width, height } = this.app.screen;
    for (const m of this.motes) {
      m.x += (m.vx + Math.sin(this.time * 0.7 + m.phase) * 0.002) * dt * 6 * m.depth;
      m.y += m.vy * dt * 6 * m.depth;
      if (m.y < -0.05) { m.y = 1.05; m.x = Math.random(); }
      if (m.x < -0.05) m.x = 1.05; else if (m.x > 1.05) m.x = -0.05;
      // Parallax against the camera.
      const px = ((m.x * width - this.cam.x * 0.08 * m.depth) % width + width) % width;
      const py = ((m.y * height - this.cam.y * 0.08 * m.depth) % height + height) % height;
      m.g.position.set(px, py);
      m.g.alpha = (0.25 + 0.35 * m.depth) * (0.5 + 0.5 * Math.sin(this.time * 1.3 + m.phase * 3));
    }
  }

  /** Pink glints rising from gem clusters and gold from gold clusters. */
  private updateSparkles(dt: number, view: { x0: number; y0: number; x1: number; y1: number }) {
    for (const u of this.units) {
      const name = u.entity?.sprite;
      if ((name !== 'gem-cluster' && name !== 'gold-cluster') || u.dead) continue;
      if (u.x < view.x0 || u.x > view.x1 || u.y < view.y0 || u.y > view.y1) continue;
      if (Math.random() > dt * 2.2) continue;
      // A cluster's sparkles stay in its group, transparent once spent, and a spent one is lit again rather than one
      // added: adding and destroying them in the sorted layer rebuilt its whole draw order, where reordering inside
      // the group rebuilds only the group's. The new one goes last, drawn over the rest as a new one was.
      let group = this.sparkleGroups.get(u);
      if (!group) {
        group = new Container({ isRenderGroup: true });
        group.zIndex = u.y + 1;
        // Everything a sparkle can cover: up to 0.35 tiles either side, from its cluster's feet to 0.9 tiles above
        // them plus its rise over its life (at most 0.55 tiles a second for 1/0.9 s), and its 3-pixel square turned
        // 45 degrees. So movers may still lag past it (`zorder.ts`).
        const r = 1.5 * Math.SQRT2 + 1;
        fixed(group, { x0: u.x - B * 0.35 - r, x1: u.x + B * 0.35 + r, y0: u.y - B * (0.9 + 0.55 / 0.9) - r, y1: u.y + r });
        this.sorted.addChild(group);
        this.sparkleGroups.set(u, group);
      }
      let g = group.children.find(c => !this.litSparkles.has(c as Graphics)) as Graphics | undefined;
      if (!g) {
        g = group.addChild(new Graphics().rect(-1.5, -1.5, 3, 3).fill(name === 'gem-cluster' ? 0xff9df2 : 0xffd56a));
        g.rotation = Math.PI / 4;
      } else if (group.getChildIndex(g) !== group.children.length - 1) group.setChildIndex(g, group.children.length - 1);
      this.litSparkles.add(g);
      const s = { g, x: u.x + (Math.random() - 0.5) * B * 0.7, y: u.y - Math.random() * B * 0.9, life: 1, vy: -B * (0.25 + Math.random() * 0.3) };
      g.position.set(s.x, s.y);
      this.sparkles.push(s);
    }
    for (let i = this.sparkles.length - 1; i >= 0; i--) {
      const s = this.sparkles[i];
      s.life -= dt * 0.9;
      s.y += s.vy * dt;
      s.g.position.set(s.x, s.y);
      // 0 once spent.
      s.g.alpha = Math.sin(Math.PI * clamp(s.life, 0, 1));
      if (s.life <= 0) { this.sparkles.splice(i, 1); this.litSparkles.delete(s.g); }
    }
    // A group with none lit draws nothing, but still breaks its layer's batch and draws apart: one out of view stops
    // rendering (rebuilding its layer only as it leaves and comes back), and one whose cluster is gone goes.
    for (const [u, group] of this.sparkleGroups) {
      let idle = true;
      for (const c of group.children) if (this.litSparkles.has(c as Graphics)) { idle = false; break; }
      if (idle && (u.dead || u.sprite.destroyed)) {
        group.destroy({ children: true });
        this.sparkleGroups.delete(u);
        continue;
      }
      const show = !idle || (u.x >= view.x0 && u.x <= view.x1 && u.y >= view.y0 && u.y <= view.y1);
      if (group.renderable !== show) group.renderable = show;
    }
  }
}

