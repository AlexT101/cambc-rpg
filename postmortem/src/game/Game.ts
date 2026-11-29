import { Application, Container, Graphics, GraphicsContext, Sprite, Texture, TilingSprite } from 'pixi.js';
import { Atlases, type Frame } from './atlas';
import { B, Foliage } from './foliage';
import { FogOfWar } from './fog';
import { computeFov } from './fov';
import { bakeGround, groundKey, loadBakedGround, toCanvas, type BakedGround } from './ground';
import { clamp, lerp, periodicFbm } from './noise';
import { buildCliffs, buildWalls, buildWallShadows } from './terrain';
import { Body } from './breath';
import { BASE_HEALTH, champion } from './champions';
import { DeathScene } from './death';
import {
  abilitiesFor, COOLDOWN_STEPS, ROUND, type Ability, type AbilityState, type AttackAbility, type DashAbility, type GroundAbility, type SelfAbility, type UnitAbility,
} from './abilities';
import { chirp, dashTrail, DASH_MOTION, IMPACT_SHAKE, MELEE_RAM, type Effect, type EffectContext, type Origin, type Point } from './effects';
import { CAMP_ATTACKS, ruinSlam, StunOrbit, type Caster } from './spells';
import { HEALTH_BAR, HealthBar, settle, type Health } from './health';
import { ART_RES, CLIFF_ROWS, LandMask } from './landmask';
import { THEMES } from './themes';
import { createFx, parseFx, type FxLayers, type FxModule, type FxUnit, type MoveKind } from './fx';
import { generateWorld, type Entity, type Portal, type World } from './world';
import { Iris } from './iris';
import { BUILDINGS, ROOMS, type RoomScene } from './rooms';

const VOID_COLOR = 0x0d0e12;
/** Tiles visible top to bottom at zoom 1: well inside the 17-tile sight square. */
const VIEW_TILES = 11;
/** Sight is a circle, closer than the game's 17-tile square, so the fog shows on screen. */
const SIGHT_RADIUS = 6.5;
const STEP_MS = 200;
/** Seconds per breath for creatures standing still. */
const BREATH_PERIOD = 3.2;
/** Camps, which the game's area spells hit; the monsters among them also flinch red. */
const CAMPS = new Set(['wolf', 'elk', 'golem-sprite', 'monolith', 'gem-cluster', 'gold-cluster']);
/** The monsters' Strength and range, from the game's stats. */
const MONSTER_STATS: Record<string, { strength: number; range: number }> = {
  wolf: { strength: 20, range: 3 }, elk: { strength: 60, range: 4 }, 'golem-sprite': { strength: 120, range: 4 }, monolith: { strength: 200, range: 5 },
};
const MONSTERS = new Set(Object.keys(MONSTER_STATS));
/** An awake monster sleeps after this many camp phases in a row with no champion in its range. */
const SLEEP_PHASES = 2;
/** The monsters as the death screen names them, and what it says they did, a different verb each death. */
const MONSTER_NAMES: Record<string, string> = { wolf: 'wolf', elk: 'elk', 'golem-sprite': 'golem', monolith: 'monolith' };
const VERBS = ['killed', 'eviscerated', 'demolished', 'obliterated', 'flattened', 'pulverised', 'annihilated', 'vanquished', 'wrecked', 'destroyed'];
/** A stun takes the target's next turn; its stars stay up a few of the cooldown's 0.75 s rounds, long enough to read. */
const STUN_SECONDS = 2.25;
/** How far, in tiles, a click may miss a camp's sprite and still target it. */
const CLICK_LEEWAY = 0.5;
/** Zoom limits: in to about 7 tiles top to bottom, out to about 27. */
const MIN_ZOOM = 0.4, MAX_ZOOM = 1.6;
/**
 * Each hit takes an eighth of a camp's health. Anything left unhurt for RECOVER seconds heals back to full; a camp
 * killed fades out over DEATH_FADE seconds and returns once its tile has been out of sight for CAMP_RESPAWN seconds.
 */
const CAMP_HIT = 1 / 8, RECOVER = 5, DEATH_FADE = 0.6, CAMP_RESPAWN = 10;

export interface GameCallbacks {
  onStatus(status: string | null): void;
  onPrompt(entity: Entity | null): void;
  onInteract(entity: Entity): void;
  /** Called when the champion's abilities or a cooldown's step change. */
  onAbilities(abilities: AbilityState[]): void;
  /** Called when a monster kills the champion; the game waits, paused, for `respawn`. */
  onDeath(death: Death): void;
}

/** "{champion} was {verb} by a {monster}." `plural` for Cassi & Issac. */
export interface Death { champion: string; plural: boolean; verb: string; monster: string }

interface Unit {
  entity?: Entity;
  sprite: Body;
  shadow: Graphics;
  frame: Frame;
  x: number;
  y: number;
  bob: number;
  extra?: Sprite;
  /** Lift off the ground (a step's hop) and a pixel offset (a melee lunge), both drawn but not where the unit stands. */
  hop?: number;
  nudge?: Point;
  /** Set once the unit is first hurt, healed or shielded; its bar shows while it is below full health. */
  health?: Health & { hitAt: number; shieldUntil: number };
  bar?: HealthBar;
  /** A killed camp: when it died, and how long its tile has been out of sight since. */
  dead?: { at: number; unseen: number };
  /** A camp's group, itself included: the camps cardinally connected to it, which wake together. */
  group?: Unit[];
  /** An awake monster: camp phases in a row with no champion in range, and `fresh` for the phase after it woke. */
  awake?: { quiet: number; fresh: boolean };
}

type Move = { fx: number; fy: number; tx: number; ty: number; t: number; dur: number; dash?: boolean };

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
}

/** Seconds the iris takes to close, stays shut, and takes to open when changing levels. */
const IRIS_CLOSE = 0.5, IRIS_HOLD = 0.12, IRIS_OPEN = 0.6;

