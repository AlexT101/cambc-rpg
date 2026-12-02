import {
  Bounds, Container, defaultFilterVert, Filter, GlProgram, Matrix, Mesh, MeshGeometry, RenderTexture, Shader, Sprite, Texture, UniformGroup,
  type BLEND_MODES, type Renderer,
} from 'pixi.js';
import type { Atlases, Frame } from '../atlas';
import { B } from '../foliage';
import { bayer, FOOT_OFFSET, footSize, footTexture, glowTexture, pixelTexture, setPixel } from '../fx/pixel';
import { batchLift } from '../lift';
import { valueNoise } from '../noise';

/**
 * Night over a room: a light map one texel per art pixel, multiplied over everything under it, so light and dark
 * fall on the art's grid. It sums a cool ambient where the room has stone, the fires' warm light (a wash the room
 * bakes from them, and a pool round each that flickers), the shadows the fighters cast from the fires, and the
 * spells' faint light in their own hue. Spells draw in `effects`, over the dark, so they keep their colours; smoke
 * and other matter there is lit as the scene is, not drawn at day brightness.
 */

/**
 * Ambient over the stone: a cool slate, so the firelight reads warm against it. Its blue stays close to its green:
 * a violet ambient under orange firelight sums to pink.
 */
const AMBIENT = [0.22, 0.25, 0.31];
/** Firelight's ramp, from a pool's hot middle to its deep edge: yellow-orange, never red. */
export const FIRE_HOT = [1, 0.88, 0.62], FIRE_DEEP = [0.97, 0.68, 0.36];
/** Seconds night takes to fall or lift. */
const FALL = 2.6, LIFT = 3;
/** Spell light: how strong, at most, and how far it reaches round a sprite, in tiles. */
const SPELL_LIGHT = 0.34, SPELL_REACH = [0.45, 1.05];
/** The darkest a fighter's shadow from one fire gets, and how much longer than the fighter a shadow can run. */
const SHADOW = 0.55, SHADOW_STRETCH = [0.6, 3];
/** The darkest a fighter's footing gets: the shadow pooled under its feet, which the cast shadow runs out of. */
const FOOTING = 0.5;
/** Seconds a shadow takes to settle on a new direction, length and depth: steps and dashes don't swing it. */
const SHADOW_EASE = 0.45;
/** How much finer than the light map the fighters' bodies go over it (`lightFightersAtFeet`). */
const FINE = 4;
/** How much a fighter's own colours are lifted at full night, so it reads against the floor. */
const LIFT_FIGHTERS = 0.4;

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const rgb = (r: number, g: number, b: number) =>
  (Math.round(Math.min(1, r) * 255) << 16) | (Math.round(Math.min(1, g) * 255) << 8) | Math.round(Math.min(1, b) * 255);
const mix3 = (a: number[], b: number[], t: number) => [0, 1, 2].map(i => a[i] + (b[i] - a[i]) * t);

/** A fire's flicker round 1: two octaves of smooth noise, never a sine's even beat. */
export const flicker = (time: number, seed: number) =>
  1 + 0.28 * (valueNoise(time * 5.1, seed * 7.1, 41) - 0.5) + 0.12 * (valueNoise(time * 13.7, seed * 3.3, 43) - 0.5);

/**
 * A texture's light: its mean colour, weighted by alpha and raised to full brightness, and its chroma (0 for
 * grey). Light in the sprite's own hue, unwhitened, so it tints what it falls on rather than bleaching it.
 */
type Hue = { color: number[]; chroma: number };
/** By texture, weakly: spells make textures as they're cast, and each goes with its texture. */
const hues = new WeakMap<Texture, Hue | null>();
function hueOf(t: Texture): Hue | null {
  const known = hues.get(t);
  if (known !== undefined) return known;
  const src = t.source.resource as CanvasImageSource | undefined, f = t.frame;
  let out = { color: [1, 1, 1], chroma: 0 };
  if (src && f.width > 0 && f.height > 0) {
    const w = Math.min(32, Math.ceil(f.width)), h = Math.min(32, Math.ceil(f.height));
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    try {
      ctx.drawImage(src, f.x, f.y, f.width, f.height, 0, 0, w, h);
      const d = ctx.getImageData(0, 0, w, h).data;
      let r = 0, g = 0, b = 0, a = 0;
      for (let i = 0; i < d.length; i += 4) { const k = d[i + 3]; r += d[i] * k; g += d[i + 1] * k; b += d[i + 2] * k; a += k; }
      // A canvas not painted yet (a beam before its first draw): no light until its owner next paints it, rather than
      // read again every frame it shows clear.
      if (!a) {
        hues.set(t, null);
        // Painted again (or resized, which a repaint can do, instead of 'update'): read afresh.
        const again = () => { hues.delete(t); t.source.off('update', again); t.source.off('resize', again); };
        t.source.on('update', again);
        t.source.on('resize', again);
        return null;
      }
      const m = Math.max(r, g, b, 1), n = Math.min(r, g, b);
      out = { color: [r / m, g / m, b / m], chroma: (m - n) / m };
    } catch { /* an unreadable source lights white */ }
  }
  hues.set(t, out);
  return out;
}

/**
 * A fire's pool, one texel per art pixel: an ellipse `rx` by `ry` whose falloff is cut into flat, dithered bands,
 * hot at its middle and deepening to amber at its edge, as firelight does.
 */
