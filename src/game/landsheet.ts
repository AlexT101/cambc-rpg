import { BufferImageSource, Container, Geometry, GlProgram, Graphics, GraphicsContext, Matrix, Mesh, RendererType, Shader, Texture, TilingSprite, UniformGroup, type Renderer, type WebGLRenderer } from 'pixi.js';
import { B } from './foliage';
import { ART_RES } from './landmask';

/**
 * A tiling sheet drawn only over land, clipped by a texture of the land rather than a stencil mask: a coast stencil
 * draws the coast's thousands of rects twice a frame over all the land in view, where this is one quad.
 *
 * It draws what Pixi's batcher draws for a TilingSprite with the same settings, bit for bit: the same quad, UVs and
 * packed colour, worked out as the batcher works them out, and the same shader arithmetic, times the land's 0 or 1
 * (or, with `split`, what two such sheets drew, one of them on the land: see the constructor).
 * Its settings are those of `model`, a TilingSprite that is never drawn: its tiling, size, position (relative to the
 * render group this sheet is in, which it must be a direct child of), tint, alpha and blend mode.
 *
 * Only a device pixel whose centre lies on an art pixel's edge at the coast may come out on the other side of it
 * than the stencil's rect put it, the land's edge being found by a texel lookup rather than rasterised.
 */
export class LandSheet extends Mesh<Geometry, Shader> {
  private positions: Float32Array;
  private uvs: Float32Array;
  private color: Uint32Array;
  /** The quad worked out afresh each frame, uploaded only where it differs from what the buffers hold. */
  private readonly next = { positions: new Float32Array(8), uvs: new Float32Array(8) };

  /**
   * With `split`, an additive sheet draws in one pass what two did: one of alpha `split.land` on the land and one of
   * `split.all` everywhere (the model's own alpha 1), each rounded to the 8-bit target's levels as its own pass's
   * blend rounded it, so the sum lands on the same level the two passes left (where the GPU's blend rounds to the
   * nearest level, as GLES and D3D prefer, and the group's colour is white).
   */
  constructor(readonly model: TilingSprite, land: LandTexture, split?: { land: number; all: number }) {
    const texture = model.texture;
    // As the TilingSprite pipe sets it for a batched sheet.
    if (texture.source.style.addressMode !== 'repeat') {
      texture.source.style.addressMode = 'repeat';
      texture.source.style.update();
    }
    const positions = new Float32Array(8), uvs = new Float32Array(8), color = new Uint32Array(4);
    const geometry = new Geometry({
      attributes: {
        aPosition: { buffer: positions, format: 'float32x2' },
        aUV: { buffer: uvs, format: 'float32x2' },
        aColor: { buffer: color, format: 'unorm8x4' },
      },
      indexBuffer: new Uint32Array([0, 1, 2, 0, 2, 3]),
    });
    super({
      geometry,
      texture,
      shader: new Shader({
        glProgram: landProgram(),
        resources: { uTexture: texture.source, uLand: land.texture.source, landUniforms: land.uniforms, sheetUniforms: new UniformGroup({ uSplit: { value: new Float32Array(split ? [split.land, split.all] : [0, 0]), type: 'vec2<f32>' } }) },
      }),
    });
    this.positions = positions;
    this.uvs = uvs;
    this.color = color;
    this.onRender = () => this.sync();
  }

