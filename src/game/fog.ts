import { BufferImageSource, Container, GlProgram, Mesh, MeshGeometry, RenderTexture, Shader, Texture, UniformGroup, type Renderer, type TextureSource, type WebGLRenderer } from 'pixi.js';
import { blurAlpha, canvasBlurWorks } from './blur';
import { B } from './foliage';
import { clamp, fbm, fbmGrid, periodicFbm } from './noise';
import type { World } from './world';

const FOG_BASE = 0x171b22;
/** Mask pixels per tile. */
const S = 6;
/**
 * The two layers of mist over the base: tint, alpha, the world pixels one tile of their texture spans, and their
 * drift in world pixels a second.
 */
const MISTS = [
  { seed: 5, threshold: 0.45, tint: 0xaab4c6, alpha: 0.22, span: B * 14, drift: [7, 2.5] },
  { seed: 9, threshold: 0.5, tint: 0xc9d2e2, alpha: 0.14, span: B * 7, drift: [-11, 4] },
];

function mistTexture(seed: number, threshold: number): Texture {
  const N = 256, period = 4;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(N, N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const v = periodicFbm((x / N) * period, (y / N) * period, period, seed, 5);
    const a = clamp((v - threshold) / 0.3, 0, 1);
    const i = (y * N + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
    img.data[i + 3] = a * a * 255;
  }
  ctx.putImageData(img, 0, 0);
  const t = Texture.from(c);
  t.source.style.addressMode = 'repeat';
  return t;
}

const rgb = (c: number) => [(c >> 16) & 255, (c >> 8) & 255, c & 255].map(v => (v / 255).toFixed(9)).join(', ');
/** A mist's colour as a sprite tinted and faded by it draws: its alpha a byte, its colour premultiplied by it. */
const mistColor = (m: (typeof MISTS)[number]) => `vec4(vec3(${rgb(m.tint)}) * ${((m.alpha * 255) | 0) / 255}, ${((m.alpha * 255) | 0) / 255})`;

/** The fog's vertex stage: its quad in world pixels, and where each fragment falls on screen. */
export const FOG_VERTEX = `in vec2 aPosition;
out vec2 vWorld;
out vec2 vScreen;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
void main(void) {
  vec3 screen = uWorldTransformMatrix * uTransformMatrix * vec3(aPosition, 1.0);
  vWorld = aPosition;
  vScreen = screen.xy;
  gl_Position = vec4((uProjectionMatrix * screen).xy, 0.0, 1.0);
}`;

/**
 * What a fog fragment can ask for: `fogAt`, the fog's colour at a world point as the base and the two mists, drawn
 * one over another, leave it in an 8-bit target (each draw rounds to a byte), and `maskAt`, the mask's cover there.
 */
export const FOG_COMMON = `in vec2 vWorld;
in vec2 vScreen;
out vec4 finalColor;
uniform sampler2D uMask;
uniform sampler2D uMistA;
uniform sampler2D uMistB;
/** Each mist's offset in world pixels; the content's rect (x0, y0, x1, y1) and the mask's (x, y, w, h). */
uniform vec4 uMist;
uniform vec4 uRect;
uniform vec4 uMaskRect;

vec3 byte(vec3 c) { return floor(c * 255.0 + 0.5) / 255.0; }

vec3 fogAt(vec2 p) {
  vec3 c = vec3(${rgb(FOG_BASE)});
  vec4 a = ${mistColor(MISTS[0])} * texture(uMistA, (p - uMist.xy) / ${MISTS[0].span.toFixed(1)}).a;
  c = byte(a.rgb + c * (1.0 - a.a));
  vec4 b = ${mistColor(MISTS[1])} * texture(uMistB, (p - uMist.zw) / ${MISTS[1].span.toFixed(1)}).a;
  return byte(b.rgb + c * (1.0 - b.a));
}

float maskAt(vec2 p) { return texture(uMask, (p - uMaskRect.xy) / uMaskRect.zw).r; }
`;

/** The plain fog: the mask cuts it as a sprite mask would, by the premultiplied mask's red times its alpha. */
const plainFragment = `${FOG_COMMON}
void main(void) {
  float m = maskAt(vWorld);
  finalColor = m > 0.0 ? vec4(fogAt(vWorld), 1.0) * (m * m) : vec4(0.0);
}`;

/** Fog grid margin past the world, in tiles, so the band over the void isn't clipped at its edge. */
const MARGIN = 8;
/** The band over the void fades out this many tiles past hidden land (plus or minus the wobble). */
const BAND = 4.5;
const WOBBLE = 1.6;
/** The mask's blur, in its own pixels. */
const BLUR = S * 1.1;
/** WebGL1's fog, where the canvas can't blur: the scratch canvas its cells are drawn up on before the blur. */
let fogScratch: HTMLCanvasElement | null = null;
/**
 * How far, in cells, a cell's cover reaches into the blurred mask: the blur's reach (its box passes span under 3
 * sigma) and the upscale's cell, with room to spare. A redraw recomputes this far round the cells that changed, from
 * cells as far again, so the redrawn region comes out as a redraw of the whole mask would (on WebGL1's canvas, but for
 * the canvas blur's rounding, which shifts with the drawn area's size: a level or two of alpha on a few hundred of its
 * pixels).
 */
const REACH = 5;
/**
 * How far, in cells, a cell's target before the band reaches for hidden land (three rows up, two across or down, and
 * the pad's neighbours), so how far a tile explored changes it, and which cells the band's distances start from.
 */
const NEAR = 3;

/**
 * The mask's blur as the 2D canvas does it (Chrome's Skia, on a canvas read back, so on the CPU), measured against
 * it byte for byte: the cover drawn up S times with 4-bit bilinear weights (Skia's legacy bitmap filter), then a
 * Gaussian of sigma BLUR as three box blurs of width d = floor(BLUR * 3 * sqrt(2 pi) / 4 + 0.5) = 12, even, so two of
 * d offset half a pixel either way and one of d + 1, summed exactly and rounded to a byte with Skia's 32-bit fixed
 * point, across the rows first and then down the columns.
 */
const BOX = 12;
/** The three boxes as one kernel, `KERNEL[RADIUS + k]` the weight k pixels off, summing to `BOX * BOX * (BOX + 1)`. */
const KERNEL = (() => {
  const box = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => [a + i, 1] as [number, number]);
  const conv = (p: [number, number][], q: [number, number][]) => {
    const o = new Map<number, number>();
    for (const [i, a] of p) for (const [j, b] of q) o.set(i + j, (o.get(i + j) ?? 0) + a * b);
    return [...o].sort((a, b) => a[0] - b[0]);
  };
  return conv(conv(box(-BOX / 2, BOX / 2 - 1), box(-BOX / 2 + 1, BOX / 2)), box(-BOX / 2, BOX / 2)).map(([, w]) => w);
})();
const RADIUS = (KERNEL.length - 1) / 2;
/** Cells a row pass reads across: its kernel's span in cells, and the next for the last pixel's pair. */
const CELLS = Math.floor((2 * RADIUS + S - 1) / S) + 2;