export function fireTexture(rx: number, ry: number, bands = 7, power = 1.7): Texture {
  const w = rx * 2 + 1, h = ry * 2 + 1;
  return pixelTexture(w, h, img => {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const d = Math.hypot((x - rx) / rx, (y - ry) / ry);
      if (d >= 1) continue;
      const v = Math.pow(1 - d, power) * bands, step = Math.min(bands, Math.floor(v + bayer(x, y) - 0.5));
      if (step <= 0) continue;
      const k = step / bands, c = mix3(FIRE_DEEP, FIRE_HOT, k);
      setPixel(img, x, y, rgb(c[0], c[1], c[2]), Math.round(k * 255));
    }
  });
}

const liftFragment = `in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform float uLift;

void main(void) {
  vec4 s = texture(uTexture, vTextureCoord);
  if (s.a <= 0.0) { finalColor = s; return; }
  vec3 c = s.rgb / s.a;
  // Shadows rise most and highlights hardly at all: brighter, without washing out.
  vec3 lifted = 1.0 - (1.0 - c) * (1.0 - c);
  finalColor = vec4(mix(c, lifted, uLift) * s.a, s.a);
}`;

/**
 * A fighter's patch in the finer light map (`lightFightersAtFeet`): its body's silhouette, on the body's own mesh,
 * filled with the one texel of the light before the shadows (`lit`) under its feet, `uFeet`. Read on the GPU, as the
 * lamps, the spells and the sun put it there this frame: none of them is on the CPU.
 */
const patchVertex = `in vec2 aPosition;
in vec2 aUV;
out vec2 vUV;
out vec4 vColor;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform vec4 uWorldColorAlpha;
uniform mat3 uTransformMatrix;
uniform vec4 uColor;

void main(void) {
  vUV = aUV;
  vColor = uColor * uWorldColorAlpha;
  gl_Position = vec4((uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
}`;
const patchFragment = `in vec2 vUV;
in vec4 vColor;
out vec4 finalColor;
uniform sampler2D uSilhouette;
uniform sampler2D uLight;
uniform vec2 uFeet;

void main(void) {
  vec4 l = texture(uLight, uFeet);
  // As the overlay multiplies it in: what the texel doesn't cover lets the room through.
  finalColor = vec4(l.rgb + (1.0 - l.a), 1.0) * texture(uSilhouette, vUV).a * vColor;
}`;
let patchProgram: GlProgram | null = null;

/**
 * A fire for the light map: where its light comes from on the ground (world pixels), how bright it is now, and its
 * flicker (round 1), which stretches the shadows it throws as the flame sinks and shrinks them as it leaps.
 */
export interface FireLight { gx: number; gy: number; power: number; flick: number }
/**
 * A body in the room: its sprite, feet in world pixels, how far faded in, which way it faces, and whether it fights;
 * `key` is the body's own, the same each frame (its sprite), as two bodies of one champion share a frame.
 */
export interface LitBody { frame: Frame; x: number; y: number; alpha: number; flip: number; fighter: boolean; key?: object }

export interface Lamp { pool: Sprite; core: Sprite | null }

/** A frame's light in a room (`RoomLight.frame`): what throws the shadows, and how strongly the baked light shows. */
export interface LightFrame {
  /** The bodies in the light, which cast shadows and are lit at their feet: the room's fighters if not given. */
  bodies?: LitBody[];
  /** What throws the fighters' shadows. */
  fires: readonly FireLight[];
  /** How strongly the baked wash shows: 1 if not given. */
  wash?: number;
  /** The share of light falling on a point (world pixels) from straight above, in the fires' units: none if not given. */
  overhead?: (x: number, y: number) => number;
}

/** A dark room's light, as the room asks for it (`RoomContext.light`). */
export interface RoomLight {
  /** The room's stone in greys, the share of the ambient each pixel gets, clear where there is none. */
  ambient: HTMLCanvasElement;
  /** The fires' light baked over the ground, added as it is. */
  wash: HTMLCanvasElement | null;
  /** World pixels an art pixel. */
  px: number;
  /** The ambient's colour at full share: a cool slate if not given. */
  color?: readonly number[];
  /**
   * How a fighter's body is lit. 'feet' (the default): all over as the floor at its feet (`lightFightersAtFeet`), for a
   * room painted as solids from the front, where the light map behind a body is a bench's or a machine's face.
   * 'map': by the light map under each of its pixels, as the room around it is.
   */
  fighters?: 'feet' | 'map';
  /** Dark from the start (the default), or by day until the room calls `set`. */
  dark?: boolean;
  /**
   * This frame's light, asked for after the room's update, once everything in the room stands where it's drawn, just
   * before the light map is drawn; null draws none this frame (the cave with its lights out).
   */
  frame(): LightFrame | null;
}

/**
 * A fighter's patch in the finer light map: its silhouette's mesh in a container placed as its body is, the shader
 * that fills it, kept across its frames, and `feet`, the texel it reads (its uniform), once it has stood on the floor.
 */
interface Patch { patch: Container; mesh: Mesh<MeshGeometry, Shader> | null; part: Sprite | Mesh; frame: Frame; shader: Shader; feet: Float32Array; placed: boolean }

const CLEAR = [0, 0, 0, 0], WHITE = [1, 1, 1, 1];
const noOverhead = () => 0;