  /** The batcher's quad for `model`: `setPositions`, `setUvs` and `packAttributes` of Pixi 8.23, step for step. */
  private sync() {
    const s = this.model, texture = s.texture, p = this.next.positions, uv = this.next.uvs;
    const ax = s.anchor.x, ay = s.anchor.y;
    p[0] = -ax * s.width; p[1] = -ay * s.height;
    p[2] = (1 - ax) * s.width; p[3] = -ay * s.height;
    p[4] = (1 - ax) * s.width; p[5] = (1 - ay) * s.height;
    p[6] = -ax * s.width; p[7] = (1 - ay) * s.height;
    const uax = s.applyAnchorToTexture ? ax : 0, uay = s.applyAnchorToTexture ? ay : 0;
    uv[0] = uv[6] = -uax; uv[2] = uv[4] = 1 - uax;
    uv[1] = uv[3] = -uay; uv[5] = uv[7] = 1 - uay;
    const w = texture.frame.width, h = texture.frame.height;
    const t = s._tileTransform.matrix, m = SHARED;
    m.set(t.a * w / s.width, t.b * w / s.height, t.c * h / s.width, t.d * h / s.height, t.tx / s.width, t.ty / s.height);
    m.invert();
    for (let i = 0; i < 8; i += 2) {
      const x = uv[i], y = uv[i + 1];
      uv[i] = m.a * x + m.c * y + m.tx;
      uv[i + 1] = m.b * x + m.d * y + m.ty;
    }
    // Into the render group's space by the model's transform, as the batcher packs a sheet's vertices.
    s.updateLocalTransform();
    const g = s.localTransform;
    for (let i = 0; i < 8; i += 2) {
      const x = p[i], y = p[i + 1];
      p[i] = g.a * x + g.c * y + g.tx;
      p[i + 1] = g.d * y + g.b * x + g.ty;
    }
    // As a direct child of its render group's root packs its colour (the root's own reaches the shader as the group's).
    const alpha = s.alpha < 0 ? 0 : s.alpha > 1 ? 1 : s.alpha, color = bgr(s.tint) + ((alpha * 255 | 0) << 24);
    this.blendMode = s.blendMode;
    // Each buffer sent to the GPU only when it changes: a still view (or a hidden level's sheet) sends nothing. What
    // the GPU holds is always what the arrays hold, which Pixi uploads again after a lost context.
    if (changed(this.positions, p)) this.geometry.getBuffer('aPosition').update();
    if (changed(this.uvs, uv)) this.geometry.getBuffer('aUV').update();
    if (this.color[0] !== (color >>> 0)) { this.color.fill(color); this.geometry.getBuffer('aColor').update(); }
  }
}

/**
 * What draws `sheet` clipped to the land, for adding where it would go: a `LandSheet` of it where WebGL's batcher
 * draws such a sheet (always on WebGL2), which is what the sheet reproduces; otherwise, as on WebGL1 with a texture
 * whose sides aren't powers of two (which Pixi tiles in a shader of its own) or on WebGPU (which the sheet has no
 * program for), the sheet itself under a stencil of `coast`.
 */
export function clipToLand(sheet: TilingSprite, land: LandTexture, coast: GraphicsContext, renderer: Renderer): Container[] {
  if (landSheets(sheet.texture, renderer)) return [new LandSheet(sheet, land)];
  const mask = new Graphics(coast);
  sheet.mask = mask;
  return [mask, sheet];
}

/** Copies `next` into `held` if they differ anywhere, returning whether they did. */
function changed(held: Float32Array, next: Float32Array) {
  for (let i = 0; i < held.length; i++) if (held[i] !== next[i]) { held.set(next); return true; }
  return false;
}

/** Whether a `LandSheet` can draw a sheet of `texture` here (see `clipToLand`). */
export function landSheets(texture: Texture, renderer: Renderer) {
  const gl = renderer.type === RendererType.WEBGL ? (renderer as WebGLRenderer) : null;
  return !!gl && texture.textureMatrix.isSimple && (gl.context.supports.nonPowOf2wrapping || texture.source.isPowerOfTwo);
}

const SHARED = new Matrix();
const bgr = (rgb: number) => ((rgb & 0xff) << 16) | (rgb & 0xff00) | ((rgb >> 16) & 0xff);

/** The land on the art-pixel grid, 24 art pixels a texel (a bit each, RGB), for `LandSheet`. */
export interface LandTexture { texture: Texture; uniforms: UniformGroup }