/**
 * GLSL ES 3 (integers, `texelFetch`, float textures) for the blur's passes over the mask's pixels: `blurred(sum)`, a kernel's sum rounded to a byte as Skia rounds
 * it (multiplied by round(2^32 / 1872) = 35 * 2^16 + 560, plus a half, the top 32 bits of 64, in 32-bit pieces).
 */
const BLUR_COMMON = `#version 300 es
precision highp int;
precision highp sampler2D;
in vec2 vPos;
out vec4 finalColor;
const int K[${KERNEL.length}] = int[${KERNEL.length}](${KERNEL.join(', ')});
int blurred(int s) { return (s * 35 + ((s * 560) >> 16) + 32768) >> 16; }
`;

/** A blur pass's quad, in the mask's pixels. */
const BLUR_VERTEX = `#version 300 es
in vec2 aPosition;
out vec2 vPos;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
void main(void) {
  vPos = aPosition;
  gl_Position = vec4((uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
}`;

/**
 * The cover drawn up S times, then blurred along the row. A mask pixel's offset into its cell, (2x + 7) mod 12
 * twelfths (S = 6), gives the 4-bit weight 4n / 3, and the four cells' weights (16 - wx)(16 - wy), wx(16 - wy),
 * (16 - wx)wy and wx wy factor: each tap is two rows' exact sums over the cells under the kernel, fetched once.
 */
const rowFragment = (gw: number, gh: number, lw: number) => `${BLUR_COMMON}
uniform sampler2D uCover;
int cover(int x, int y) { return int(texelFetch(uCover, ivec2(clamp(x, 0, ${gw - 1}), clamp(y, 0, ${gh - 1})), 0).r * 255.0 + 0.5); }
/** The cell a mask pixel's upsampling starts from (its left or upper pair's first), and the 4-bit weight of the next. */
int cell(int x) { return (2 * x + 7) / 12 - 1; }
int weight(int x) { return 4 * (2 * x + 7 - 12 * (cell(x) + 1)) / 3; }
void main(void) {
  int x = int(vPos.x), y = int(vPos.y);
  int y0 = cell(y), wy = weight(y), base = cell(x - ${RADIUS});
  // The cells under the kernel, two rows.
  int top[${CELLS}], bottom[${CELLS}];
  for (int c = 0; c < ${CELLS}; c++) { top[c] = cover(base + c, y0); bottom[c] = cover(base + c, y0 + 1); }
  int s = 0;
  for (int k = -${RADIUS}; k <= ${RADIUS}; k++) {
    int u = x + k;
    if (u < 0 || u >= ${lw}) continue;
    int i = cell(u) - base, wx = weight(u);
    int a = ((top[i] * (16 - wx) + top[i + 1] * wx) * (16 - wy) + (bottom[i] * (16 - wx) + bottom[i + 1] * wx) * wy) >> 8;
    s += K[k + ${RADIUS}] * a;
  }
  finalColor = vec4(float(blurred(s)) / 255.0, 0.0, 0.0, 1.0);
}`;