export class Night {
  /** Multiplied over the room: add between its sprites and its health bars. */
  readonly overlay: Sprite;
  /**
   * Spells' layer while it is dark, over the overlay. Its own render group: smoke, dust and spells come and go in it
   * every few frames, rebuilding only its own draw order, not the room's.
   */
  readonly effects = new Container({ isRenderGroup: true });
  /** For the fighters' bodies (`liftBody`): lifts their colours at night, drawn in their own batch where it can be. */
  readonly lift: Filter;
  private readonly rt: RenderTexture;
  private readonly lights = new Container();
  /** The light before any shadow falls: the ambient over the stone, the fires' wash and the lamps' pools. */
  private readonly lit = new Container();
  private readonly wash: Sprite | null = null;
  private readonly lamps = new Container();
  private readonly shades = new Container();
  /** What lights itself (the room's glass, the lamps' cores), over the shadows: nothing a body casts dims a light. */
  private readonly glass = new Container();
  /**
   * Light on the faces the room stands up (`face`): under the shadows as a lamp's pool, but not the floor's light, so a
   * body lit at its feet (`lightFightersAtFeet`) doesn't take a canvas's glow for the floor's.
   */
  private readonly faces = new Container();
  private readonly cores = new Container();
  /**
   * The fighters lit at their feet (`lightFightersAtFeet`): the light before the shadows (`lit`), read at the feet;
   * the light map again, finer, their bodies over it; and whatever stands in front of a body (`erasers`, by the sprite
   * or mesh each mirrors, with the layer it was found in) cut out of its patch.
   */
  private fine: {
    lit: RenderTexture; rt: RenderTexture; scene: Container; bodies: Map<Container, Patch>;
    erasers: Map<Sprite | Mesh, { e: Sprite | Mesh; layer: Container }>;
  } | null = null;
  private silhouettes = new Map<Frame, Texture>();
  /** A sprite body's silhouette as a quad, its own size, for its patch's mesh. */
  private quads = new Map<Texture, MeshGeometry>();
  /** Each frame's scratch, so the patches and erasers allocate nothing per body or piece. */
  private readonly live = new Set<Container>();
  private readonly used = new Set<Sprite | Mesh>();
  private readonly bodyBounds = new Bounds();
  private readonly pieceBounds = new Bounds();
  private readonly toLayer = new Matrix();
  private readonly pieceMatrix = new Matrix();
  private readonly dynamic = new Container();
  private pool: Sprite[] = [];
  private pooled = 0;
  private shadowPool: Sprite[] = [];
  private shadowed = 0;
  private soft = new Map<Frame, { texture: Texture; ax: number; ay: number }>();
  /** Each fighter's shadow as it eases toward where the light puts it, keyed by its body (`LitBody.key`, else its frame). */
  private cast = new Map<object, { dx: number; dy: number; stretch: number; alpha: number }>();
  /** The day's foot shadow by frame width (`footTexture`), so a fighter's needs no key built each frame. */
  private feet = new Map<number, Texture>();
  private readonly spellTexture = glowTexture(24, 24, 6, 1.8);
  private readonly ambientData: Uint8ClampedArray;
  private readonly washData: Uint8ClampedArray | null = null;
  private readonly w: number;
  private readonly h: number;
  private readonly frame: () => LightFrame | null;
  private readonly fighters: () => LitBody[];
  /** 0 by day, 1 at full night; `p` runs linearly toward `target`, the level eases. */
  level = 0;
  private p = 0;
  private target = 0;
  private delay = 0;

  private readonly px: number;
  private readonly ambientColor: readonly number[];

  /**
   * Built by `lightRoom`. `matter`: texture sources whose sprites in `effects` are lit, not lights (smoke, rubble, dash
   * afterimages), the effects atlas only when the sprite is grey; `fighters` the room's, for a frame that names none.
   */
  private constructor(
    private renderer: Renderer, spec: RoomLight, private matter: { always: unknown; grey: unknown }, fighters: () => LitBody[],
  ) {
    const { ambient, wash } = spec;
    this.px = spec.px;
    this.ambientColor = spec.color ?? AMBIENT;
    this.frame = spec.frame;
    this.fighters = fighters;
    const ambientColor = this.ambientColor, px = this.px;
    const w = (this.w = ambient.width), h = (this.h = ambient.height);
    this.rt = RenderTexture.create({ width: w, height: h, scaleMode: 'nearest' });
    this.overlay = new Sprite(this.rt);
    this.overlay.scale.set(px);
    this.overlay.blendMode = 'multiply';
    this.overlay.visible = false;
    const tex = Texture.from(ambient);
    tex.source.scaleMode = 'nearest';
    const stone = new Sprite(tex);
    stone.tint = rgb(ambientColor[0], ambientColor[1], ambientColor[2]);
    this.ambientData = ambient.getContext('2d')!.getImageData(0, 0, w, h).data;
    this.lit.addChild(stone);
    if (wash) {
      const t = Texture.from(wash);
      t.source.scaleMode = 'nearest';
      this.wash = new Sprite(t);
      this.wash.blendMode = 'add';
      this.washData = wash.getContext('2d')!.getImageData(0, 0, w, h).data;
      this.lit.addChild(this.wash);
    }
    this.shades.sortableChildren = false;
    this.lit.addChild(this.lamps);
    this.lights.addChild(this.lit, this.faces, this.shades, this.glass, this.cores, this.dynamic);
    this.effects.sortableChildren = true;
    this.lift = new Filter({
      glProgram: GlProgram.from({ vertex: defaultFilterVert, fragment: liftFragment, name: 'night-lift' }),
      resources: { liftUniforms: { uLift: { value: 0, type: 'f32' } } },
      resolution: 'inherit',
    });
    batchLift(this.lift, renderer);
  }

