import { Application, Container, Graphics, GraphicsContext, Sprite, Texture, TilingSprite } from 'pixi.js';
import { Atlases, type Frame } from './atlas';
import { B, Foliage } from './foliage';
import { FogOfWar } from './fog';
import { computeFov } from './fov';
import { bakeGround, groundKey, loadBakedGround, toCanvas, type BakedGround } from './ground';
import { clamp, lerp, periodicFbm } from './noise';
import { buildCliffs, buildWalls, buildWallShadows } from './terrain';
import { Body } from './breath';
import { ART_RES, CLIFF_ROWS, LandMask } from './landmask';
import { generateWorld, type Entity, type World } from './world';

const VOID_COLOR = 0x0d0e12;
/** Tiles visible top to bottom at zoom 1: well inside the 17-tile sight square. */
const VIEW_TILES = 11;
/** Sight is a circle, closer than the game's 17-tile square, so the fog shows on screen. */
const SIGHT_RADIUS = 6.5;
const STEP_MS = 180;
/** Seconds per breath for creatures standing still. */
const BREATH_PERIOD = 3.2;

export interface GameCallbacks {
  onStatus(status: string | null): void;
  onPrompt(entity: Entity | null): void;
  onInteract(entity: Entity): void;
}

interface Unit {
  entity?: Entity;
  sprite: Body;
  shadow: Graphics;
  frame: Frame;
  x: number;
  y: number;
  bob: number;
  extra?: Sprite;
}

export class Game {
  private app = new Application();
  private destroyed = false;
  private world!: World;
  private atlases!: Atlases;
  private foliage!: Foliage;
  private camera = new Container();
  private sorted = new Container();
  private shadows = new Container();
  private units: Unit[] = [];
  private player!: Unit;
  private zoom = 1;
  private cam = { x: 0, y: 0 };
  private keys = new Set<string>();
  private move: { fx: number; fy: number; tx: number; ty: number; t: number; dur: number } | null = null;
  private tile = { x: 0, y: 0 };
  private facing = 1;
  private time = 0;
  private paused = false;
  private prompt: Entity | null = null;
  private fog!: FogOfWar;
  exportGround?: () => { key: string; url: string }[];
  private explored!: Uint8Array;
  private visible!: Uint8Array;
  private fogEnabled = true;
  private clouds!: TilingSprite;
  private motes: { g: Graphics; x: number; y: number; vx: number; vy: number; phase: number; depth: number }[] = [];
  private sparkles: { g: Graphics; x: number; y: number; life: number; vy: number }[] = [];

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
    this.world = generateWorld(Number(params.get('seed') ?? 7));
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
    // For scripts/bake.mjs.
    this.exportGround = () => grounds.map((g, n) => ({ key: keys[n], url: toCanvas(g.image).toDataURL('image/webp', 0.92) }));
    if (this.destroyed) return;

    this.buildBackdrop();
    const stage = this.app.stage;
    stage.addChild(this.camera);

    for (const island of islands) this.camera.addChild(buildCliffs(this.world, land, island));
    const coast = this.coastline(land);
    const groundLayer = new Container();
    islands.forEach((island, n) => {
      const sprite = new Sprite(Texture.from(grounds[n].image));
      sprite.scale.set(B / grounds[n].texelsPerTile);
      sprite.position.set(island.x0 * B, island.y0 * B);
      groundLayer.addChild(sprite);
    });
    // A stencil keeps the coast's pixel steps crisp at any zoom, where the texture's own edge would blur.
    const groundMask = new Graphics(coast);
    groundLayer.mask = groundMask;
    this.camera.addChild(groundMask, groundLayer);