/** Blurred down the column, then frayed with the grain as the CPU path does it (see `FogOfWar.redraw`). */
const columnFragment = (lh: number) => `${BLUR_COMMON}
uniform sampler2D uRows;
uniform sampler2D uGrain;
void main(void) {
  int x = int(vPos.x), y = int(vPos.y);
  int s = 0;
  for (int k = -${RADIUS}; k <= ${RADIUS}; k++) {
    int v = y + k;
    if (v < 0 || v >= ${lh}) continue;
    s += K[k + ${RADIUS}] * int(texelFetch(uRows, ivec2(x, v), 0).r * 255.0 + 0.5);
  }
  int a = blurred(s);
  float m = float(a);
  if (a > 0 && a < 255) {
    float v = clamp((float(a) / 255.0 + texelFetch(uGrain, ivec2(x, y), 0).r * 0.4 - 0.5) / 0.75 + 0.5, 0.0, 1.0);
    m = roundEven(v * v * (3.0 - 2.0 * v) * 255.0);
  }
  finalColor = vec4(m / 255.0, 0.0, 0.0, 1.0);
}`;

/**
 * The mask made on the GPU (WebGL2): the cover goes up as a byte a cell, the grain once as a float a mask pixel, and
 * a redraw renders the region it changed in two passes, along the rows into `rows` and down the columns into `mask`,
 * as the 2D canvas would have blurred and the CPU frayed it (but for float32's rounding, now and then a level on a
 * pixel). The canvas blurred on the CPU and was read back, most of a frame's work while the fog eased.
 */
class GpuMask {
  readonly mask: Texture;
  private readonly rows: Texture;
  private readonly cover: Uint8ClampedArray;
  private readonly coverSource: BufferImageSource;
  private readonly passes: { scene: Container; mesh: Mesh<MeshGeometry, Shader>; target: Texture }[];

  constructor(private renderer: Renderer, private gw: number, private gh: number, grain: Float32Array) {
    const LW = gw * S, LH = gh * S;
    this.cover = new Uint8ClampedArray(gw * gh);
    this.coverSource = new BufferImageSource({ resource: this.cover, width: gw, height: gh, format: 'r8unorm', alphaMode: 'no-premultiply-alpha', scaleMode: 'nearest' });
    const grainSource = new BufferImageSource({ resource: grain, width: LW, height: LH, format: 'r32float', alphaMode: 'no-premultiply-alpha', scaleMode: 'nearest' });
    this.rows = RenderTexture.create({ width: LW, height: LH, format: 'r8unorm', scaleMode: 'nearest' });
    // Sampled as the uploaded mask was: filtered.
    this.mask = RenderTexture.create({ width: LW, height: LH, format: 'r8unorm', scaleMode: 'linear' });
    const pass = (fragment: string, name: string, resources: Record<string, unknown>, target: Texture) => {
      const geometry = new MeshGeometry({ positions: new Float32Array(8), uvs: new Float32Array(8), indices: new Uint32Array([0, 1, 2, 0, 2, 3]) });
      const shader = new Shader({ glProgram: GlProgram.from({ vertex: BLUR_VERTEX, fragment, name, preferredFragmentPrecision: 'highp' }), resources });
      const mesh = new Mesh({ geometry, shader }), scene = new Container();
      scene.addChild(mesh);
      return { scene, mesh, target };
    };
    this.passes = [
      pass(rowFragment(gw, gh, LW), 'fog-mask-rows', { uCover: this.coverSource }, this.rows),
      pass(columnFragment(LH), 'fog-mask-columns', { uRows: this.rows.source, uGrain: grainSource }, this.mask),
    ];
  }

  /** Sets the cover of the cells in a rect, inclusive. */
  setCover(cover: Float32Array, x0: number, y0: number, x1: number, y1: number) {
    // A byte, rounded as the canvas's pixels were.
    const c = this.cover, gw = this.gw;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) c[y * gw + x] = cover[y * gw + x] * 255;
    // Goes up now (or, its texture made afresh after a lost context, whole): its rows aren't padded to 4 bytes. Left
    // so; only compressed textures, which set their own, need another alignment.
    const gl = (this.renderer as WebGLRenderer).gl;
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    this.coverSource.update();
  }

  /** Redraws the mask's pixels in the rect (x, y, w, h), from the cover as `setCover` left it. */
  draw(x: number, y: number, w: number, h: number) {
    const LH = this.gh * S;
    // Along the rows, as far up and down as the column pass reaches; then down the columns, in the rect itself.
    const ry0 = Math.max(0, y - RADIUS), ry1 = Math.min(LH, y + h + RADIUS);
    this.render(0, x, ry0, x + w, ry1);
    this.render(1, x, y, x + w, y + h);
  }

  private render(i: number, x0: number, y0: number, x1: number, y1: number) {
    const { scene, mesh, target } = this.passes[i], p = mesh.geometry.positions;
    p[0] = p[6] = x0; p[2] = p[4] = x1;
    p[1] = p[3] = y0; p[5] = p[7] = y1;
    mesh.geometry.getBuffer('aPosition').update();
    this.renderer.render({ container: scene, target, clear: false });
  }
}

