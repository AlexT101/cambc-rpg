import { BufferImageSource, Container, GlProgram, Mesh, MeshGeometry, Shader, Texture, UniformGroup, type Renderer, type WebGLRenderer } from 'pixi.js';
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
/**
 * How far, in cells, a cell's cover reaches into the blurred mask: the blur's reach (its box passes span under 3
 * sigma) and the upscale's cell, with room to spare. A redraw recomputes this far round the cells that changed, from
 * cells as far again, so the redrawn region comes out as a redraw of the whole mask would, but for the canvas blur's
 * rounding, which shifts with the drawn area's size: a level or two of alpha on a few hundred of its pixels.
 */
const REACH = 5;

/**
 * Fog of war: a dark base with two layers of drifting mist, cut to a soft mask whose edge is broken up with
 * noise. It covers hidden land and spills over the void around it in a band that fades out a few tiles away, so
 * its outline doesn't give the coast away; as the coast is explored the band recedes with it.
 *
 * It draws in one pass, a quad over the view whose shader composes the base and the mists and cuts them to the mask,
 * rounding as the layers drawn into a texture and masked would. The mask is one byte a pixel, and only the part a
 * redraw changed goes up to the GPU.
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
  private small = document.createElement('canvas');
  private large = document.createElement('canvas');
  /** Per mask pixel, the static noise that frays the edge. */
  private grain: Float32Array;
  private mask: Uint8ClampedArray;
  private maskSource: BufferImageSource;
  /** The renderer takes a one-byte mask and its rects (WebGL2); else `mask4` mirrors it, four bytes a texel. */
  private webgl2: boolean;
  private mask4?: Uint8ClampedArray;
  /** The mask's pixels changed since the last upload, inclusive; empty when x0 > x1. */
  private ux0 = 0;
  private uy0 = 0;
  private ux1 = -1;
  private uy1 = -1;
  private mesh: Mesh<MeshGeometry, Shader>;
  private uniforms: UniformGroup;
  private textures: { uMask: BufferImageSource; uMistA: Texture['source']; uMistB: Texture['source'] };
  private dirty = true;
  /** The cells whose cover changed since the last redraw, inclusive; empty when x0 > x1. */
  private dx0 = 0;
  private dy0 = 0;
  private dx1 = -1;
  private dy1 = -1;
  private smallImage: ImageData;
  /** Per cell: land (fixed), hidden land, hidden land in the row two either side, and distance; for `retarget`. */
  private land: Uint8Array;
  private hidden: Uint8Array;
  private rows: Uint8Array;
  private dist: Float32Array;
  /** What the last `retarget` was computed from. */
  private explored = new Uint8Array(0);
  private enabled = false;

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
    this.small.width = this.gw;
    this.small.height = this.gh;
    this.smallImage = new ImageData(this.gw, this.gh);
    this.smallImage.data.fill(255);
    this.markAll();
    const LW = this.gw * S, LH = this.gh * S;
    this.large.width = LW;
    this.large.height = LH;
    // Static noise that frays the mask's edge into wisps.
    const gs = S * 1.3, grain = fbmGrid(Float64Array.from({ length: LW }, (_, x) => (x - world.origin.x * S) / gs), Float64Array.from({ length: LH }, (_, y) => (y - world.origin.y * S) / gs), 41, 3, new Float64Array(LW * LH));
    this.grain = new Float32Array(LW * LH);
    for (let i = 0; i < grain.length; i++) this.grain[i] = grain[i] - 0.5;
    this.mask = new Uint8ClampedArray(LW * LH);
    // One byte a texel needs WebGL2 (`r8unorm` is R8 and RED, which WebGL1 lacks). Elsewhere the mask is mirrored into
    // four bytes a texel, red read as before, and goes up whole when it changes, as the canvas it replaced did.
    this.webgl2 = (renderer as WebGLRenderer).context?.webGLVersion === 2;
    if (!this.webgl2) this.mask4 = new Uint8ClampedArray(LW * LH * 4).fill(255);
    this.maskSource = this.webgl2
      ? new BufferImageSource({ resource: this.mask, width: LW, height: LH, format: 'r8unorm', alphaMode: 'no-premultiply-alpha' })
      : new BufferImageSource({ resource: this.mask4!, width: LW, height: LH, format: 'rgba8unorm', alphaMode: 'no-premultiply-alpha' });

    const rect = this.parts.rect;
    this.uniforms = new UniformGroup({
      uMist: { value: new Float32Array(4), type: 'vec4<f32>' },
      uRect: { value: new Float32Array(4), type: 'vec4<f32>' },
      uMaskRect: { value: new Float32Array([rect.x, rect.y, rect.w, rect.h]), type: 'vec4<f32>' },
    });
    this.textures = { uMask: this.maskSource, uMistA: mistTexture(MISTS[0].seed, MISTS[0].threshold).source, uMistB: mistTexture(MISTS[1].seed, MISTS[1].threshold).source };
    const geometry = new MeshGeometry({ positions: new Float32Array(8), uvs: new Float32Array(8), indices: new Uint32Array([0, 1, 2, 0, 2, 3]) });
    this.mesh = new Mesh({ geometry, shader: this.shader(plainFragment, 'fog') });
    // Whatever the last redraws changed goes up before the fog draws.
    this.mesh.onRender = renderer => this.upload(renderer);
    parent.addChild(this.mesh);
  }

  /** A shader over the fog's quad, its uniforms and textures, for `fragment` (built on `FOG_COMMON`). */
  shader(fragment: string, name: string, extra: Record<string, UniformGroup> = {}) {
    return new Shader({
      glProgram: GlProgram.from({ vertex: FOG_VERTEX, fragment, name, preferredFragmentPrecision: 'highp' }),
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
   * nothing new changes no target, so it skips the work.
   */
  retarget(explored: Uint8Array, enabled: boolean, snap = false) {
    const last = this.explored;
    if (!snap && enabled === this.enabled && last.length === explored.length) {
      let i = 0;
      while (i < explored.length && explored[i] === last[i]) i++;
      if (i === explored.length) return;
    }
    if (last.length !== explored.length) this.explored = new Uint8Array(explored);
    else last.set(explored);
    this.enabled = enabled;
    const w = this.world, { gw, gh, land, hidden, rows, dist } = this;
    const t = this.target;
    t.fill(0);
    if (enabled) {
      const seen = (x: number, y: number) => w.inBounds(x, y) && explored[y * w.width + x] === 1;
      // Hidden land, and each cell's row neighbours two either side holding any, for the void's test below.
      for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
        const i = gy * gw + gx;
        hidden[i] = land[i] && !seen(gx - MARGIN, gy - MARGIN) ? 1 : 0;
      }
      for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
        let any = 0;
        for (let dx = Math.max(-2, -gx); dx <= 2 && gx + dx < gw; dx++) any |= hidden[gy * gw + gx + dx];
        rows[gy * gw + gx] = any;
      }
      const hiddenAt = (gx: number, gy: number) => gx >= 0 && gy >= 0 && gx < gw && gy < gh && hidden[gy * gw + gx] === 1;
      // Distance from hidden land and the void right round it, where the outline bulges past the tiles and
      // cliffs hang below them.
      dist.fill(1e9);
      for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
        const i = gy * gw + gx;
        if (land[i]) {
          if (hidden[i]) { t[i] = 1; dist[i] = 0; continue; }
          // Pad into explored land so the soft edge lies outside hidden tiles, more to the north, where
          // walls, grass and sprites on a hidden tile stick up.
          let pad = 0;
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++)
            if ((dx || dy) && hiddenAt(gx + dx, gy + dy)) pad = Math.max(pad, dy === 1 ? 0.8 : 0.55);
          t[i] = pad;
          continue;
        }
        // Hidden land within two tiles across, three up or two down.
        let near = 0;
        for (let dy = Math.max(-3, -gy); dy <= 2 && gy + dy < gh && !near; dy++) near = rows[i + dy * gw];
        if (near) { t[i] = 1; dist[i] = 0; }
      }
      chamfer(dist, gw, gh);
      // The band: unexplored void, fading with distance.
      for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
        const i = gy * gw + gx;
        if (t[i] > 0 || land[i] || seen(gx - MARGIN, gy - MARGIN)) continue;
        const v = clamp(1 - (dist[i] + this.wobble[i]) / BAND, 0, 1);
        t[i] = v * v * (3 - 2 * v);
      }
    }
    if (snap) { this.cover.set(t); this.markAll(); return; }
    const c = this.cover;
    for (let i = 0; i < t.length; i++) if (c[i] !== t[i]) this.ease(i);
  }

  /** Puts a cell on the list of those easing. */
  private ease(i: number) {
    if (this.inList[i]) return;
    this.inList[i] = 1;
    this.easing[this.nEasing++] = i;
  }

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

    const img = this.smallImage, data = img.data;
    for (let gy = sy0; gy <= sy1; gy++) for (let gx = sx0; gx <= sx1; gx++) {
      const i = gy * gw + gx;
      data[i * 4 + 3] = cover[i] * 255;
    }
    // Kept on the CPU, as the large canvas it is drawn into is: from a GPU canvas, every draw waited on a read back.
    const sctx = this.small.getContext('2d', { willReadFrequently: true })!;
    sctx.putImageData(img, 0, 0, sx0, sy0, sx1 - sx0 + 1, sy1 - sy0 + 1);

    // The large canvas only blurs: each redraw clears and redraws its region before reading it back.
    const X = rx0 * S, Y = ry0 * S, W = (rx1 - rx0 + 1) * S, H = (ry1 - ry0 + 1) * S;
    const lctx = this.large.getContext('2d', { willReadFrequently: true })!;
    lctx.save();
    lctx.beginPath();
    lctx.rect(X, Y, W, H);
    lctx.clip();
    lctx.clearRect(X, Y, W, H);
    lctx.filter = `blur(${BLUR}px)`;
    lctx.imageSmoothingEnabled = true;
    const sw = sx1 - sx0 + 1, sh = sy1 - sy0 + 1;
    lctx.drawImage(this.small, sx0, sy0, sw, sh, sx0 * S, sy0 * S, sw * S, sh * S);
    lctx.restore();
    // Fray the edge: push coverage around with the grain, then sharpen into wisps.
    const d = lctx.getImageData(X, Y, W, H).data, LW = this.large.width, { grain, mask } = this;
    for (let y = 0, i = 3; y < H; y++) {
      const row = (Y + y) * LW + X;
      for (let x = 0; x < W; x++, i += 4) {
        const a = d[i];
        if (a === 0 || a === 255) { mask[row + x] = a; continue; }
        const v = clamp((a / 255 + grain[row + x] * 0.4 - 0.5) / 0.75 + 0.5, 0, 1);
        mask[row + x] = v * v * (3 - 2 * v) * 255;
      }
    }
    const m4 = this.mask4;
    if (m4) for (let y = Y; y < Y + H; y++) for (let x = X; x < X + W; x++) m4[(y * LW + x) * 4] = mask[y * LW + x];
    if (this.ux0 > this.ux1) { this.ux0 = X; this.uy0 = Y; this.ux1 = X + W - 1; this.uy1 = Y + H - 1; }
    else {
      this.ux0 = Math.min(this.ux0, X); this.uy0 = Math.min(this.uy0, Y);
      this.ux1 = Math.max(this.ux1, X + W - 1); this.uy1 = Math.max(this.uy1, Y + H - 1);
    }
  }

  /**
   * Uploads the mask's changed rect. Binding the mask first creates its texture, uploading it whole, when it has none
   * (the first draw, after the context is lost, or once it has been collected while unused), so the rect after it
   * only repeats what that sent.
   */
  private upload(renderer: Renderer) {
    const r = renderer as WebGLRenderer, gl = r.gl, LW = this.large.width;
    // One byte a texel: rows aren't padded to 4. Set every frame and left so, since the mask's texture may be made
    // (uploaded whole) when it is next drawn, after a lost context or once collected; only compressed textures, which
    // set their own, need another alignment.
    if (this.webgl2) gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    if (this.ux0 > this.ux1) return;
    const x = this.ux0, y = this.uy0, w = this.ux1 - this.ux0 + 1, h = this.uy1 - this.uy0 + 1;
    this.ux0 = this.uy0 = 0;
    this.ux1 = this.uy1 = -1;
    // A rect of a wider buffer needs WebGL2's row length and source offset; without them the mirror goes up whole.
    if (!this.webgl2) { this.maskSource.update(); return; }
    // Bound through Pixi, on a unit it then knows holds the mask.
    r.texture.bindSource(Texture.EMPTY.source, 0);
    r.texture.bindSource(this.maskSource, 0);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, LW);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, w, h, gl.RED, gl.UNSIGNED_BYTE, this.mask, y * LW + x);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
  }
}

/** Two-pass chamfer distance (1 and sqrt 2 steps) in place: zeros are the sources. */
function chamfer(d: Float32Array, w: number, h: number) {
  const D = Math.SQRT2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    let v = d[i];
    if (x > 0) v = Math.min(v, d[i - 1] + 1);
    if (y > 0) {
      v = Math.min(v, d[i - w] + 1);
      if (x > 0) v = Math.min(v, d[i - w - 1] + D);
      if (x < w - 1) v = Math.min(v, d[i - w + 1] + D);
    }
    d[i] = v;
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x;
    let v = d[i];
    if (x < w - 1) v = Math.min(v, d[i + 1] + 1);
    if (y < h - 1) {
      v = Math.min(v, d[i + w] + 1);
      if (x < w - 1) v = Math.min(v, d[i + w + 1] + D);
      if (x > 0) v = Math.min(v, d[i + w - 1] + D);
    }
    d[i] = v;
  }
}