/** Packs a land raster (1 for land, by art pixel, `width` x `height`) into a texture for `LandSheet`s. */
export function landTexture(solid: Uint8Array, width: number, height: number): LandTexture {
  const tw = Math.ceil(width / 24), data = new Uint8Array(tw * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) if (solid[y * width + x]) data[(y * tw + Math.floor(x / 24)) * 4 + Math.floor((x % 24) / 8)] |= 1 << (x % 8);
    for (let t = 0; t < tw; t++) data[(y * tw + t) * 4 + 3] = 255;
  }
  const texture = new Texture({ source: new BufferImageSource({ resource: data, width: tw, height, scaleMode: 'nearest', format: 'rgba8unorm' }) });
  const uniforms = new UniformGroup({
    uLandArt: { value: new Float32Array([width, height]), type: 'vec2<f32>' },
    uLandTexels: { value: new Float32Array([tw, height]), type: 'vec2<f32>' },
    uArtPixel: { value: B / ART_RES, type: 'f32' },
  });
  return { texture, uniforms };
}

let program: GlProgram | null = null;
function landProgram() {
  // The batcher's vertex and fragment work for one texture, in the same order, then the land's bit (or the split's
  // two passes).
  return program ??= GlProgram.from({
    name: 'land-sheet',
    vertex: `in vec2 aPosition;
in vec2 aUV;
in vec4 aColor;
out vec4 vColor;
out vec2 vUV;
out highp vec2 vWorld;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform vec4 uWorldColorAlpha;
void main(void) {
  mat3 worldTransformMatrix = uWorldTransformMatrix;
  mat3 modelMatrix = mat3(1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0);
  vec2 position = aPosition;
  vColor = vec4(1.);
  vColor *= vec4(aColor.rgb * aColor.a, aColor.a);
  vUV = aUV;
  vWorld = aPosition;
  mat3 modelViewProjectionMatrix = uProjectionMatrix * worldTransformMatrix * modelMatrix;
  gl_Position = vec4((modelViewProjectionMatrix * vec3(position, 1.0)).xy, 0.0, 1.0);
  vColor *= uWorldColorAlpha;
}`,
    // The land's lookup in highp, whatever the default: world pixels run to five figures.
    fragment: `in vec4 vColor;
in vec2 vUV;
in highp vec2 vWorld;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform highp sampler2D uLand;
uniform highp vec2 uLandArt;
uniform highp vec2 uLandTexels;
uniform highp float uArtPixel;
uniform vec2 uSplit;
float land(highp vec2 world) {
  highp vec2 p = floor(world / uArtPixel);
  if (p.x < 0.0 || p.y < 0.0 || p.x >= uLandArt.x || p.y >= uLandArt.y) return 0.0;
  highp float t = floor(p.x / 24.0), bit = p.x - t * 24.0, channel = floor(bit / 8.0);
  highp vec4 texel = texture(uLand, (vec2(t, p.y) + 0.5) / uLandTexels);
  highp float byte = floor((channel < 1.0 ? texel.r : channel < 2.0 ? texel.g : texel.b) * 255.0 + 0.5);
  // A byte over a power of two is a whole number or at least 1/128 short of one: the margin keeps exp2's few ulps out.
  return mod(floor(byte / exp2(bit - channel * 8.0) + 0.001), 2.0);
}
void main(void) {
  vec4 outColor;
  outColor = texture(uTexture, vUV);
  finalColor = outColor * vColor;
  float l = land(vWorld);
  if (uSplit.x + uSplit.y > 0.0) {
    // Two additive passes, each added to the 8-bit target and rounded there: on land, the land's and everywhere's.
    vec4 everywhere = floor(finalColor * uSplit.y * 255.0 + 0.5) / 255.0;
    finalColor = l > 0.5 ? floor(finalColor * uSplit.x * 255.0 + 0.5) / 255.0 + everywhere : everywhere;
  } else finalColor *= l;
}`,
  });
}