/**
 * Fog of war: a dark base with two layers of drifting mist, cut to a soft mask whose edge is broken up with
 * noise. It covers hidden land and spills over the void around it in a band that fades out a few tiles away, so
 * its outline doesn't give the coast away; as the coast is explored the band recedes with it.
 *
 * It draws in one pass, a quad over the view whose shader composes the base and the mists and cuts them to the mask,
 * rounding as the layers drawn into a texture and masked would. The mask is one byte a pixel, redrawn only where it
 * changed: on the GPU (`GpuMask`) under WebGL2, else on the CPU through a 2D canvas, the changed part going up.
 */
export class FogOfWar {
  private gw: number;
  private gh: number;
  private cover: Float32Array;
  private target: Float32Array;
  private wobble: Float32Array;
  /** The cells still easing toward their targets, `easing[0..nEasing)`, each flagged in `inList`. */
  private easing: Int32Array;
  private nEasing = 0;
  private inList: Uint8Array;
  /** Per mask pixel, the static noise that frays the edge. */
  private grain: Float32Array;
  /** The mask made on the GPU (WebGL2), or else `cpu`'s. */
  private gpu?: GpuMask;
  /**
   * WebGL1's mask: blurred through 2D canvases, frayed into `mask` and mirrored into `mask4`, four bytes a texel (WebGL1
   * has no one-byte `r8unorm`), which goes up whole when it has changed.
   */
  private cpu?: {
    small: HTMLCanvasElement; large: HTMLCanvasElement; smallImage: ImageData;
    mask: Uint8ClampedArray; mask4: Uint8ClampedArray; source: BufferImageSource; changed: boolean;
  };
  private mesh: Mesh<MeshGeometry, Shader>;
  private uniforms: UniformGroup;
  private textures: { uMask: TextureSource; uMistA: TextureSource; uMistB: TextureSource };
  private dirty = true;
  /** The cells whose cover changed since the last redraw, inclusive; empty when x0 > x1. */
  private dx0 = 0;
  private dy0 = 0;
  private dx1 = -1;
  private dy1 = -1;
  /**
   * Per cell: land (fixed), hidden land, hidden land in the row two either side (both kept whole while the fog is on),
   * and distance (good only as far as the last `retarget` reached); for `retarget`.
   */
  private land: Uint8Array;
  private hidden: Uint8Array;
  private rows: Uint8Array;
  private dist: Float32Array;
  /** What the last `retarget` was computed from. */
  private explored = new Uint8Array(0);
  private enabled = false;
  /**
   * How many steps a cell in the band can lie from the nearest cell the band starts from: its distance is under BAND
   * less the least wobble, and each step adds at least 1. So a chamfer over a rect this much wider than a cell finds
   * its distance as the whole grid's would, to the bit; a path leaving the rect is too long to show.
   */
  private fadeSteps: number;

  constructor(private world: World, parent: Container, renderer: Renderer) {
    this.gw = world.width + 2 * MARGIN;
    this.gh = world.height + 2 * MARGIN;
    const n = this.gw * this.gh;
    this.cover = new Float32Array(n);
    this.target = new Float32Array(n);
    this.wobble = new Float32Array(n);
    this.easing = new Int32Array(n);
    this.inList = new Uint8Array(n);
    this.land = new Uint8Array(n);
    this.hidden = new Uint8Array(n);
    this.rows = new Uint8Array(n);
    this.dist = new Float32Array(n);
    for (let gy = 0; gy < this.gh; gy++) for (let gx = 0; gx < this.gw; gx++)
      this.land[gy * this.gw + gx] = world.isLand(gx - MARGIN, gy - MARGIN) ? 1 : 0;
    for (let gy = 0; gy < this.gh; gy++) for (let gx = 0; gx < this.gw; gx++)
      this.wobble[gy * this.gw + gx] = (fbm((gx - world.origin.x) / 3.5, (gy - world.origin.y) / 3.5, 77, 3) - 0.5) * 2 * WOBBLE;
    let least = 0;
    for (let i = 0; i < n; i++) least = Math.min(least, this.wobble[i]);
    this.fadeSteps = Math.floor(BAND - least) + 1;
    this.markAll();
    const LW = this.gw * S, LH = this.gh * S;
    // Static noise that frays the mask's edge into wisps.
    const gs = S * 1.3, grain = fbmGrid(Float64Array.from({ length: LW }, (_, x) => (x - world.origin.x * S) / gs), Float64Array.from({ length: LH }, (_, y) => (y - world.origin.y * S) / gs), 41, 3, new Float64Array(LW * LH));
    this.grain = new Float32Array(LW * LH);
    for (let i = 0; i < grain.length; i++) this.grain[i] = grain[i] - 0.5;
    let uMask: TextureSource;
    if ((renderer as WebGLRenderer).context?.webGLVersion === 2) {
      this.gpu = new GpuMask(renderer, this.gw, this.gh, this.grain);
      uMask = this.gpu.mask.source;
      // A lost context takes the mask's render textures' pixels with it: redrawn whole once it is back.
      renderer.runners.contextChange.add(this);
    } else {
      const small = Object.assign(document.createElement('canvas'), { width: this.gw, height: this.gh });
      const large = Object.assign(document.createElement('canvas'), { width: LW, height: LH });
      const smallImage = new ImageData(this.gw, this.gh), mask4 = new Uint8ClampedArray(LW * LH * 4).fill(255);
      smallImage.data.fill(255);
      const source = new BufferImageSource({ resource: mask4, width: LW, height: LH, format: 'rgba8unorm', alphaMode: 'no-premultiply-alpha' });
      this.cpu = { small, large, smallImage, mask: new Uint8ClampedArray(LW * LH), mask4, source, changed: false };
      uMask = source;
    }

    const rect = this.parts.rect;
    this.uniforms = new UniformGroup({
      uMist: { value: new Float32Array(4), type: 'vec4<f32>' },
      uRect: { value: new Float32Array(4), type: 'vec4<f32>' },
      uMaskRect: { value: new Float32Array([rect.x, rect.y, rect.w, rect.h]), type: 'vec4<f32>' },
    });
    this.textures = { uMask, uMistA: mistTexture(MISTS[0].seed, MISTS[0].threshold).source, uMistB: mistTexture(MISTS[1].seed, MISTS[1].threshold).source };
    const geometry = new MeshGeometry({ positions: new Float32Array(8), uvs: new Float32Array(8), indices: new Uint32Array([0, 1, 2, 0, 2, 3]) });
    this.mesh = new Mesh({ geometry, shader: this.shader(plainFragment, 'fog') });
    // WebGL1's mask goes up before the fog draws, if the last redraws changed it.
    this.mesh.onRender = () => { if (this.cpu?.changed) { this.cpu.changed = false; this.cpu.source.update(); } };
    parent.addChild(this.mesh);
  }

