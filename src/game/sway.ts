import {
  BufferImageSource, colorBitGl, compileHighShaderGlProgram, DefaultBatcher, generateTextureBatchBitGl,
  getBatchSamplersUniformGroup, roundPixelsBitGl, Shader, Texture, UniformGroup, type Renderer, type WebGLRenderer,
} from 'pixi.js';
import { activateTextureUnit, patchPixi } from './pixi-internals';

/**
 * Grass blades swayed on the GPU. Swaying every blade in view on the CPU (a skew, so a new transform and a repacked
 * quad, each frame) cost 1–2 ms a frame at 4x throttle. Here a blade's quad is packed once, upright, with its id in
 * the batch's per-vertex round-pixels field (which is otherwise 0 or 1), and the batch shader leans it about its root
 * by the same sway, from its parameters in a float texture and the time in a uniform. A blade the player presses or
 * that rustles is swayed on the CPU as before (its id taken back), so only the gusts and the idle sway move to the GPU.
 *
 * Every default batch draws with this shader: Pixi's own, plus the lean for a vertex whose field holds an id. Nothing
 * else ever has one, so it draws as before. Without WebGL2 (float textures in the vertex shader) no blade gets an id.
 */

/**
 * The texture unit the blades' parameters are bound to: the first past every batch's own, which take units 0 to the
 * renderer's batchable count less one. That count is 16 on some GPUs and 32 on others (most desktop NVIDIA and AMD
 * cards, SwiftShader): a fixed 16 was taken by any batch of more than 16 textures there, and every blade then read
 * zeros, leaning about the world's top edge so the gusts slid whole fields of grass hundreds of pixels sideways.
 */
const unitOf = (renderer: Renderer) => renderer.limits.maxBatchableTextures;
/** Blades a texture row, two texels each. */
const ROW = 1024;
/** Ids start past the field's 0 (as is) and 1 (round to pixels). */
export const FIRST_ID = 2;
/** At most this many: the field is 16 bits. */
export const MAX_BLADES = 65536 - FIRST_ID;

const swayBit = {
  name: 'blade-sway-bit',
  vertex: {
    header: /* glsl */ `
      uniform sampler2D uBlades;
      // x: the gusts' wave, as an angle; y: seconds since the phases' epoch; zw: one texel.
      uniform vec4 uSway;
    `,
    start: /* glsl */ `
      if (aTextureIdAndRound.x >= ${FIRST_ID}.0) {
        float id = aTextureIdAndRound.x - ${FIRST_ID}.0, row = floor(id / ${ROW}.0), col = (id - row * ${ROW}.0) * 2.0;
        // Root's y, amplitude, speed (cycles a second), where the wave reaches it; its phase at the epoch, in cycles.
        vec4 p = texture2D(uBlades, vec2(col + 0.5, row + 0.5) * uSway.zw);
        float phase = texture2D(uBlades, vec2(col + 1.5, row + 0.5) * uSway.zw).x;
        float wave = sin(uSway.x - p.w);
        float gust = wave > 0.0 ? 1.0 + 2.2 * pow(wave, 4.0) : 1.0;
        float skew = p.y * gust * sin((phase + uSway.y * p.z) * 6.283185307179586) + 0.03 * (gust - 1.0);
        // As Pixi's skew.x leans a sprite about its anchor: x by sin, y by cos of the skew, times the height above it
        // (negative, above the root, so a positive skew leans the tip left, as on the CPU).
        float h = position.y - p.x;
        position = vec2(position.x + sin(skew) * h, p.x + cos(skew) * h);
      }
    `,
  },
};

const uniforms = new UniformGroup({
  uSway: { value: new Float32Array(4), type: 'vec4<f32>' },
  // Set to the unit (`unitOf`) when the blades' texture is made.
  uBlades: { value: 0, type: 'i32' },
});

const shaders = new Map<number, Shader>();
function swayShader(maxTextures: number) {
  let s = shaders.get(maxTextures);
  if (!s) {
    const glProgram = compileHighShaderGlProgram({
      name: 'batch-sway',
      bits: [colorBitGl, generateTextureBatchBitGl(maxTextures), roundPixelsBitGl, swayBit],
    });
    s = new Shader({ glProgram, resources: { batchSamplers: getBatchSamplersUniformGroup(maxTextures), sway: uniforms } });
    // As Pixi's DefaultShader has, for the batcher's check of its texture count (`_updateMaxTextures`).
    (s as Shader & { maxTextures: number }).maxTextures = maxTextures;
    shaders.set(maxTextures, s);
  }
  return s;
}

/**
 * The program every default batch will draw with on this renderer (made now if not yet, the one the batchers then
 * find), for `prewarm.ts` to link its sources ahead of Pixi; null where the blades can't sway on the GPU.
 */