  /** Whether it is dark at all, or falling dark. */
  get on() { return this.target > 0 || this.level > 0; }

  set(on: boolean, instant = false, delay = 0) {
    this.target = on ? 1 : 0;
    this.delay = delay;
    if (instant) { this.p = this.level = this.target; this.delay = 0; }
  }

  /**
   * The room's glass, lit by itself: `canvas` one pixel per texel, opaque white where there is glass, clear elsewhere.
   * Drawn over the shadows, so a body's shadow never dims a tube or a screen.
   */
  selfLit(canvas: HTMLCanvasElement) {
    const t = Texture.from(canvas);
    t.source.scaleMode = 'nearest';
    this.glass.addChild(new Sprite(t));
  }

  /**
   * Each fighter lit all over as the floor at its feet, in place of the light map under its body: so a body standing
   * in front of a solid (the arcade's machines and desk) isn't shaded as the solid's face behind it. The light map is
   * one texel an art pixel, coarser than a character's pixels, so the bodies go over a copy of it FINE times finer
   * (still on the art grid, as nearest-scaled), each as its own mesh with its breath, so the edge falls on the body's.
   *
   * The floor's light is read where the light map holds it, on the GPU, but before the shadows: under the feet lie the
   * body's own footing and the root of its cast shadow, which would dim it all over. So here the light before them
   * (`lit`) is rendered on its own first, and the light map is that under the shadows; the spells' light goes in with
   * the lamps', under the shadows too, so a body standing in a spell's glow takes its hue.
   */
  private lightFightersAtFeet() {
    if (this.fine) return;
    const lit = RenderTexture.create({ width: this.w, height: this.h, scaleMode: 'nearest' });
    this.lights.removeChild(this.lit);
    this.lit.addChild(this.dynamic);
    this.lights.addChildAt(new Sprite(lit), 0);
    const rt = RenderTexture.create({ width: this.w, height: this.h, resolution: FINE, scaleMode: 'nearest' });
    // Drawn into a clear target by depth: each body's patch at its body's zIndex, then whatever stands in front of it
    // in the room erasing it there (`erase`), so a body behind the garage's engine or the lab's table doesn't light
    // them in its own outline. Last, the light map fills whatever no patch holds (`dst-over`, `registerDstOver`).
    const scene = new Container();
    scene.sortableChildren = true;
    const base = new Sprite(this.rt);
    base.blendMode = DST_OVER as BLEND_MODES;
    base.zIndex = Infinity;
    scene.addChild(base);
    this.overlay.texture = rt;
    this.fine = { lit, rt, scene, bodies: new Map(), erasers: new Map() };
    patchProgram ??= GlProgram.from({ vertex: patchVertex, fragment: patchFragment, name: 'night-patch', preferredFragmentPrecision: 'highp' });
  }