  /** A shader with the fog's uniforms and textures, for `fragment` (built on `FOG_COMMON`), over the fog's quad by default. */
  shader(fragment: string, name: string, extra: Record<string, UniformGroup | TextureSource> = {}, vertex = FOG_VERTEX) {
    return new Shader({
      glProgram: GlProgram.from({ vertex, fragment, name, preferredFragmentPrecision: 'highp' }),
      resources: { fogUniforms: this.uniforms, ...this.textures, ...extra },
    });
  }

  /**
   * For an effect that draws the fog its own way: the quad (set its `shader`, from `shader`), the uniforms the fog
   * sets each frame (`uRect`, the content's rect on screen, in world pixels) and the mask's rect in world pixels.
   */
  get parts() {
    return { mesh: this.mesh, uniforms: this.uniforms, rect: { x: -MARGIN * B, y: -MARGIN * B, w: this.gw * B, h: this.gh * B } };
  }

  /**
   * Recomputes each cell's target cover from what has been explored; `snap` skips the easing. A step that explores
   * nothing new changes no target, so it skips the work; one that explores a few tiles recomputes only the cells
   * whose target they can reach (`NEAR` and `fadeSteps`), as the whole grid would have them, `hidden` and `rows`
   * being kept whole from call to call. Snapping, turning the fog on or off, or a change spread far (the ward's
   * sight with the player's) recomputes the whole grid.
   */
  retarget(explored: Uint8Array, enabled: boolean, snap = false) {
    const last = this.explored, W = this.world.width, H = this.world.height, { gw, gh } = this;
    // The tiles explored since the last call, inclusive (empty when x0 > x1).
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    const same = !snap && enabled === this.enabled && last.length === explored.length;
    if (same) {
      for (let y = 0; y < H; y++) {
        const r = y * W;
        let a = 0, b = W - 1;
        while (a < W && explored[r + a] === last[r + a]) a++;
        if (a === W) continue;
        while (explored[r + b] === last[r + b]) b--;
        if (a < x0) x0 = a;
        if (b > x1) x1 = b;
        if (y0 > y) y0 = y;
        y1 = y;
      }
      if (x1 < 0) return;
    }
    if (last.length !== explored.length) this.explored = new Uint8Array(explored);
    else last.set(explored);
    this.enabled = enabled;
    const t = this.target, c = this.cover;
    if (!enabled) t.fill(0);
    else {
      // The cells whose target can change (o), and the cells their distances can come from (s).
      const K = this.fadeSteps, R = NEAR + K;
      const ox0 = Math.max(0, x0 + MARGIN - R), oy0 = Math.max(0, y0 + MARGIN - R);
      const ox1 = Math.min(gw - 1, x1 + MARGIN + R), oy1 = Math.min(gh - 1, y1 + MARGIN + R);
      const sx0 = Math.max(0, ox0 - K), sy0 = Math.max(0, oy0 - K), sx1 = Math.min(gw - 1, ox1 + K), sy1 = Math.min(gh - 1, oy1 + K);
      if (same && (sx1 - sx0 + 1) * (sy1 - sy0 + 1) * 4 < gw * gh) {
        this.hide(x0 + MARGIN, y0 + MARGIN, x1 + MARGIN, y1 + MARGIN);
        this.cover1(sx0, sy0, sx1, sy1, ox0, oy0, ox1, oy1);
        this.fade(ox0, oy0, ox1, oy1);
        // Elsewhere each cell's target is as it was, and one still apart from its cover is already easing.
        for (let gy = oy0; gy <= oy1; gy++) for (let i = gy * gw + ox0, e = gy * gw + ox1; i <= e; i++) if (c[i] !== t[i]) this.ease(i);
        return;
      }
      this.hide(0, 0, gw - 1, gh - 1);
      this.cover1(0, 0, gw - 1, gh - 1, 0, 0, gw - 1, gh - 1);
      this.fade(0, 0, gw - 1, gh - 1);
    }
    if (snap) { c.set(t); this.markAll(); return; }
    for (let i = 0; i < t.length; i++) if (c[i] !== t[i]) this.ease(i);
  }