export class Game {
  private app = new Application();
  private destroyed = false;
  private atlases!: Atlases;
  private foliage!: Foliage;
  private camera = new Container();
  private outdoor!: Level;
  private level!: Level;
  private levels = new Map<string, Level>();
  /** A change of level under way: where to, and how far through the iris. */
  private travel: { to: () => Portal; t: number; switched: boolean } | null = null;
  private iris = new Iris(VOID_COLOR);
  private fxLayers?: FxLayers;
  /** Outdoor buildings' own motion. */
  private buildings: ((time: number) => void)[] = [];
  private player!: Unit;
  private zoom = 1;
  private cam = { x: 0, y: 0 };
  private keys = new Set<string>();
  private move: Move | null = null;
  /** Issac, walking a step behind Cassi. */
  private partner: { unit: Unit; tile: { x: number; y: number }; facing: number; move: Move | null; breath: number } | null = null;
  private champ = 'Prism';
  private tile = { x: 0, y: 0 };
  private facing = 1;
  private time = 0;
  /** The player's breath, in cycles: it only advances while standing, so a step holds the breath where it is. */
  private playerBreath = 0;
  private paused = false;
  private prompt: Entity | null = null;
  exportGround?: () => { key: string; url: string }[];
  private fogEnabled = true;
  private clouds!: TilingSprite;
  private motes: { g: Graphics; x: number; y: number; vx: number; vy: number; phase: number; depth: number }[] = [];
  private sparkles: { g: Graphics; x: number; y: number; life: number; vy: number }[] = [];
  /** Game time (s) each ability is ready again, by id. */
  private readyAt = new Map<string, number>();
  private shown: { character: string; steps: number[] } | null = null;
  /** A cast clicked mid-step, made when the step lands. */
  private queued: { ability: Ability; tile: Point; at?: Point } | null = null;
  /** Marcella's reset: her next basic attack stuns. */
  private empowered = false;
  /** `owner`'s effects go when it does (a champion swapped out). */
  private effects: { effect: Effect; t: number; onImpact?: () => void; owner?: Unit }[] = [];
  /** Units hit, with the game time the hit landed. */
  private hits = new Map<Unit, number>();
  /** The round of the last camp phase. */
  private campRound = 0;
  /** Where the player started, and returns to after dying. */
  private spawn = { x: 0, y: 0 };
  private dead = false;
  private deaths = 0;
  private deathScene: DeathScene | null = null;
  /** Stunned units' stars, with the game time they wear off. */
  private stuns = new Map<Unit, { orbit: StunOrbit; until: number }>();
  /** The pointer's last place on screen, which keyed casts aim at. */
  private pointer: { x: number; y: number } | null = null;
  /** The `?fx=` effects: all but the opt-in ones unless the URL says otherwise. */
  private fxNames = parseFx();
  private fx: FxModule[] = [];
  private fxShake = { x: 0, y: 0 };
  private fxUnits: FxUnit[] = [];
  private fxUnitsAt = -1;

  constructor(private host: HTMLElement, private callbacks: GameCallbacks) {
    this.start().catch(e => {
      console.error(e);
      this.callbacks.onStatus(`Something went wrong: ${e instanceof Error ? e.message : String(e)}`);
    });
  }

  private async start() {
    const params = new URLSearchParams(location.search);
    this.fogEnabled = params.get('fog') !== '0';
    const resolution = Number(params.get('res') ?? 100);
    // ?theme=autumn,snow repaints the islands, in order, in other maps' themes (see themes.ts).
    const themes = params.get('theme')?.split(',').map(n => THEMES[n.toLowerCase()]).filter(t => t);
    this.outdoor = this.level = this.makeLevel('outdoor', generateWorld(Number(params.get('seed') ?? 7), themes?.length ? themes : undefined));
    const islands = this.world.islands;
    // Every download starts at once, overlapping each other and the renderer's start-up.
    const atlases = Atlases.load();
    const shrubs = fetch('/assets/shrubs.png').then(r => r.blob()).then(b => createImageBitmap(b));
    const keys = islands.map(i => groundKey(this.world, i, resolution));
    const baked = islands.map((i, n) => params.get('rebake') === null ? loadBakedGround(i, keys[n]) : Promise.resolve(null));
    for (const p of [atlases, shrubs, ...baked]) p.catch(() => {});

    await this.app.init({ resizeTo: window, background: VOID_COLOR, antialias: false, autoDensity: true, resolution: Math.min(2, window.devicePixelRatio) });
    if (this.destroyed) { this.app.destroy(true); return; }
    this.host.appendChild(this.app.canvas);

    this.callbacks.onStatus('Loading sprites…');
    this.atlases = await atlases;
    const shrubImage = await shrubs;

    const land = new LandMask(this.world);
    const grounds: BakedGround[] = [];
    for (const [n, island] of islands.entries()) {
      let ground = await baked[n];
      if (!ground) {
        this.callbacks.onStatus(islands.length > 1 ? `Painting island ${n + 1} of ${islands.length}…` : 'Painting the island…');
        ground = await bakeGround(this.world, land, island, resolution);
      }
      grounds.push(ground);
    }
    // For scripts/bake.mjs. Chrome writes WebP losslessly at quality 1, keeping the ground's flat palette exact.
    this.exportGround = () => grounds.map((g, n) => ({ key: keys[n], url: toCanvas(g.image).toDataURL('image/webp', 1) }));
    if (this.destroyed) return;

    this.buildBackdrop();
    const stage = this.app.stage;
    // Effect layers exist only when an effect is on, so the plain game's scene is untouched.
    const fxOn = this.fxNames.size > 0;
    const layer = (parent: Container) => { const c = new Container(); if (fxOn) parent.addChild(c); return c; };
    const back = layer(stage);
    stage.addChild(this.camera);
    const view = this.outdoor.view;

    const under = layer(view);
    view.addChild(buildCliffs(this.world, land));
    const coast = this.coastline(land);
    const groundLayer = new Container();
    islands.forEach((island, n) => {
      const texture = Texture.from(grounds[n].image);
      texture.source.scaleMode = 'nearest';
      const sprite = new Sprite(texture);
      sprite.scale.set(B / grounds[n].texelsPerTile);
      sprite.position.set(island.x0 * B, island.y0 * B);
      groundLayer.addChild(sprite);
    });
    // A stencil keeps the coast's pixel steps crisp at any zoom, where the texture's own edge would blur.
    const groundMask = new Graphics(coast);
    groundLayer.mask = groundMask;
    view.addChild(groundMask, groundLayer);

    view.addChild(buildWallShadows(this.world));
    view.addChild(this.shadows);
    this.buildClouds(coast);
    const onGround = layer(view);
    view.addChild(this.sorted);
    buildWalls(this.world, this.atlases, this.sorted);
    this.foliage = new Foliage(this.world, this.atlases, shrubImage, this.sorted);
    for (const e of this.world.entities) {
      const building = BUILDINGS[e.sprite];
      if (!building) { this.units.push(this.addUnit(e.sprite, e.x, e.y, e.flip, e)); continue; }
      const b = building(e);
      this.shadows.addChild(b.shadow);
      this.sorted.addChild(b.body);
      if (b.update) this.buildings.push(b.update);
    }
    this.groupCamps();
    const at = params.get('at')?.split(',').map(Number);
    this.tile = at?.length === 2 && this.world.walkable(at[0], at[1]) ? { x: at[0], y: at[1] } : { ...this.world.start };
    this.spawn = { ...this.tile };
    this.player = this.addUnit('prism', this.tile.x, this.tile.y);
    this.cam = { x: this.player.x, y: this.player.y };
    const over = layer(view);
    this.outdoor.fog = new FogOfWar(this.world, view);
    view.addChild(this.bars);
    const top = layer(view);
    // The ambient effect brings its own motes, on the art's grid.
    if (!this.fxNames.has('ambient')) this.buildMotes();
    const screen = layer(stage);
    if (fxOn) {
      const layers: FxLayers = { back, under, ground: onGround, sorted: this.sorted, over, top, screen };
      this.fxLayers = layers;
      this.fx = await createFx(this.fxNames, {
        app: this.app, world: this.world, atlases: this.atlases, land, coast, foliage: this.foliage, fog: this.fog, layers,
        camera: this.camera, units: () => this.fxUnitList(), shake: this.fxShake,
        visible: (x, y) => !this.fogEnabled || (this.world.inBounds(x, y) && !!this.visible[y * this.world.width + x]),
        ground: (x0, y0, w, h) => this.groundColors(grounds, x0, y0, w, h),
      });
      this.app.renderer.on('resize', () => { for (const m of this.fx) m.resize?.(); });
    }

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    this.app.canvas.addEventListener('pointerdown', this.onPointerDown);
    this.app.canvas.addEventListener('pointermove', this.onPointerMove);
    this.app.canvas.addEventListener('contextmenu', this.onContextMenu);
    stage.addChild(this.iris.view);
    this.app.ticker.add(t => this.update(t.deltaMS / 1000));
    this.updateFov(true);
    this.updatePrompt();
    // ?room=coliseum starts in a room, at its door.
    const room = params.get('room');
    if (room && ROOMS[room]) this.switchLevel(this.roomEntry(room)());
    this.callbacks.onStatus(null);
    (window as unknown as { game: Game }).game = this;
  }