  /** A sprite body's silhouette as a mesh's quad: the sprite's own, at its corner. */
  private quad(sil: Texture): MeshGeometry {
    let g = this.quads.get(sil);
    if (!g) {
      const w = sil.width, h = sil.height;
      g = new MeshGeometry({ positions: new Float32Array([0, 0, w, 0, w, h, 0, h]), uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), indices: new Uint32Array([0, 1, 2, 0, 2, 3]) });
      this.quads.set(sil, g);
    }
    return g;
  }

  /** A frame in white, its own size: a body's silhouette, on the body's own mesh. */
  private silhouette(fr: Frame): Texture {
    const known = this.silhouettes.get(fr);
    if (known) return known;
    const f = fr.texture.frame, c = document.createElement('canvas');
    c.width = Math.ceil(f.width); c.height = Math.ceil(f.height);
    const ctx = c.getContext('2d')!;
    ctx.drawImage(fr.texture.source.resource as CanvasImageSource, f.x, f.y, f.width, f.height, 0, 0, c.width, c.height);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    const t = Texture.from(c);
    t.source.scaleMode = 'nearest';
    this.silhouettes.set(fr, t);
    return t;
  }

  /** Each fighter's body over the finer light map, in the light at its feet, where its sprite is now. */
  private lightBodies(bodies: LitBody[]) {
    const fine = this.fine!, live = this.live;
    live.clear();
    for (const b of bodies) {
      const body = b.key;
      if (!b.fighter || !(body instanceof Container) || !body.children[0]) continue;
      live.add(body);
      const part = body.children[0] as Sprite | Mesh;
      let p = fine.bodies.get(body);
      if (!p || p.frame !== b.frame || p.part !== part) {
        const sil = this.silhouette(b.frame);
        if (!p) {
          const feet = new UniformGroup({ uFeet: { value: new Float32Array(2), type: 'vec2<f32>' } });
          const shader = new Shader({ glProgram: patchProgram!, resources: { uSilhouette: sil.source, uLight: fine.lit.source, patchUniforms: feet } });
          const patch = new Container();
          fine.scene.addChild(patch);
          fine.bodies.set(body, (p = { patch, mesh: null, part, frame: b.frame, shader, feet: feet.uniforms.uFeet as Float32Array, placed: false }));
        }
        p.frame = b.frame; p.part = part;
        p.shader.resources.uSilhouette = sil.source;
        // The mesh's own geometry, shared: the silhouette breathes with the body.
        const geometry = part instanceof Mesh ? part.geometry : this.quad(sil);
        if (p.mesh?.geometry !== geometry) {
          p.mesh?.destroy();
          p.patch.addChild((p.mesh = new Mesh({ geometry, shader: p.shader })));
        }
      }
      const { patch, mesh } = p;
      mesh!.position.copyFrom(part.position);
      patch.position.set(body.position.x / this.px, body.position.y / this.px);
      patch.scale.set(body.scale.x / this.px, body.scale.y / this.px);
      patch.rotation = body.rotation;
      patch.visible = body.visible && b.alpha > 0;
      patch.alpha = b.alpha;
      patch.zIndex = body.zIndex;
      // Feet off the lit floor (out through a door, over nothing the room paints) keep reading the last floor's texel,
      // or the whole body would go as dark as the nothing under them. The floor is told from the nothing by what the
      // room paints there, its ambient and wash, which the CPU holds; the light read is all the light map's.
      const i = this.col(b.x), j = this.row(b.y), l = this.texelLight(i, j);
      if (!p.placed || ((l >> 16) & 255) + ((l >> 8) & 255) + (l & 255) >= 12) {
        p.feet[0] = (i + 0.5) / this.w; p.feet[1] = (j + 0.5) / this.h;
        p.placed = true;
      }
    }
    for (const [body, p] of fine.bodies) {
      if (live.has(body)) continue;
      p.patch.destroy({ children: true });
      p.shader.destroy();
      fine.bodies.delete(body);
    }
    this.eraseInFront();
  }

  /**
   * Mirrors, as erasers in the finer map, the sprites and meshes drawn in front of a lit body and over its bounds: each
   * sibling of the body in its sorted layer with a higher zIndex, its pieces placed as they are relative to the layer.
   */
  private eraseInFront() {
    const fine = this.fine!, used = this.used, bb = this.bodyBounds;
    used.clear();
    for (const [body, p] of fine.bodies) {
      const layer = body.parent;
      if (!layer || !p.patch.visible) continue;
      body.getBounds(false, bb);
      const z = body.zIndex;
      // Transforms as they stand this frame (`worldTransform` is last frame's until the room is drawn).
      layer.getGlobalTransform(this.toLayer, false).invert();
      for (const c of layer.children) {
        if (c === body || fine.bodies.has(c) || c.zIndex <= z || !this.overBody(c)) continue;
        this.mirror(c, layer, c.zIndex);
      }
    }
    for (const [c, r] of fine.erasers) {
      if (used.has(c)) continue;
      // Gone from the room (destroyed, or taken out of the layer, maybe kept for later): made again if it comes back.
      if (c.destroyed || !within(c, r.layer)) { r.e.destroy(); fine.erasers.delete(c); continue; }
      r.e.visible = false;
    }
  }

  /** Whether a piece's bounds, as it stands this frame, cross the body's (`bodyBounds`). */
  private overBody(c: Container) {
    const cb = c.getBounds(false, this.pieceBounds), bb = this.bodyBounds;
    return !(cb.maxX <= bb.minX || cb.minX >= bb.maxX || cb.maxY <= bb.minY || cb.minY >= bb.maxY);
  }

  /** The sprites and meshes of `c` over the body, each mirrored by its eraser at `z` (`eraseInFront`). */
  private mirror(c: Container, layer: Container, z: number) {
    if (!c.visible || c.alpha <= 0 || !c.renderable) return;
    if (!((c instanceof Sprite || c instanceof Mesh) && c.blendMode !== 'add')) {
      for (const k of c.children) this.mirror(k, layer, z);
      return;
    }
    if (!this.overBody(c)) return;
    const fine = this.fine!;
    let r = fine.erasers.get(c), e = r?.e;
    if (!r || !e || (c instanceof Mesh && (e as Mesh).geometry !== c.geometry)) {
      e?.destroy();
      e = c instanceof Mesh ? new Mesh({ geometry: c.geometry, texture: c.texture }) : new Sprite(c.texture);
      e.blendMode = 'erase';
      fine.scene.addChild(e);
      fine.erasers.set(c, (r = { e, layer }));
    }
    r.layer = layer;
    if (e.texture !== c.texture) e.texture = c.texture;
    if (e instanceof Sprite && c instanceof Sprite) e.anchor.copyFrom(c.anchor);
    // The piece relative to the layer, in the finer map's units (the layer's pixels over `px`).
    const m = this.pieceMatrix.appendFrom(c.getGlobalTransform(this.pieceMatrix, false), this.toLayer);
    m.a /= this.px; m.b /= this.px; m.c /= this.px; m.d /= this.px; m.tx /= this.px; m.ty /= this.px;
    e.setFromMatrix(m);
    e.zIndex = z;
    let alpha = 1;
    for (let q: Container | null = c; q && q !== layer; q = q.parent) alpha *= q.alpha;
    e.alpha = alpha;
    e.visible = true;
    this.used.add(c);
  }

  /** Light a face the room stands up gives itself (a lit sign, a canvas): added, as a lamp's pool, placed by its owner. */
  face(texture: Texture): Sprite {
    const s = new Sprite(texture);
    s.blendMode = 'add';
    this.faces.addChild(s);
    return s;
  }

  /** A fire's pool (from `fireTexture`), and its flame's own shape lit over the dark: its owner places both. */
  lamp(pool: Texture, core?: Texture): Lamp {
    const sprite = new Sprite(pool);
    sprite.anchor.set(0.5);
    sprite.blendMode = 'add';
    this.lamps.addChild(sprite);
    let c: Sprite | null = null;
    if (core) {
      // The fire lights itself: its own shape added over the dark, so the flame keeps its colours and nothing round
      // it shows a halo. Its owner keeps the texture and anchor in step with the flame's.
      c = new Sprite(core);
      c.blendMode = 'add';
      this.cores.addChild(c);
    }
    return { pool: sprite, core: c };
  }

  /** The light the ambient and the fires' wash give a point (world pixels), as a tint: for matter drawn over the dark. */
  lightAt(x: number, y: number): number {
    return this.texelLight(this.col(x), this.row(y));
  }

  /** The light map's column and row holding a point (world pixels): texel i covers [i, i + 1) art pixels. */
  private col(x: number) { return Math.max(0, Math.min(this.w - 1, Math.floor(x / this.px))); }
  private row(y: number) { return Math.max(0, Math.min(this.h - 1, Math.floor(y / this.px))); }

  /** `lightAt`, by texel. */
  private texelLight(i: number, j: number): number {
    const k = (j * this.w + i) * 4, a = this.ambientData[k + 3] / 255, s = this.ambientData[k] / 255;
    // Each channel as `1 - a + a * s * ambient + wash`, per channel rather than mapped: run per matter sprite and fighter
    // a frame, it allocates nothing.
    const am = this.ambientColor, wd = this.washData, wa = this.wash?.alpha ?? 1;
    return rgb(
      1 - a + a * s * am[0] + (wd ? (wd[k] / 255) * wa : 0),
      1 - a + a * s * am[1] + (wd ? (wd[k + 1] / 255) * wa : 0),
      1 - a + a * s * am[2] + (wd ? (wd[k + 2] / 255) * wa : 0),
    );
  }

  private light(x: number, y: number, r: number, color: number, alpha: number, flat = 1) {
    let s = this.pool[this.pooled];
    if (!s) {
      s = new Sprite(this.spellTexture);
      s.anchor.set(0.5);
      s.blendMode = 'add';
      this.dynamic.addChild(s);
      this.pool.push(s);
    }
    this.pooled++;
    s.visible = true;
    s.position.set(Math.round(x / this.px), Math.round(y / this.px));
    // r in world pixels; the texture's radius is 24 art pixels.
    s.scale.set(r / this.px / 24, (r * flat) / this.px / 24);
    s.tint = color;
    s.alpha = alpha;
  }

  /**
   * A frame's shadow, one texel per art pixel of the light map: its silhouette's coverage, blurred so only the body's
   * mass reads (not its hair or weapon), fading from the feet to the head's end, cut into dithered steps.
   */
  private softShadow(fr: Frame) {
    const known = this.soft.get(fr);
    if (known) return known;
    const r = B / 40 / this.px, pad = 3, f = fr.texture.frame, sw = Math.ceil(f.width), sh = Math.ceil(f.height);
    const c = document.createElement('canvas');
    c.width = sw; c.height = sh;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(fr.texture.source.resource as CanvasImageSource, f.x, f.y, f.width, f.height, 0, 0, sw, sh);
    const src = ctx.getImageData(0, 0, sw, sh).data;
    const w = Math.ceil(sw * r) + 2 * pad, h = Math.ceil(sh * r) + 2 * pad;
    let v = new Float32Array(w * h);
    // Each texel the share of the sprite pixels under it that are drawn.
    for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++)
      if (src[(y * sw + x) * 4 + 3] >= 128) v[(Math.floor(y * r) + pad) * w + Math.floor(x * r) + pad] += r * r;
    for (let pass = 0; pass < 3; pass++) {
      const out = new Float32Array(w * h);
      for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
        let t = 0;
        for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) t += v[(y + j) * w + x + i];
        out[y * w + x] = t / 9;
      }
      v = out;
    }
    let top = h;
    for (let i = 0; i < w * h && top === h; i++) if (v[i] > 0.05) top = Math.floor(i / w);
    const ay = fr.anchorY * r + pad, ax = fr.anchorX * r + pad, max = v.reduce((m, x) => Math.max(m, x), 0) || 1;
    const texture = pixelTexture(w, h, img => {
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const along = Math.max(0, Math.min(1, (ay - y) / Math.max(1, ay - top)));
        const k = Math.min(1, (v[y * w + x] / max) * 1.6) * (1 - 0.75 * along);
        const step = Math.min(4, Math.floor(k * 4 + bayer(x, y) - 0.5));
        if (step > 0) setPixel(img, x, y, 0x000000, Math.round((step / 4) * 255));
      }
    });
    const out = { texture, ax: ax / w, ay: ay / h };
    this.soft.set(fr, out);
    return out;
  }

  /**
   * A fighter's shadow: laid on the ground from its feet toward `(dx, dy)` (on screen, unit length), `stretch` times
   * its height. Multiplied into the light, so it takes that much of the light away.
   */
  private shadow(b: LitBody, dx: number, dy: number, stretch: number, alpha: number) {
    const soft = this.softShadow(b.frame);
    let s = this.shadowPool[this.shadowed];
    if (!s) {
      s = new Sprite();
      s.blendMode = 'multiply';
      this.shades.addChild(s);
      this.shadowPool.push(s);
    }
    this.shadowed++;
    s.visible = true;
    if (s.texture !== soft.texture) s.texture = soft.texture;
    s.anchor.set(soft.ax, soft.ay);
    // The texture's up turned to point along the shadow.
    s.rotation = Math.atan2(dy, dx) + Math.PI / 2;
    s.scale.set(b.flip, stretch);
    s.position.set(Math.round(b.x / this.px), Math.round(b.y / this.px));
    s.alpha = alpha * b.alpha;
    // Its footing, multiplied in with it, so the two read as one shadow.
    let f = this.shadowPool[this.shadowed];
    if (!f) {
      f = new Sprite();
      f.blendMode = 'multiply';
      f.anchor.set(0.5);
      this.shades.addChild(f);
      this.shadowPool.push(f);
    }
    this.shadowed++;
    f.visible = true;
    // The day's foot shadow, where the day draws it: the two hand over as night falls.
    let foot = this.feet.get(b.frame.width);
    if (!foot) { const { rx, ry } = footSize(b.frame.width); this.feet.set(b.frame.width, (foot = footTexture(rx, ry, 1))); }
    f.texture = foot;
    f.tint = 0x000000;
    f.anchor.set(0.5);
    f.rotation = 0;
    f.scale.set(1);
    f.position.set(Math.round((b.x + FOOT_OFFSET.x * B) / this.px), Math.round((b.y + FOOT_OFFSET.y * B) / this.px));
    f.alpha = FOOTING * b.alpha;
  }

  /**
   * A dark room's light (`RoomContext.light`): its overlay and spells' layer added to `over` (the overlay first; the
   * room adds what goes over them after, or between them before `effects`), dark from the start unless `spec` says
   * otherwise, its fighters lit at their feet unless it says 'map'. Its game steps it each frame: `fade` before the
   * room's update, `draw` after.
   */
  static lightRoom(renderer: Renderer, atlases: Atlases, over: Container, fighters: () => LitBody[], spec: RoomLight): Night {
    const matter = { always: atlases.sprite('characters', 'prism', 0).texture.source, grey: atlases.sprite('effects', 'smoke', 0).texture.source };
    const night = new Night(renderer, spec, matter, fighters);
    if (spec.dark ?? true) night.set(true, true);
    if ((spec.fighters ?? 'feet') === 'feet') night.lightFightersAtFeet();
    over.addChild(night.overlay, night.effects);
    return night;
  }

  /** Night falls or lifts by `dt`: before the room's update, which may read `level`. */
  fade(dt: number) {
    if (this.delay > 0) this.delay -= dt;
    else {
      const rate = dt / (this.target > this.p ? FALL : LIFT);
      this.p = this.target > this.p ? Math.min(this.target, this.p + rate) : Math.max(this.target, this.p - rate);
    }
    this.level = smooth(this.p);
    (this.lift.resources.liftUniforms as { uniforms: { uLift: number } }).uniforms.uLift = LIFT_FIGHTERS * this.level;
  }

  /**
   * The light map for this frame, from the room's `frame`: after the room's update, so the lamps, the pieces and the
   * bodies stand where they're drawn this frame.
   */
  draw(dt: number) {
    // Asked for first, whatever the light shows: the room may draw what goes with it there (the workshop's shafts).
    const frame = this.frame();
    if (!frame) return;
    // Again, in case the room set the night at once in its update.
    (this.lift.resources.liftUniforms as { uniforms: { uLift: number } }).uniforms.uLift = LIFT_FIGHTERS * this.level;
    const bodies = frame.bodies ?? this.fighters(), fires = frame.fires, washPower = frame.wash ?? 1, overhead = frame.overhead ?? noOverhead;
    this.overlay.visible = this.level > 0.001;
    if (!this.overlay.visible) return;
    this.overlay.alpha = this.level;
    if (this.wash) this.wash.alpha = washPower;

    // Each fighter throws one shadow, away from where its light comes from as a whole: each fire pulls it away
    // from itself as strongly as it lights the fighter, and the light from above (`overhead`, by the body's place)
    // pulls it in under the feet. Beside a brazier it runs long and dark away from it; in the middle, where the ring
    // of fires balances and the light falls from above, it gathers short and faint. It lengthens as the flames sink.
    this.shadowed = 0;
    const reach = (d: number) => 1 / (1 + (d / 4.5) ** 2);
    for (const b of bodies) {
      if (!b.fighter || b.alpha <= 0) continue;
      let vx = 0, vy = 0, total = 0, flick = 0;
      for (const f of fires) {
        // On the ground, where the floor's depth is unforeshortened.
        const gx = (b.x - f.gx) / B, gy = (b.y - f.gy) / 0.8 / B, d = Math.hypot(gx, gy) || 1, c = f.power * reach(d);
        vx += (c * gx) / d; vy += (c * gy) / d; total += c; flick += c * f.flick;
      }
      // Eased up: the rim's fires either side of the nearest cancel some of its pull, and the shadow should still read.
      const pull = Math.hypot(vx, vy), bias = (pull / Math.max(1e-3, total + overhead(b.x, b.y))) ** 0.6;
      if (pull < 1e-3) continue;
      // Back on screen: the floor's depth foreshortened, so a shadow thrown north or south shows shorter.
      const sx = vx / pull, sy = (vy / pull) * 0.8, fore = Math.hypot(sx, sy);
      const wdx = sx / fore, wdy = sy / fore;
      const wStretch = (SHADOW_STRETCH[0] + (SHADOW_STRETCH[1] - SHADOW_STRETCH[0]) * bias) * fore, wAlpha = SHADOW * (0.3 + 0.7 * bias);
      const key = b.key ?? b.frame;
      let c = this.cast.get(key);
      if (!c) this.cast.set(key, (c = { dx: wdx, dy: wdy, stretch: wStretch, alpha: wAlpha }));
      else {
        const e = 1 - Math.exp(-dt / SHADOW_EASE);
        c.dx += (wdx - c.dx) * e; c.dy += (wdy - c.dy) * e;
        c.stretch += (wStretch - c.stretch) * e; c.alpha += (wAlpha - c.alpha) * e;
      }
      const n = Math.hypot(c.dx, c.dy) || 1;
      // The flames' flicker still breathes in its length, gently.
      this.shadow(b, c.dx / n, c.dy / n, c.stretch * (1 + 0.5 * (1 - flick / total)), c.alpha);
    }
    for (let i = this.shadowed; i < this.shadowPool.length; i++) this.shadowPool[i].visible = false;
    // A body gone (a champion swapped out, a fighter fallen) takes its shadow's easing with it.
    if (this.cast.size > bodies.length) {
      const live = new Set(bodies.map(b => b.key ?? b.frame));
      for (const k of this.cast.keys()) if (!live.has(k)) this.cast.delete(k);
    }

    // Spells light what is round them, faintly and in their own hue: a light along each sprite's length, as wide as
    // it is tall. Matter drawn with them (smoke, rubble, afterimages) gives none, and is lit as the stone is.
    this.pooled = 0;
    for (const c of this.effects.children) {
      if (!(c instanceof Sprite)) continue;
      const t = c.texture, hue = t.source === this.matter.always ? null : hueOf(t);
      const matter = t.source === this.matter.always || (t.source === this.matter.grey && hue !== null && hue.chroma < 0.25);
      if (matter) {
        c.tint = this.level >= 1 ? this.lightAt(c.x, c.y) : mixLight(0xffffff, this.lightAt(c.x, c.y), this.level);
        continue;
      }
      if (!c.visible || c.alpha <= 0.02 || !hue) continue;
      const len = Math.abs(t.frame.width * c.scale.x), thick = Math.abs(t.frame.height * c.scale.y);
      const r = Math.max(SPELL_REACH[0] * B, Math.min(SPELL_REACH[1] * B, thick * 0.7 + 0.3 * B)), n = Math.min(6, Math.max(1, Math.round(len / (r * 2.2))));
      const cos = Math.cos(c.rotation), sin = Math.sin(c.rotation), color = rgb(hue.color[0], hue.color[1], hue.color[2]);
      const a = Math.min(1, c.alpha) * SPELL_LIGHT * (n > 1 ? 0.8 : 1);
      for (let i = 0; i < n; i++) {
        const f = n === 1 ? 0 : (i / (n - 1) - 0.5) * len * 0.85;
        if (this.pooled < 220) this.light(c.x + cos * f, c.y + sin * f, r, color, a);
      }
    }
    for (let i = this.pooled; i < this.pool.length; i++) this.pool[i].visible = false;

    // At-feet rooms: the light before the shadows first, then the light map, copied exactly into a clear target from
    // it, under the shadows. The patches read it this frame, in the finer map's pass after both.
    if (this.fine) this.renderer.render({ container: this.lit, target: this.fine.lit, clear: true, clearColor: WHITE });
    this.renderer.render({ container: this.lights, target: this.rt, clear: true, clearColor: this.fine ? CLEAR : WHITE });
    if (this.fine) {
      this.lightBodies(bodies);
      registerDstOver(this.renderer);
      this.renderer.render({ container: this.fine.scene, target: this.fine.rt, clear: true, clearColor: [0, 0, 0, 0] });
    }
  }
}