  /** Hidden land in the cells of a rect, inclusive, and `rows` where that changes it: hidden land two either side. */
  private hide(x0: number, y0: number, x1: number, y1: number) {
    const { gw, land, hidden, rows, explored } = this, W = this.world.width, H = this.world.height;
    for (let gy = y0; gy <= y1; gy++) for (let gx = x0; gx <= x1; gx++) {
      const i = gy * gw + gx, x = gx - MARGIN, y = gy - MARGIN;
      hidden[i] = land[i] && !(x >= 0 && y >= 0 && x < W && y < H && explored[y * W + x] === 1) ? 1 : 0;
    }
    const rx0 = Math.max(0, x0 - 2), rx1 = Math.min(gw - 1, x1 + 2);
    for (let gy = y0; gy <= y1; gy++) for (let gx = rx0; gx <= rx1; gx++) {
      let any = 0;
      for (let dx = Math.max(-2, -gx); dx <= 2 && gx + dx < gw; dx++) any |= hidden[gy * gw + gx + dx];
      rows[gy * gw + gx] = any;
    }
  }

  /**
   * Over a rect (s), the cells the band's distances start from, and their distances; within a rect inside it (o), each
   * cell's target before the band: covered, padded or open.
   */
  private cover1(sx0: number, sy0: number, sx1: number, sy1: number, ox0: number, oy0: number, ox1: number, oy1: number) {
    const { gw, gh, land, hidden, rows, dist } = this, t = this.target;
    for (let gy = sy0; gy <= sy1; gy++) for (let gx = sx0; gx <= sx1; gx++) {
      const i = gy * gw + gx;
      // Distance from hidden land and the void right round it, where the outline bulges past the tiles and cliffs
      // hang below them. Explored land is padded so the soft edge lies outside hidden tiles.
      let p = 0, source = false;
      if (land[i]) {
        if (hidden[i]) { p = 1; source = true; }
        else p = pad(hidden, gw, gh, gx, gy);
      } else {
        // Hidden land within two tiles across, three up (its cliffs hang down) or two down (what stands on it rises).
        let near = 0, above = 0;
        for (let dy = Math.max(-3, -gy); dy <= 2 && gy + dy < gh && !near; dy++) { near = rows[i + dy * gw]; if (dy < 0) above = near; }
        // Right over explored land, with none hidden above: what stands on the land below (the player, a wall) rises
        // into this cell, so it is padded as that land is rather than covered.
        if (!near) p = 0;
        else if (!above && gy + 1 < gh && land[i + gw] && !hidden[i + gw]) p = pad(hidden, gw, gh, gx, gy);
        else { p = 1; source = true; }
      }
      dist[i] = source ? 0 : 1e9;
      if (gx >= ox0 && gx <= ox1 && gy >= oy0 && gy <= oy1) t[i] = p;
    }
    chamfer(dist, gw, sx0, sy0, sx1, sy1);
  }

  /** The band over a rect: unexplored void, fading with distance. */
  private fade(x0: number, y0: number, x1: number, y1: number) {
    const { gw, land, dist, wobble, explored } = this, t = this.target, W = this.world.width, H = this.world.height;
    for (let gy = y0; gy <= y1; gy++) for (let gx = x0; gx <= x1; gx++) {
      const i = gy * gw + gx, x = gx - MARGIN, y = gy - MARGIN;
      if (t[i] > 0 || land[i] || (x >= 0 && y >= 0 && x < W && y < H && explored[y * W + x] === 1)) continue;
      const v = clamp(1 - (dist[i] + wobble[i]) / BAND, 0, 1);
      t[i] = v * v * (3 - 2 * v);
    }
  }

  /** Puts a cell on the list of those easing. */
  private ease(i: number) {
    if (this.inList[i]) return;
    this.inList[i] = 1;
    this.easing[this.nEasing++] = i;
  }

  /** The renderer's context, lost and restored (or new). */
  contextChange() { this.markAll(); }

  private markAll() {
    this.dx0 = this.dy0 = 0;
    this.dx1 = this.gw - 1;
    this.dy1 = this.gh - 1;
    this.dirty = true;
  }