  destroy() {
    this.destroyed = true;
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    try {
      this.app.canvas.removeEventListener('pointerdown', this.onPointerDown);
      this.app.canvas.removeEventListener('pointermove', this.onPointerMove);
      this.app.canvas.removeEventListener('contextmenu', this.onContextMenu);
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

  setPaused(paused: boolean) { this.paused = paused; this.keys.clear(); this.queued = null; }

  /** The player's champion, by its display name in `CHAMPIONS`. */
  get character() { return this.champ; }
  /** The player's sprite, which keys the ability table. */
  private get sprite() { return champion(this.champ)!.sprite; }

  /** Swaps the player's body for another champion's, keeping its place, facing and breath. */
  setCharacter(name: string) {
    const c = champion(name);
    if (!c || !this.player || name === this.champ) return;
    this.champ = name;
    const old = this.player;
    const p = this.addUnit(c.sprite, this.tile.x, this.tile.y);
    Object.assign(p, { x: old.x, y: old.y, bob: old.bob });
    this.placeUnit(p, 0);
    p.sprite.scale.set(this.facing * (B / 40), B / 40);
    this.dropUnit(old);
    this.player = p;
    this.empowered = false;
    this.setPartner(c.partner);
  }

  private setPartner(sprite?: string) {
    if (this.partner) this.dropUnit(this.partner.unit);
    this.partner = null;
    if (!sprite) return;
    const tile = this.partnerSpot();
    if (!tile) return;
    this.partner = { unit: this.addUnit(sprite, tile.x, tile.y, this.facing < 0), tile, facing: this.facing, move: null, breath: 0 };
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
    u.bar?.destroy();
    u.sprite.destroy({ children: true });
    u.shadow.destroy();
    u.extra?.destroy();
  }

  // ------------------------------------------------------------------ setup

  private addUnit(name: string, x: number, y: number, flip = false, entity?: Entity): Unit {
    const frame = this.atlases.sprite('characters', name, 0);
    const sprite = new Body(name, frame);
    const scale = B / 40;
    sprite.scale.set(flip ? -scale : scale, scale);
    const shadow = new Graphics().ellipse(0, 0, Math.min(frame.width * scale * 0.42, B * 0.55), B * 0.16).fill({ color: 0x000000, alpha: 0.32 });
    this.shadows.addChild(shadow);
    this.sorted.addChild(sprite);
    const unit: Unit = { entity, sprite, shadow, frame, x: (x + 0.5) * B, y: (y + 0.72) * B, bob: Math.random() * 10 };
    // The altar is two sprites: a floating top over a fixed base.
    if (name === 'altar') {
      const base = this.atlases.sprite('characters', 'altar', 1);
      const s = new Sprite(base.texture);
      s.anchor.set(base.anchorX / base.width, base.anchorY / base.height);
      s.scale.set(scale);
      this.sorted.addChild(s);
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
    u.sprite.position.set(u.x + nx, u.y - (u.hop ?? 0) + ny);
    u.shadow.position.set(u.x + B * 0.06 + nx, u.y + B * 0.02 + ny);
  }

  private buildBackdrop() {
    const g = new Graphics();
    this.app.stage.addChild(g);
    const draw = () => {
      const { width, height } = this.app.screen;
      g.clear();
      g.rect(0, 0, width, height).fill(VOID_COLOR);
      // A faint glow under the island.
      for (let i = 6; i > 0; i--) g.ellipse(width / 2, height * 0.55, width * 0.12 * i, height * 0.1 * i).fill({ color: 0x1b2420, alpha: 0.05 });
    };
    draw();
    this.app.renderer.on('resize', draw);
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

  /** The islands' land on the art-pixel grid, the outline the ground is cut to, in runs along each row. */
  private coastline(land: LandMask): GraphicsContext {
    const g = new GraphicsContext();
    const px = B / ART_RES, W = this.world.width * ART_RES, H = (this.world.height + CLIFF_ROWS) * ART_RES;
    const solid = land.raster(0, 0, this.world.width, this.world.height + CLIFF_ROWS);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (!solid[y * W + x]) continue;
      const from = x;
      while (x + 1 < W && solid[y * W + x + 1]) x++;
      g.rect(from * px, y * px, (x + 1 - from) * px, px);
    }
    return g.fill(0xffffff);
  }

  /** Slow cloud shadows drifting over the ground, on the art-pixel grid in two flat steps like the ground. */
  private buildClouds(coast: GraphicsContext) {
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
    const mask = new Graphics(coast);
    this.outdoor.view.addChild(mask);
    this.clouds.mask = mask;
    this.outdoor.view.addChild(this.clouds);
  }

  private makeLevel(name: string, world: World): Level {
    const n = world.width * world.height;
    const level: Level = {
      name, world, view: new Container(), sorted: new Container(), shadows: new Container(), bars: new Container(), units: [],
      explored: new Uint8Array(n), visible: new Uint8Array(n),
    };
    level.sorted.sortableChildren = true;
    this.camera.addChild(level.view);
    this.levels.set(name, level);
    return level;
  }

  /** A room's level, built on first entry. */
  private room(name: string): Level {
    const built = this.levels.get(name);
    if (built) return built;
    const def = ROOMS[name], world = def.world(), level = this.makeLevel(name, world), ground = new Container();
    level.view.addChild(ground, level.shadows, level.sorted, level.bars);
    level.view.visible = false;
    level.room = def.build({ atlases: this.atlases, world, ground, shadows: level.shadows, sorted: level.sorted, time: () => this.time });
    return level;
  }

  private roomEntry(name: string): () => Portal {
    return () => ({ level: name, ...this.room(name).room!.entry });
  }

  /** Dust motes and fireflies drifting in screen space, at three parallax depths. */
  private buildMotes() {
    for (let i = 0; i < 70; i++) {
      const depth = 0.3 + Math.random() * 0.7;
      const g = new Graphics().circle(0, 0, 0.8 + depth * 1.6).fill({ color: i % 5 === 0 ? 0xf5e6a8 : 0xd9e8d0 });
      g.alpha = 0;
      this.app.stage.addChild(g);
      this.motes.push({ g, x: Math.random(), y: Math.random(), vx: (Math.random() - 0.3) * 0.006, vy: -0.002 - Math.random() * 0.004, phase: Math.random() * 10, depth });
    }
  }

  // ------------------------------------------------------------------ input

  private onKeyDown = (e: KeyboardEvent) => {
    const k = e.key.toLowerCase();
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
    // Not on auto-repeat, so holding the key that closed a dialogue doesn't reopen it.
    if ((k === 'e' || k === 'enter') && !e.repeat && !this.paused && !this.travel && this.prompt) {
      if (this.prompt.door) this.travelTo(this.roomEntry(this.prompt.door));
      else this.callbacks.onInteract(this.prompt);
      return;
    }
    const ability = abilitiesFor(this.sprite).find(a => a.key === k);
    if (ability) {
      if (!e.repeat && !this.paused && !this.travel) this.trigger(ability, this.keyTarget(ability));
      return;
    }
    if (k === '=' || k === '+') this.zoom = clamp(this.zoom * 1.15, MIN_ZOOM, MAX_ZOOM);
    if (k === '-') this.zoom = clamp(this.zoom / 1.15, MIN_ZOOM, MAX_ZOOM);
    if (k === 'f') { this.fogEnabled = !this.fogEnabled; this.updateFov(); }
    this.keys.add(k);
  };
  private onKeyUp = (e: KeyboardEvent) => this.keys.delete(e.key.toLowerCase());
  private onBlur = () => this.keys.clear();
  private onContextMenu = (e: Event) => e.preventDefault();

  private onPointerDown = (e: PointerEvent) => {
    this.pointer = { x: e.clientX, y: e.clientY };
    const ability = abilitiesFor(this.sprite).find(a => a.button === e.button);
    if (!ability || this.paused || this.travel) return;
    e.preventDefault();
    this.trigger(ability, this.tileAt(this.pointer), this.worldAt(this.pointer));
  };
  private onPointerMove = (e: PointerEvent) => { this.pointer = { x: e.clientX, y: e.clientY }; };

  /** A screen point in tiles, tile (x, y) spanning [x, x + 1). */
  private worldAt(p: { x: number; y: number }): Point {
    const r = this.app.canvas.getBoundingClientRect(), s = this.camera.scale.x;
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
    dt = Math.min(dt, 0.05);
    this.time += dt;
    this.stepPlayer(dt);
    this.stepPartner(dt);
    this.updateCamera(dt);
    this.animateUnits(dt);
    this.updateCamps();
    this.updateEffects(dt);
    this.updateHits();
    this.updateHealth(dt);
    this.updateStuns();
    this.updateAbilityHud();
    const view = this.viewRect(), outdoors = this.level === this.outdoor;
    if (outdoors) {
      this.foliage.update(this.time, dt, { x: this.player.x, y: this.player.y }, view);
      // Whole art pixels, so the clouds' steps stay on the ground's grid as they drift.
      const px = B / ART_RES;
      this.clouds.tilePosition.set(Math.round((this.time * 9) / px) * px, Math.round((this.time * 4) / px) * px);
      this.fog.update(dt, this.time, view);
      for (const b of this.buildings) b(this.time);
    } else this.level.room!.update({ dt, time: this.time, view, player: { x: this.player.x, y: this.player.y } });
    this.updateMotes(dt);
    this.updateSparkles(dt, view);
    this.updateTravel(dt);
    if (this.deathScene && !this.deathScene.update(dt, this.app.screen.width, this.app.screen.height)) this.deathScene = null;
    // The effects belong to the islands, but for the grade, which is the camera's.
    if (this.fx.length) {
      const f = { dt, time: this.time, view, scale: this.camera.scale.x, player: { x: this.player.x, y: this.player.y } };
      for (const m of this.fx) if (outdoors || m.name === 'grade') m.update(f);
    }
  }

  // ------------------------------------------------------------------ levels

  /** Through the iris to a portal, resolved once the view is covered (a room is built then, out of sight). */
  private travelTo(to: () => Portal) {
    if (this.travel || this.dead) return;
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

  /** Moves the player, its partner and the camera to a portal's level and tile at once. */
  private switchLevel(p: Portal) {
    const from = this.level, to = p.level === 'outdoor' ? this.outdoor : this.room(p.level);
    for (const e of this.effects) e.effect.dispose();
    this.effects = [];
    for (const s of this.stuns.values()) s.orbit.destroy();
    this.stuns.clear();
    for (const u of this.hits.keys()) { u.sprite.tint = 0xffffff; this.positionUnit(u); }
    this.hits.clear();
    // What was chasing the player loses it.
    for (const u of from.units) { u.awake = undefined; if (u.bar) u.bar.view.visible = false; }
    this.move = this.queued = null;
    from.view.visible = false;
    to.view.visible = true;
    this.level = to;
    if (this.fxLayers) this.fxLayers.back.visible = to === this.outdoor;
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
    }
    this.cam = this.cameraTarget();
    this.updateCamera(0);
    this.updateFov(true);
    this.updatePrompt();
    // The crowd greets whoever walks in.
    to.room?.cheer?.();
  }

  /** Moves a unit's sprite, shadow and bar into this level's layers, standing on a tile. */
  private carry(u: Unit, t: Point) {
    this.sorted.addChild(u.sprite);
    this.shadows.addChild(u.shadow);
    if (u.bar) this.bars.addChild(u.bar.view);
    u.x = (t.x + 0.5) * B;
    u.y = (t.y + 0.72) * B;
    u.nudge = undefined;
    this.placeUnit(u, 0);
  }

  /** Stepping onto an exit: its portal, or back out of the door into this room. */
  private checkExits() {
    const { x, y } = this.tile;
    const exit = this.world.exits.find(e => x >= e.x0 && x < e.x0 + e.width && y >= e.y0 && y < e.y0 + e.height);
    if (!exit) return;
    const name = this.level.name;
    this.travelTo(() => {
      if (exit.to) return exit.to;
      const door = this.outdoor.world.entities.find(e => e.door === name);
      return door ? { level: 'outdoor', ...this.outdoor.world.doorstep(door) } : { level: 'outdoor', ...this.spawn };
    });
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
  }

  private stepPlayer(dt: number) {
    const p = this.player;
    if (this.move) {
      const m = this.move;
      m.t += (dt * 1000) / m.dur;
      const t = Math.min(1, m.t);
      p.x = lerp(m.fx, m.tx, t);
      p.y = lerp(m.fy, m.ty, t);
      // A dash slides flat, as the visualiser's does; a step hops.
      const bounce = m.dash ? 0 : Math.sin(Math.PI * t);
      this.placeUnit(p, bounce * B * 0.16);
      const s = B / 40;
      p.sprite.scale.set(this.facing * s * (1 + 0.06 * bounce), s * (1 - 0.05 * bounce));
      if (m.t >= 1) {
        this.move = null;
        if (this.level === this.outdoor) for (const fx of this.fx) fx.land?.({ x: p.x, y: p.y }, m.dash ? 'dash' : 'step');
        this.updateFov();
        this.updatePrompt();
        this.checkExits();
        const q = this.queued;
        this.queued = null;
        if (q && !this.paused) this.cast(q.ability, q.tile, q.at);
      }
      if (this.move) return;
    }
    if (this.paused || this.travel) return;
    let [dx, dy] = this.heldDirection();
    if (!dx && !dy) return;
    const { x, y } = this.tile;
    // Slide along walls when a diagonal is blocked.
    if (!this.world.walkable(x + dx, y + dy)) {
      if (dx && dy && this.world.walkable(x + dx, y)) dy = 0;
      else if (dx && dy && this.world.walkable(x, y + dy)) dx = 0;
      else { if (dx) this.facing = dx; return; }
    }
    if (dx) this.facing = dx;
    this.tile = { x: x + dx, y: y + dy };
    this.move = { fx: p.x, fy: p.y, tx: (this.tile.x + 0.5) * B, ty: (this.tile.y + 0.72) * B, t: 0, dur: dx && dy ? STEP_MS * 1.3 : STEP_MS };
    this.follow(x, y, this.move.dur);
    this.fxMove(p.x, p.y, this.move.tx, this.move.ty, 'step');
  }

  /** The partner steps into the tile the player just left, in time with it. */
  private follow(x: number, y: number, dur: number, dash = false) {
    const f = this.partner;
    if (!f || (f.tile.x === x && f.tile.y === y)) return;
    if (x !== f.tile.x) f.facing = Math.sign(x - f.tile.x);
    f.tile = { x, y };
    f.move = { fx: f.unit.x, fy: f.unit.y, tx: (x + 0.5) * B, ty: (y + 0.72) * B, t: 0, dur, dash };
  }

  private stepPartner(dt: number) {
    const f = this.partner, m = f?.move;
    if (!f || !m) return;
    m.t += (dt * 1000) / m.dur;
    const t = Math.min(1, m.t), u = f.unit, s = B / 40, arc = m.dash ? 0 : Math.sin(Math.PI * t);
    u.x = lerp(m.fx, m.tx, t);
    u.y = lerp(m.fy, m.ty, t);
    this.placeUnit(u, arc * B * 0.16);
    u.sprite.scale.set(f.facing * s * (1 + 0.06 * arc), s * (1 - 0.05 * arc));
    if (m.t >= 1) f.move = null;
  }

  /** Where the camera heads: above the player's feet, and in a room held over its middle and kept inside it. */
  private cameraTarget(): Point {
    const px = this.player.x, py = this.player.y - B * 0.4, c = this.level.room?.camera;
    if (!c) return { x: px, y: py };
    const { width, height } = this.app.screen, scale = (height / (VIEW_TILES * B)) * this.zoom;
    const hw = width / 2 / scale, hh = height / 2 / scale, b = c.bounds, h = c.hold;
    let x = clamp(px, h.x0, h.x1), y = clamp(py, h.y0, h.y1);
    x = clamp(x, px - Math.max(0, hw - c.margin), px + Math.max(0, hw - c.margin));
    y = clamp(y, py - Math.max(0, hh - c.margin), py + Math.max(0, hh - c.margin));
    x = b.x1 - b.x0 <= 2 * hw ? (b.x0 + b.x1) / 2 : clamp(x, b.x0 + hw, b.x1 - hw);
    y = b.y1 - b.y0 <= 2 * hh ? (b.y0 + b.y1) / 2 : clamp(y, b.y0 + hh, b.y1 - hh);
    return { x, y };
  }

  private updateCamera(dt: number) {
    const k = 1 - Math.exp(-dt * 7), target = this.cameraTarget();
    this.cam.x += (target.x - this.cam.x) * k;
    this.cam.y += (target.y - this.cam.y) * k;
    const { width, height } = this.app.screen;
    const scale = (height / (VIEW_TILES * B)) * this.zoom;
    this.camera.scale.set(scale);
    this.camera.position.set(Math.round(width / 2 - (this.cam.x + this.fxShake.x) * scale), Math.round(height / 2 - (this.cam.y + this.fxShake.y) * scale));
  }

  private viewRect() {
    const s = this.camera.scale.x, { width, height } = this.app.screen;
    const x0 = -this.camera.position.x / s, y0 = -this.camera.position.y / s;
    return { x0: x0 - B, y0: y0 - B, x1: x0 + width / s + B, y1: y0 + height / s + 2 * B };
  }

  private animateUnits(dt: number) {
    for (const u of this.units) {
      if (u.entity?.sprite === 'altar') u.sprite.position.y = u.y - B * (0.08 + 0.05 * Math.cos(this.time * 1.6));
      // Each creature breathes at its own tempo, within 8% of the period, so neighbours drift in and out of step.
      else this.breathe(u, this.time / (BREATH_PERIOD * (0.92 + 0.016 * u.bob)));
    }
    if (!this.move) {
      this.player.sprite.scale.set(this.facing * (B / 40), B / 40);
      this.playerBreath += dt / (BREATH_PERIOD * 0.85);
      this.breathe(this.player, this.playerBreath);
    }
    const f = this.partner;
    if (f && !f.move) {
      f.unit.sprite.scale.set(f.facing * (B / 40), B / 40);
      f.breath += dt / (BREATH_PERIOD * 0.85);
      this.breathe(f.unit, f.breath);
    }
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
    if (found !== this.prompt) { this.prompt = found; this.callbacks.onPrompt(found); }
  }

  // ------------------------------------------------------------------ abilities

  /** Casts toward a tile if the ability is ready; returns whether it went off. */
  cast(ability: Ability, tile: Point, at?: Point): boolean {
    if (this.time < (this.readyAt.get(ability.id) ?? 0)) return false;
    const done = ability.kind === 'ground' ? this.castGround(ability, tile)
      : ability.kind === 'unit' ? this.castUnit(ability, tile, at)
      : ability.kind === 'attack' ? this.castAttack(ability, tile, at)
      : ability.kind === 'self' ? this.castSelf(ability)
      : this.dash(ability, tile);
    if (!done) return false;
    this.readyAt.set(ability.id, this.time + ability.cooldown);
    this.level.room?.cheer?.();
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

  private campAt(x: number, y: number): Unit | undefined {
    return this.units.find(u => u.entity && !u.dead && CAMPS.has(u.entity.sprite) && u.entity.x === x && u.entity.y === y);
  }

  /** Stars over a unit until the stun wears off; a second stun only extends it. */
  private stun(u: Unit) {
    if (u.dead) return;
    this.wake(u);
    const s = this.stuns.get(u);
    if (s) s.until = this.time + STUN_SECONDS;
    else this.stuns.set(u, { orbit: new StunOrbit(this.effectContext), until: this.time + STUN_SECONDS });
  }

  private updateStuns() {
    for (const [u, s] of this.stuns) {
      if (this.time >= s.until) { s.orbit.destroy(); this.stuns.delete(u); continue; }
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
      if (!e || u.dead || !CAMPS.has(e.sprite) || Math.max(Math.abs(e.x - x), Math.abs(e.y - y)) > range || !this.visible[e.y * w.width + e.x]) continue;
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
    this.effects.push({
      effect: ability.effect(this.effectContext, this.centre(this.player), this.centre(target)), t: 0,
      onImpact: () => { if (ability.damage) this.hit(target); if (ability.stun) this.stun(target); },
    });
    return true;
  }

  private castAttack(ability: AttackAbility, click: Point, at?: Point): boolean {
    const target = this.targetAt(ability.range, click, at);
    if (!target) return false;
    this.faceUnit(target);
    const stun = this.empowered, e = target.entity!;
    this.empowered = false;
    const effect = ability.effect ? ability.effect(this.effectContext, this.centre(this.player), this.centre(target)) : this.ram(e);
    this.effects.push({
      effect, t: 0,
      onImpact: () => {
        this.hit(target);
        if (stun) this.stun(target);
        if (ability.splash) for (const u of this.units)
          if (u !== target && u.entity && !u.dead && CAMPS.has(u.entity.sprite) && Math.max(Math.abs(u.entity.x - e.x), Math.abs(u.entity.y - e.y)) <= 1) this.hit(u);
      },
    });
    return true;
  }

  /** The visualiser's melee lunge: the player's body eases toward the target, then springs back. */
  private ram(to: Point): Effect {
    const c = MELEE_RAM, u = this.player, dx = (to.x - this.tile.x) * B * c.distance, dy = (to.y - this.tile.y) * B * c.distance;
    const place = (d: number) => {
      // A champion swapped mid-lunge is gone.
      if (u !== this.player) return;
      u.nudge = d ? { x: dx * d, y: dy * d } : undefined;
      this.positionUnit(u);
    };
    return {
      impactMs: c.impactMs,
      durationMs: c.impactMs + c.returnMs,
      sample: ms => place(ms <= c.impactMs ? (Math.max(0, ms) / c.impactMs) ** 2 : (1 - Math.min(1, (ms - c.impactMs) / c.returnMs)) ** 3),
      dispose: () => place(0),
    };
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
      h.shieldUntil = this.time + ability.shield.seconds;
    }
    const heal = ability.heal;
    this.effects.push({
      effect: ability.effect(this.effectContext, this.centre(caster, true), body), t: 0, owner: caster,
      onImpact: heal ? () => { const h = this.health(caster); h.hp = Math.min(1, h.hp + heal); } : undefined,
    });
    return true;
  }

  // ------------------------------------------------------------------ health

  private health(u: Unit) {
    return (u.health ??= { hp: 1, trail: 1, shield: 0, hitAt: -Infinity, shieldUntil: 0 });
  }

  /** A camp struck: it shakes, monsters flinch, and it loses a share of its health, dying at none. */
  private hit(u: Unit) {
    if (u.dead) return;
    this.wake(u);
    this.hits.set(u, this.time);
    this.hurt(u, CAMP_HIT);
    if (u.health!.hp > 0) return;
    u.dead = { at: this.time, unseen: 0 };
    this.world.vacate(u.entity!);
    this.stuns.get(u)?.orbit.destroy();
    this.stuns.delete(u);
  }

  /** Takes `amount` of max health, the shield absorbing first, down to `floor`. */
  private hurt(u: Unit, amount: number, floor = 0) {
    const h = this.health(u), absorbed = Math.min(h.shield, amount);
    h.shield -= absorbed;
    // Rounded, so eight eighths come to exactly none.
    h.hp = Math.max(floor, Math.round((h.hp - (amount - absorbed)) * 1e9) / 1e9);
    h.hitAt = this.time;
  }

  /** Hurts the player by a fraction of its max health, for testing heals. */
  hurtPlayer(amount = 0.5) { this.hurt(this.player, amount, Math.min(this.health(this.player).hp, 0.02)); }

  /** A dead camp fades out, then waits for its tile to stay out of sight before it returns at full health. */
  private updateDead(u: Unit, dt: number) {
    const d = u.dead!, e = u.entity!, fade = clamp(1 - (this.time - d.at) / DEATH_FADE, 0, 1);
    u.sprite.alpha = u.shadow.alpha = fade;
    u.sprite.visible = u.shadow.visible = fade > 0;
    if (u.bar) u.bar.view.visible = false;
    d.unseen = this.visible[e.y * this.world.width + e.x] ? 0 : d.unseen + dt;
    const taken = (t: Point) => t.x === e.x && t.y === e.y;
    if (fade > 0 || d.unseen < CAMP_RESPAWN || taken(this.tile) || (this.partner && taken(this.partner.tile))) return;
    u.dead = u.health = u.awake = undefined;
    u.sprite.alpha = u.shadow.alpha = 1;
    u.sprite.visible = u.shadow.visible = true;
    this.world.occupy(e);
  }

  private updateHealth(dt: number) {
    const w = this.world;
    for (const u of [...this.units, ...this.champions()]) {
      if (u.dead) { this.updateDead(u, dt); continue; }
      const h = u.health;
      if (!h) continue;
      if (h.shield && this.time >= h.shieldUntil) h.shield = 0;
      if (h.hp < 1 && this.time - h.hitAt >= RECOVER) h.hp = 1;
      const shown = settle(h, dt) && (!u.entity || !this.fogEnabled || !!this.visible[u.entity.y * w.width + u.entity.x]);
      if (!shown) { if (u.bar) u.bar.view.visible = false; continue; }
      if (!u.bar) {
        const camp = !!u.entity;
        u.bar = new HealthBar(this.atlases, camp ? HEALTH_BAR.campColor : HEALTH_BAR.teamColor, camp ? HEALTH_BAR.campDamageColor : HEALTH_BAR.championDamageColor);
        this.bars.addChild(u.bar.view);
      }
      u.bar.view.visible = true;
      u.bar.place(u.x + (u.nudge?.x ?? 0), u.y - (u.hop ?? 0) + (u.nudge?.y ?? 0), u.frame.anchorY);
      u.bar.draw(h);
    }
  }

  // ------------------------------------------------------------------ camps

  /** The player's bodies: the player, and Issac behind Cassi. */
  private champions(): Unit[] { return this.partner ? [this.player, this.partner.unit] : [this.player]; }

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
    for (const m of u.group ?? []) if (!m.dead && !m.awake && MONSTERS.has(m.entity!.sprite)) m.awake = { quiet: 0, fresh: true };
  }

  /**
   * The game's camp phase, once a round: each awake monster attacks the nearest champion in its range, the player
   * winning ties, unless stunned; one that has found nobody in range SLEEP_PHASES phases running falls asleep.
   */
  private updateCamps() {
    const round = Math.floor(this.time / ROUND);
    if (round === this.campRound) return;
    this.campRound = round;
    if (this.paused) return;
    const bodies = this.champions(), tiles = this.partner ? [this.tile, this.partner.tile] : [this.tile];
    for (const u of this.units) {
      const a = u.awake, e = u.entity!;
      if (!a || u.dead) continue;
      const range = MONSTER_STATS[e.sprite].range;
      let target: Unit | null = null, best = Infinity;
      for (const [i, t] of tiles.entries()) {
        const d = Math.max(Math.abs(t.x - e.x), Math.abs(t.y - e.y));
        if (d <= range && d < best) { best = d; target = bodies[i]; }
      }
      a.quiet = target || a.fresh ? 0 : a.quiet + 1;
      a.fresh = false;
      if (a.quiet >= SLEEP_PHASES) u.awake = undefined;
      else if (target && !this.stuns.has(u)) this.campAttack(u, target);
    }
  }

  /** A monster's attack on one of the player's bodies, which takes its Strength over the champion's base health. */
  private campAttack(u: Unit, target: Unit) {
    const name = target === this.player ? this.sprite : champion(this.champ)!.partner!;
    const damage = MONSTER_STATS[u.entity!.sprite].strength / BASE_HEALTH[name];
    this.effects.push({
      effect: CAMP_ATTACKS[u.entity!.sprite](this.effectContext, this.centre(u), this.centre(target, true)), t: 0, owner: target,
      onImpact: () => {
        if (this.dead) return;
        this.hits.set(target, this.time);
        this.hurt(target, damage);
        if (target.health!.hp <= 0) this.die(u);
      },
    });
  }

  /** Killed by `killer`: the game pauses behind the death screen. Cassi and Issac fall together. */
  private die(killer: Unit) {
    this.dead = true;
    this.setPaused(true);
    const c = champion(this.champ)!, monster = killer.entity!.sprite;
    this.deathScene?.view.destroy({ children: true });
    this.deathScene = new DeathScene(this.atlases, c.partner ? [c.sprite, c.partner] : [c.sprite], monster, VOID_COLOR, BREATH_PERIOD);
    this.app.stage.addChild(this.deathScene.view);
    this.callbacks.onDeath({ champion: this.champ, plural: !!c.partner, verb: VERBS[this.deaths++ % VERBS.length], monster: MONSTER_NAMES[monster] });
  }

  /** Back where the player started, at full health with every ability ready, and every monster asleep. */
  respawn() {
    if (!this.dead) return;
    this.dead = false;
    this.deathScene?.leave();
    if (this.level !== this.outdoor) this.switchLevel({ level: 'outdoor', ...this.spawn });
    this.move = this.queued = null;
    this.empowered = false;
    this.readyAt.clear();
    this.tile = { ...this.spawn };
    this.facing = 1;
    const old = this.player;
    this.player = this.addUnit(this.sprite, this.tile.x, this.tile.y);
    this.dropUnit(old);
    this.setPartner(champion(this.champ)!.partner);
    for (const u of this.units) u.awake = undefined;
    this.cam = { x: this.player.x, y: this.player.y - B * 0.4 };
    this.updateFov(true);
    this.updatePrompt();
    this.setPaused(false);
  }

  private get effectContext(): EffectContext {
    const w = this.world;
    return {
      atlases: this.atlases,
      layer: this.sorted,
      visible: p => !this.fogEnabled || !!this.visible[Math.round(p.y) * w.width + Math.round(p.x)],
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
    const hit = this.units.filter(u => u.entity && !u.dead && CAMPS.has(u.entity.sprite) && tiles.some(t => t.x === u.entity!.x && t.y === u.entity!.y));
    this.effects.push({
      effect: ability.effect(this.effectContext, origin, tiles), t: 0,
      onImpact: () => {
        for (const u of hit) { this.hit(u); if (ability.stun) this.stun(u); }
        for (const m of this.fx) m.impact?.(tiles);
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
    const camp = (x: number, y: number) => { const id = w.entityAt(x, y); return id >= 0 && (CAMPS.has(w.entities[id].sprite) || !!BUILDINGS[w.entities[id].sprite]); };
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
    if (!best || far(best) >= far(from)) return false;
    const p = this.player;
    if (best.x !== from.x) this.facing = Math.sign(best.x - from.x);
    this.tile = best;
    this.move = { fx: p.x, fy: p.y, tx: (best.x + 0.5) * B, ty: (best.y + 0.72) * B, t: 0, dur: DASH_MOTION.durationMs, dash: true };
    this.follow(from.x, from.y, DASH_MOTION.durationMs, true);
    this.fxMove(p.x, p.y, this.move.tx, this.move.ty, 'dash');
    const feet = (t: Point) => ({ x: t.x, y: t.y + 0.22 });
    this.effects.push({ effect: dashTrail(this.effectContext, p.frame, this.facing, feet(from), feet(best)), t: 0 });
    if (ability.slam) this.slam(best);
    return true;
  }

  /** Heart of Ruin's landing: the land around the tile, each struck onto the camp standing there or the ground. */
  private slam(at: Point) {
    const tiles: Point[] = [], targets: Origin[] = [], hit: Unit[] = [];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const t = { x: at.x + dx, y: at.y + dy };
      if ((!dx && !dy) || !this.world.isLand(t.x, t.y)) continue;
      const camp = this.campAt(t.x, t.y);
      if (camp) hit.push(camp);
      tiles.push(t);
      targets.push(camp ? this.centre(camp) : { ...t, offsetX: 0, offsetY: 0 });
    }
    this.effects.push({
      effect: ruinSlam(this.effectContext, tiles, targets), t: 0,
      onImpact: () => { for (const u of hit) { this.hit(u); this.stun(u); } },
    });
  }

  private updateEffects(dt: number) {
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const e = this.effects[i];
      e.t += dt * 1000;
      e.effect.sample(e.t);
      if (e.onImpact && e.t >= e.effect.impactMs) { e.onImpact(); e.onImpact = undefined; }
      if (e.t >= e.effect.durationMs) { e.effect.dispose(); this.effects.splice(i, 1); }
    }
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
      if (u.entity && MONSTERS.has(u.entity.sprite)) u.sprite.tint = done ? 0xffffff : age < 0.09 ? 0xff4a4a : age < 0.18 ? 0xff9a9a : 0xffffff;
      if (done) this.hits.delete(u);
    }
  }

  /** Tells the HUD when the champion changes or a cooldown passes one of its steps. */
  private updateAbilityHud() {
    const abilities = abilitiesFor(this.sprite);
    const steps = abilities.map(a => clamp(Math.ceil((((this.readyAt.get(a.id) ?? 0) - this.time) / a.cooldown) * COOLDOWN_STEPS), 0, COOLDOWN_STEPS));
    const shown = this.shown;
    if (shown && shown.character === this.sprite && shown.steps.every((v, i) => v === steps[i])) return;
    this.shown = { character: this.sprite, steps };
    this.callbacks.onAbilities(abilities.map((a, i) => ({ id: a.id, name: a.name, input: a.input, icon: a.icon, step: steps[i] })));
  }

  // ------------------------------------------------------------------ fog

  private updateFov(snap = false) {
    const w = this.world;
    if (!this.level.fog) { this.visible.fill(1); this.level.explored.fill(1); return; }
    this.visible.fill(0);
    computeFov(this.tile.x, this.tile.y, Math.ceil(SIGHT_RADIUS), (x, y) => !w.inBounds(x, y) || w.isWall(x, y), (x, y) => {
      if (!w.inBounds(x, y) || Math.hypot(x - this.tile.x, y - this.tile.y) > SIGHT_RADIUS) return;
      const i = y * w.width + x;
      this.visible[i] = 1;
      this.level.explored[i] = 1;
    });
    this.fog.retarget(this.level.explored, this.fogEnabled, snap);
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
      const g = new Graphics().rect(-1.5, -1.5, 3, 3).fill(name === 'gem-cluster' ? 0xff9df2 : 0xffd56a);
      g.rotation = Math.PI / 4;
      const s = { g, x: u.x + (Math.random() - 0.5) * B * 0.7, y: u.y - Math.random() * B * 0.9, life: 1, vy: -B * (0.25 + Math.random() * 0.3) };
      g.position.set(s.x, s.y);
      g.zIndex = u.y + 1;
      this.sorted.addChild(g);
      this.sparkles.push(s);
    }
    for (let i = this.sparkles.length - 1; i >= 0; i--) {
      const s = this.sparkles[i];
      s.life -= dt * 0.9;
      s.y += s.vy * dt;
      s.g.position.set(s.x, s.y);
      s.g.alpha = Math.sin(Math.PI * clamp(s.life, 0, 1));
      if (s.life <= 0) { s.g.destroy(); this.sparkles.splice(i, 1); }
    }
  }
}