/**
 * A blend that draws only where the target is still clear: what is drawn goes under what is there (source times one
 * minus the target's alpha, plus the target). Pixi has none, but hands a mode it has no filter for straight to the GL
 * state's table, which it builds again on a new context: so it is put there before each use.
 */
const DST_OVER = 'dst-over';
function registerDstOver(renderer: Renderer) {
  const state = (renderer as unknown as { state?: { blendModesMap?: Record<string, number[]> } }).state;
  const gl = (renderer as unknown as { gl?: WebGLRenderingContext }).gl;
  if (gl && state?.blendModesMap && !state.blendModesMap[DST_OVER]) state.blendModesMap[DST_OVER] = [gl.ONE_MINUS_DST_ALPHA, gl.ONE];
}

/** Whether `c` is drawn under `layer`: no ancestor of it detached from the room. */
function within(c: Container, layer: Container) {
  for (let q = c.parent; q; q = q.parent) if (q === layer) return true;
  return false;
}

const ch = (c: number, s: number) => (c >> s) & 255;
const mixLight = (a: number, b: number, t: number) =>
  rgb((ch(a, 16) + (ch(b, 16) - ch(a, 16)) * t) / 255, (ch(a, 8) + (ch(b, 8) - ch(a, 8)) * t) / 255, (ch(a, 0) + (ch(b, 0) - ch(a, 0)) * t) / 255);