  private mark(gx: number, gy: number) {
    if (gx < this.dx0 || this.dx0 > this.dx1) this.dx0 = gx;
    if (gx > this.dx1) this.dx1 = gx;
    if (gy < this.dy0 || this.dy0 > this.dy1) this.dy0 = gy;
    if (gy > this.dy1) this.dy1 = gy;
    this.dirty = true;
  }

  /**
   * Opens the fog round a tile at once, fully at it and less with distance out to `r` tiles, so what lies round it
   * then eases open outward from it.
   */
  open(x: number, y: number, r: number) {
    for (let dy = -Math.ceil(r); dy <= r; dy++) for (let dx = -Math.ceil(r); dx <= r; dx++) {
      const gx = x + dx + MARGIN, gy = y + dy + MARGIN, d = Math.hypot(dx, dy) / r;
      if (gx < 0 || gy < 0 || gx >= this.gw || gy >= this.gh || d >= 1) continue;
      const i = gy * this.gw + gx, k = d * d * (3 - 2 * d);
      this.cover[i] = this.target[i] + (this.cover[i] - this.target[i]) * k;
      this.mark(gx, gy);
      this.ease(i);
    }
  }

  /** Eases each cell's cover toward its target; redraws the mask when it moves. */
  update(dt: number, time: number, view: { x0: number; y0: number; x1: number; y1: number }) {
    const x0 = Math.max(view.x0, -MARGIN * B), y0 = Math.max(view.y0, -MARGIN * B);
    const x1 = Math.max(x0, Math.min(view.x1, (this.gw - MARGIN) * B)), y1 = Math.max(y0, Math.min(view.y1, (this.gh - MARGIN) * B));
    const u = this.uniforms.uniforms, r = u.uRect as Float32Array;
    if (r[0] !== x0 || r[1] !== y0 || r[2] !== x1 || r[3] !== y1) {
      r[0] = x0; r[1] = y0; r[2] = x1; r[3] = y1;
      const p = this.mesh.geometry.positions;
      p[0] = p[6] = x0; p[2] = p[4] = x1;
      p[1] = p[3] = y0; p[5] = p[7] = y1;
      this.mesh.geometry.getBuffer('aPosition').update();
    }
    // The mists drift with time, fixed to the world as the view moves; whole tiles of their textures dropped.
    const m = u.uMist as Float32Array;
    for (let j = 0; j < 2; j++) {
      const { span, drift } = MISTS[j];
      m[2 * j] = (time * drift[0]) % span;
      m[2 * j + 1] = (time * drift[1]) % span;
    }
    this.uniforms.update();
    const k = 1 - Math.exp(-dt * 3.5), gw = this.gw, { cover, target, easing, inList } = this;
    let n = 0;
    for (let j = 0; j < this.nEasing; j++) {
      const i = easing[j], t = target[i], c = cover[i];
      if (c !== t) {
        const a = c + (t - c) * k;
        cover[i] = Math.abs(a - t) < 1e-3 ? t : a;
        this.mark(i % gw, (i / gw) | 0);
        if (cover[i] !== t) { easing[n++] = i; continue; }
      }
      inList[i] = 0;
    }
    this.nEasing = n;
    if (this.dirty) this.redraw();
  }