export const swayProgram = (renderer: Renderer) =>
  SwayTexture.supported(renderer) ? swayShader(renderer.limits.maxBatchableTextures).glProgram : null;

/**
 * Pixi's default batchers draw with the sway shader once `SwayTexture` is made: every batcher, made before or after,
 * as the shader is looked up on the prototype each time a batch starts. Pixi's own shader is kept, for until then.
 */
let enabled = false;
patchPixi('DefaultBatcher.prototype.shader (sway.ts)', () => Object.defineProperty(DefaultBatcher.prototype, 'shader', {
  configurable: true,
  get(this: { _pixiShader: Shader & { maxTextures: number } }) { return enabled && this._pixiShader ? swayShader(this._pixiShader.maxTextures) : this._pixiShader; },
  set(this: { _pixiShader: Shader }, v: Shader) { this._pixiShader = v; },
}));

export interface SwayParams { y: number; amplitude: number; speed: number; timeOffset: number; waveAt: number }

/** The blades' parameters on the GPU, and the uniforms that move them. */
export class SwayTexture {
  private source: BufferImageSource;
  private texture: Texture;
  private data: Float32Array;
  /** The phases' epoch, in game seconds: they are stored as of then, so the shader's arithmetic stays small. */
  private epoch = -Infinity;
  private unit: number;

  constructor(private renderer: Renderer, private blades: SwayParams[]) {
    const rows = Math.ceil(blades.length / ROW);
    this.data = new Float32Array(ROW * 2 * rows * 4);
    blades.forEach((b, i) => {
      const o = (Math.floor(i / ROW) * ROW * 2 + (i % ROW) * 2) * 4;
      this.data.set([b.y, b.amplitude, b.speed, b.waveAt], o);
    });
    this.source = new BufferImageSource({
      resource: this.data, width: ROW * 2, height: rows, format: 'rgba32float', alphaMode: 'no-premultiply-alpha',
      scaleMode: 'nearest', autoGenerateMipmaps: false,
    });
    this.texture = new Texture({ source: this.source });
    this.unit = uniforms.uniforms.uBlades = unitOf(renderer);
    enabled = true;
    renderer.runners.contextChange.add(this);
    uniforms.uniforms.uSway[2] = 1 / (ROW * 2);
    uniforms.uniforms.uSway[3] = 1 / rows;
  }

  /**
   * A context back from being lost, perhaps on another GPU: the unit past the batch's, found again. Pixi's limits are
   * read again before this (its systems' runners first), and its record of what each unit holds is cleared whole
   * (`attachRenderer`, in `pixi-internals.ts`), so `update` binds the texture again.
   */
  contextChange() {
    this.unit = uniforms.uniforms.uBlades = unitOf(this.renderer);
  }

  /** With the game: Pixi's own shader draws every batch again. */
  destroy() {
    enabled = false;
    this.renderer.runners.contextChange.remove(this);
    this.texture.destroy(true);
  }

  /** Whether this renderer can: WebGL2, with a vertex texture unit and a unit past the batch's to spare, not rounding to pixels. */
  static supported(renderer: Renderer) {
    const gl = (renderer as { gl?: WebGL2RenderingContext }).gl;
    // Rounding every sprite to pixels would set the field's low bit on every id.
    return !renderer.roundPixels && typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext
      && gl.getParameter(gl.MAX_VERTEX_TEXTURE_IMAGE_UNITS) > 0 && gl.getParameter(gl.MAX_COMBINED_TEXTURE_IMAGE_UNITS) > unitOf(renderer);
  }

  /** Each frame before drawing: the time, and the texture on its unit. */
  update(time: number) {
    // A new epoch every ten minutes, so the seconds since it stay few enough for 32-bit floats.
    if (time < this.epoch || time - this.epoch >= 600) {
      this.epoch = Math.floor(time / 600) * 600;
      this.blades.forEach((b, i) => {
        const c = (this.epoch + b.timeOffset) * b.speed;
        this.data[(Math.floor(i / ROW) * ROW * 2 + (i % ROW) * 2 + 1) * 4] = c - Math.floor(c);
      });
      this.source.update();
    }
    const u = uniforms.uniforms.uSway as Float32Array;
    u[0] = (time * 0.55) % (Math.PI * 2);
    u[1] = time - this.epoch;
    uniforms.update();
    const r = this.renderer as WebGLRenderer;
    r.texture.bind(this.texture, this.unit);
    // Left active, the unit would take whatever Pixi uploads next (it uploads on the active unit), in our texture's place.
    activateTextureUnit(r, 0);
    // A batch syncs its shader's uniforms only the first time it binds it: the time goes in here.
    for (const shader of shaders.values()) { r.shader.bind(shader, true); r.shader.updateUniformGroup(uniforms); }
  }
}