    this.camera.addChild(buildWallShadows(this.world));
    this.camera.addChild(this.shadows);
    this.buildClouds(coast);
    this.sorted.sortableChildren = true;
    this.camera.addChild(this.sorted);
    buildWalls(this.world, this.atlases, this.sorted);
    this.foliage = new Foliage(this.world, this.atlases, shrubImage, this.sorted);
    for (const e of this.world.entities) this.units.push(this.addUnit(e.sprite, e.x, e.y, e.flip, e));
    const at = params.get('at')?.split(',').map(Number);
    this.tile = at?.length === 2 && this.world.walkable(at[0], at[1]) ? { x: at[0], y: at[1] } : { ...this.world.start };
    this.player = this.addUnit('prism', this.tile.x, this.tile.y);
    this.cam = { x: this.player.x, y: this.player.y };
    this.buildFog();
    this.buildMotes();

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    this.app.ticker.add(t => this.update(t.deltaMS / 1000));
    this.updateFov(true);
    this.updatePrompt();
    this.callbacks.onStatus(null);
    (window as unknown as { game: Game }).game = this;
  }

  destroy() {
    this.destroyed = true;
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    try { this.app.destroy(true, { children: true }); } catch { /* not initialised yet */ }
  }

  setPaused(paused: boolean) { this.paused = paused; this.keys.clear(); }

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
    u.sprite.position.set(u.x, u.y - hop);
    u.sprite.zIndex = u.y;
    u.shadow.position.set(u.x + B * 0.06, u.y + B * 0.02);
    u.shadow.scale.set(1 - clamp(hop / B, 0, 0.5) * 0.6);
    if (u.extra) {
      u.extra.position.set(u.x, u.y);
      u.extra.zIndex = u.y - 0.5;
    }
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

  /** The islands' land on the art-pixel grid, the outline the ground is cut to, in runs along each row. */
  private coastline(land: LandMask): GraphicsContext {
    const g = new GraphicsContext();
    const px = B / ART_RES;
    for (const island of this.world.islands) {
      const W = island.width * ART_RES, H = island.height * ART_RES;
      const solid = land.raster(island.x0, island.y0, island.width, island.height + CLIFF_ROWS);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        if (!solid[y * W + x]) continue;
        const from = x;
        while (x + 1 < W && solid[y * W + x + 1]) x++;
        g.rect(island.x0 * B + from * px, island.y0 * B + y * px, (x + 1 - from) * px, px);
      }
    }
    return g.fill(0xffffff);
  }

  /** Slow cloud shadows drifting over the ground. */
  private buildClouds(coast: GraphicsContext) {
    const N = 256, period = 4;
    const c = document.createElement('canvas');
    c.width = c.height = N;
    const ctx = c.getContext('2d')!;
    const img = ctx.createImageData(N, N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const v = periodicFbm((x / N) * period, (y / N) * period, period, 11, 5);
      const a = clamp((v - 0.52) * 5, 0, 1);
      img.data[(y * N + x) * 4 + 3] = a * 255;
    }
    ctx.putImageData(img, 0, 0);
    this.clouds = new TilingSprite({ texture: Texture.from(c), width: this.world.width * B, height: this.world.height * B });
    this.clouds.tileScale.set(B * 16 / N);
    this.clouds.tint = 0x0a1408;
    this.clouds.alpha = 0.16;
    // Only over land.
    const mask = new Graphics(coast);
    this.camera.addChild(mask);
    this.clouds.mask = mask;
    this.camera.addChild(this.clouds);
  }

  private buildFog() {
    const n = this.world.width * this.world.height;
    this.explored = new Uint8Array(n);
    this.visible = new Uint8Array(n);
    this.fog = new FogOfWar(this.world, this.camera);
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
    if ((k === 'e' || k === ' ' || k === 'enter') && !e.repeat && !this.paused && this.prompt) {
      this.callbacks.onInteract(this.prompt);
      return;
    }
    if (k === '=' || k === '+') this.zoom = clamp(this.zoom * 1.15, 0.4, 2.5);
    if (k === '-') this.zoom = clamp(this.zoom / 1.15, 0.4, 2.5);
    if (k === 'f') { this.fogEnabled = !this.fogEnabled; this.updateFov(); }
    this.keys.add(k);
  };
  private onKeyUp = (e: KeyboardEvent) => this.keys.delete(e.key.toLowerCase());
  private onBlur = () => this.keys.clear();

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
    this.updateCamera(dt);
    this.animateUnits();
    const view = this.viewRect();
    this.foliage.update(this.time, dt, { x: this.player.x, y: this.player.y }, view);
    this.clouds.tilePosition.set(this.time * 9, this.time * 4);
    this.fog.update(dt, this.time, view);
    this.updateMotes(dt);
    this.updateSparkles(dt, view);
  }

  private stepPlayer(dt: number) {
    const p = this.player;
    if (this.move) {
      const m = this.move;
      m.t += (dt * 1000) / m.dur;
      const t = Math.min(1, m.t);
      p.x = lerp(m.fx, m.tx, t);
      p.y = lerp(m.fy, m.ty, t);
      const hop = Math.sin(Math.PI * t) * B * 0.16;
      this.placeUnit(p, hop);
      const s = B / 40;
      p.sprite.scale.set(this.facing * s * (1 + 0.06 * Math.sin(Math.PI * t)), s * (1 - 0.05 * Math.sin(Math.PI * t)));
      if (m.t >= 1) {
        this.move = null;
        this.updateFov();
        this.updatePrompt();
      }
      if (this.move) return;
    }
    if (this.paused) return;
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
    p.sprite.breathe(0);
    this.move = { fx: p.x, fy: p.y, tx: (this.tile.x + 0.5) * B, ty: (this.tile.y + 0.72) * B, t: 0, dur: dx && dy ? STEP_MS * 1.3 : STEP_MS };
  }

  private updateCamera(dt: number) {
    const k = 1 - Math.exp(-dt * 7);
    this.cam.x += (this.player.x - this.cam.x) * k;
    this.cam.y += (this.player.y - B * 0.4 - this.cam.y) * k;
    const { width, height } = this.app.screen;
    const scale = (height / (VIEW_TILES * B)) * this.zoom;
    this.camera.scale.set(scale);
    this.camera.position.set(Math.round(width / 2 - this.cam.x * scale), Math.round(height / 2 - this.cam.y * scale));
  }

  private viewRect() {
    const s = this.camera.scale.x, { width, height } = this.app.screen;
    const x0 = -this.camera.position.x / s, y0 = -this.camera.position.y / s;
    return { x0: x0 - B, y0: y0 - B, x1: x0 + width / s + B, y1: y0 + height / s + 2 * B };
  }

  private animateUnits() {
    for (const u of this.units) {
      if (u.entity?.sprite === 'altar') u.sprite.position.y = u.y - B * (0.08 + 0.05 * Math.cos(this.time * 1.6));
      else this.breathe(u, this.time / BREATH_PERIOD);
    }
    // The player holds its breath mid-step.
    if (!this.move) {
      this.player.sprite.scale.set(this.facing * (B / 40), B / 40);
      this.breathe(this.player, this.time / (BREATH_PERIOD * 0.85));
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
      if (e.label && Math.max(Math.abs(e.x - this.tile.x), Math.abs(e.y - this.tile.y)) <= 1) found = e;
    if (found !== this.prompt) { this.prompt = found; this.callbacks.onPrompt(found); }
  }

  // ------------------------------------------------------------------ fog

  private updateFov(snap = false) {
    const w = this.world;
    this.visible.fill(0);
    computeFov(this.tile.x, this.tile.y, Math.ceil(SIGHT_RADIUS), (x, y) => !w.inBounds(x, y) || w.isWall(x, y), (x, y) => {
      if (!w.inBounds(x, y) || Math.hypot(x - this.tile.x, y - this.tile.y) > SIGHT_RADIUS) return;
      const i = y * w.width + x;
      this.visible[i] = 1;
      this.explored[i] = 1;
    });
    this.fog.retarget(this.explored, this.fogEnabled, snap);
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
      if (name !== 'gem-cluster' && name !== 'gold-cluster') continue;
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