  /**
   * Redraws the mask round the cells that changed: the cover blurred up to the mask's size, its edge frayed with the
   * grain. Only that region is recomputed, as walking opens the fog a few tiles at a time.
   */
  private redraw() {
    this.dirty = false;
    const { gw, gh, cover } = this;
    if (this.dx0 > this.dx1) return;
    // The region to recompute, and the cells it is computed from.
    const rx0 = Math.max(0, this.dx0 - REACH), ry0 = Math.max(0, this.dy0 - REACH);
    const rx1 = Math.min(gw - 1, this.dx1 + REACH), ry1 = Math.min(gh - 1, this.dy1 + REACH);
    const sx0 = Math.max(0, rx0 - REACH), sy0 = Math.max(0, ry0 - REACH);
    const sx1 = Math.min(gw - 1, rx1 + REACH), sy1 = Math.min(gh - 1, ry1 + REACH);
    this.dx0 = this.dy0 = 0;
    this.dx1 = this.dy1 = -1;
    const X = rx0 * S, Y = ry0 * S, W = (rx1 - rx0 + 1) * S, H = (ry1 - ry0 + 1) * S;
    if (this.gpu) {
      this.gpu.setCover(cover, sx0, sy0, sx1, sy1);
      this.gpu.draw(X, Y, W, H);
      return;
    }

    const { small, large, smallImage: img, mask, mask4 } = this.cpu!, data = img.data;
    for (let gy = sy0; gy <= sy1; gy++) for (let gx = sx0; gx <= sx1; gx++) {
      const i = gy * gw + gx;
      data[i * 4 + 3] = cover[i] * 255;
    }
    // Kept on the CPU, as the large canvas it is drawn into is: from a GPU canvas, every draw waited on a read back.
    const sctx = small.getContext('2d', { willReadFrequently: true })!;
    sctx.putImageData(img, 0, 0, sx0, sy0, sx1 - sx0 + 1, sy1 - sy0 + 1);

    // The large canvas only blurs: each redraw clears and redraws its region before reading it back.
    const lctx = large.getContext('2d', { willReadFrequently: true })!;
    lctx.save();
    lctx.beginPath();
    lctx.rect(X, Y, W, H);
    lctx.clip();
    lctx.clearRect(X, Y, W, H);
    const sw = sx1 - sx0 + 1, sh = sy1 - sy0 + 1;
    if (canvasBlurWorks()) {
      lctx.filter = `blur(${BLUR}px)`;
      lctx.imageSmoothingEnabled = true;
      lctx.drawImage(small, sx0, sy0, sw, sh, sx0 * S, sy0 * S, sw * S, sh * S);
    } else {
      // Where the canvas draws a blur sharp (older Safari), the cells drawn up unblurred on a scratch canvas, their
      // alpha blurred in JavaScript, and the region put back.
      const TW = sw * S, TH = sh * S, scratch = (fogScratch ??= document.createElement('canvas'));
      if (scratch.width !== TW || scratch.height !== TH) Object.assign(scratch, { width: TW, height: TH });
      const tctx = scratch.getContext('2d', { willReadFrequently: true })!;
      tctx.clearRect(0, 0, TW, TH);
      tctx.imageSmoothingEnabled = true;
      tctx.drawImage(small, sx0, sy0, sw, sh, 0, 0, TW, TH);
      const t = tctx.getImageData(0, 0, TW, TH).data, a = new Uint8Array(TW * TH);
      for (let i = 0; i < TW * TH; i++) a[i] = t[i * 4 + 3];
      const soft = blurAlpha(a, TW, TH, BLUR), out = new ImageData(W, H), o = out.data, ox = X - sx0 * S, oy = Y - sy0 * S;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const k = (y * W + x) * 4;
        o[k] = o[k + 1] = o[k + 2] = 255;
        o[k + 3] = soft[(oy + y) * TW + ox + x];
      }
      lctx.putImageData(out, X, Y);
    }
    lctx.restore();
    // Fray the edge: push coverage around with the grain, then sharpen into wisps.
    const d = lctx.getImageData(X, Y, W, H).data, LW = large.width, grain = this.grain;
    for (let y = 0, i = 3; y < H; y++) {
      const row = (Y + y) * LW + X;
      for (let x = 0; x < W; x++, i += 4) {
        const a = d[i];
        if (a === 0 || a === 255) { mask[row + x] = a; continue; }
        const v = clamp((a / 255 + grain[row + x] * 0.4 - 0.5) / 0.75 + 0.5, 0, 1);
        mask[row + x] = v * v * (3 - 2 * v) * 255;
      }
    }
    for (let y = Y; y < Y + H; y++) for (let x = X; x < X + W; x++) mask4[(y * LW + x) * 4] = mask[y * LW + x];
    this.cpu!.changed = true;
  }
}

/**
 * The pad an explored cell takes from hidden land round it, more to the north, where walls, grass and sprites on a
 * hidden tile stick up: 0.8 with any in the row below, else 0.55 with any beside or above, else none.
 */
function pad(hidden: Uint8Array, gw: number, gh: number, gx: number, gy: number) {
  const i = gy * gw + gx, xa = gx > 0 ? -1 : 0, xb = gx < gw - 1 ? 1 : 0;
  if (gy + 1 < gh) for (let dx = xa; dx <= xb; dx++) if (hidden[i + gw + dx] === 1) return 0.8;
  if (gy > 0) for (let dx = xa; dx <= xb; dx++) if (hidden[i - gw + dx] === 1) return 0.55;
  return (xa && hidden[i - 1] === 1) || (xb && hidden[i + 1] === 1) ? 0.55 : 0;
}

/**
 * Two-pass chamfer distance (1 and sqrt 2 steps) in place over a rect of a grid `w` wide, inclusive, as if the grid
 * ended there: zeros are the sources.
 */
function chamfer(d: Float32Array, w: number, x0: number, y0: number, x1: number, y1: number) {
  const D = Math.SQRT2;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const i = y * w + x;
    let v = d[i];
    if (x > x0) v = Math.min(v, d[i - 1] + 1);
    if (y > y0) {
      v = Math.min(v, d[i - w] + 1);
      if (x > x0) v = Math.min(v, d[i - w - 1] + D);
      if (x < x1) v = Math.min(v, d[i - w + 1] + D);
    }
    d[i] = v;
  }
  for (let y = y1; y >= y0; y--) for (let x = x1; x >= x0; x--) {
    const i = y * w + x;
    let v = d[i];
    if (x < x1) v = Math.min(v, d[i + 1] + 1);
    if (y < y1) {
      v = Math.min(v, d[i + w] + 1);
      if (x < x1) v = Math.min(v, d[i + w + 1] + D);
      if (x > x0) v = Math.min(v, d[i + w - 1] + D);
    }
    d[i] = v;
  }
}
