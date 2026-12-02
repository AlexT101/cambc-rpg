import {
  BatchableMesh, BatchableSprite, colorBitGl, compileHighShaderGlProgram, type Container, DefaultBatcher, ExtensionType,
  extensions, type Filter, generateTextureBatchBitGl, getBatchSamplersUniformGroup, GlBatchAdaptor, type GlProgram, type Renderer,
  RendererType, roundPixelsBitGl, Shader, type UniformGroup, type WebGLRenderer,
} from 'pixi.js';
import { markStructureChanged, patchPixi } from './pixi-internals';

/**
 * The night's lift on a fighter's body (`Night.lift`), drawn in the body's own batch where that draws the same. As a
 * filter, each body was a pass of its own every frame (its bounds, a texture from the pool, a framebuffer switch and
 * clear, a draw and a composite), breaking the batch round it. Here a lifted body's mesh or sprite goes to a batcher of
 * the lift's own, whose shader is Pixi's batch shader with the filter's arithmetic after it, so bodies next to each
 * other in the draw order share one batch.
 *
 * That is exact only while the body draws at full alpha and untinted. The filter's texture holds the body's colour in
 * 8 bits, premultiplied, so a tint or an alpha below 1 is rounded there before the lift, and how a GPU rounds a colour
 * into 8 bits is its own: under ANGLE on D3D11 (which allows 0.6 of a step) a Radeon rounds 0.5–0.6 of a step down, so
 * no shader can round as the texture did on every GPU. Untinted at full alpha, the colour is the texel's own, already
 * whole steps, so the texture holds it as it is and the lift reads the same values either way. So each frame, before
 * drawing, a body is drawn through the batcher while it and everything over it is untinted at full alpha, and through
 * the filter otherwise: a hit's flash, a fade in or out, a death.
 *
 * The batcher reads the filter's own uniforms, so the night's `fade` lifts both. Without WebGL the filter stays.
 */

const liftBit = {
  name: 'night-lift-bit',
  fragment: {
    header: /* glsl */ `
      uniform float uLift;
    `,
    // The filter's own arithmetic, on what its texture would have held: the colour as drawn, whole 8-bit steps.
    end: /* glsl */ `
      vec4 s = finalColor;
      if (s.a <= 0.0) finalColor = s;
      else {
        vec3 c = s.rgb / s.a;
        // Shadows rise most and highlights hardly at all: brighter, without washing out.
        vec3 lifted = 1.0 - (1.0 - c) * (1.0 - c);
        finalColor = vec4(mix(c, lifted, uLift) * s.a, s.a);
      }
    `,
  },
};

/** A renderable drawn by a lift's batcher: the batcher's name, read by its batchable. */
type Lifted = Container & { _liftBatcher?: string };

// A body's batchable reads its batcher from its mesh or sprite, so marking the body sends it to the lift's batcher at
// the next rebuild of its draw order. Everything else keeps Pixi's default.
patchPixi('BatchableMesh.prototype.batcherName, BatchableSprite.prototype.batcherName (lift.ts)', () => {
  for (const proto of [BatchableMesh.prototype, BatchableSprite.prototype]) {
    Object.defineProperty(proto, 'batcherName', {
      configurable: true,
      get(this: { renderable?: Lifted; _batcherName: string }) { return this.renderable?._liftBatcher ?? this._batcherName; },
      set(this: { _batcherName: string }, v: string) { this._batcherName = v; },
    });
  }
});

/** Each lift's shaders (one a texture count), and their uniforms, synced whenever a batch starts with one. */
const shaderUniforms = new Map<Shader, UniformGroup>();

// A batch syncs its shader's uniforms only the first time it binds the shader: the lift changes as night falls, so its
// uniforms are synced each time a batch of it starts (one float, sent only when it differs from the program's).
patchPixi('GlBatchAdaptor.prototype.start (lift.ts)', () => {
  const start = GlBatchAdaptor.prototype.start;
  GlBatchAdaptor.prototype.start = function (this: GlBatchAdaptor, pipe, geometry, shader) {
    start.call(this, pipe, geometry, shader);
    const u = shaderUniforms.get(shader);
    if (u) (pipe.renderer as WebGLRenderer).shader.updateUniformGroup(u);
  };
});

/**
 * The lift's program by texture count, one for every Night: Pixi names each program it makes apart (`-2`, `-3`), so
 * a program made again would be another to link, each dark room's first frame waiting on it.
 */
const programs = new Map<number, GlProgram>();
function programFor(maxTextures: number) {
  let p = programs.get(maxTextures);
  if (!p) {
    p = compileHighShaderGlProgram({ name: 'batch-night-lift', bits: [colorBitGl, generateTextureBatchBitGl(maxTextures), roundPixelsBitGl, liftBit] });
    programs.set(maxTextures, p);
  }
  return p;
}

/**
 * The program a lift's batches will draw with on this renderer (made now if not yet, the one every Night then takes:
 * Pixi makes its batchers with the renderer's batchable count), for `prewarm.ts` to link its sources ahead of Pixi;
 * null without WebGL, where the filter stays.
 */
export const liftProgram = (renderer: Renderer) =>
  renderer.type === RendererType.WEBGL ? programFor(renderer.limits.maxBatchableTextures) : null;

/** Each lift's batcher, by name. */
const names = new WeakMap<Filter, string>();
let made = 0;

/** The bodies lifted, by the lift each takes. */
const bodies = new Map<Container, Filter>();
const runners = new WeakSet<Renderer>();

/** Gives `filter` (a `Night.lift`, its strength in `liftUniforms.uLift`) a batcher of its own, on WebGL. */
export function batchLift(filter: Filter, renderer: Renderer) {
  if (renderer.type !== RendererType.WEBGL || names.has(filter)) return;
  const id = `night-lift-${made++}`;
  names.set(filter, id);
  const uniforms = filter.resources.liftUniforms as UniformGroup, shaders = new Map<number, Shader>();
  const shaderFor = (maxTextures: number) => {
    let s = shaders.get(maxTextures);
    if (!s) {
      s = new Shader({ glProgram: programFor(maxTextures), resources: { batchSamplers: getBatchSamplersUniformGroup(maxTextures), liftUniforms: uniforms } });
      // As Pixi's DefaultShader has, for the batcher's check of its texture count.
      (s as Shader & { maxTextures: number }).maxTextures = maxTextures;
      shaders.set(maxTextures, s);
      shaderUniforms.set(s, uniforms);
    }
    return s;
  };
  class LiftBatcher extends DefaultBatcher {
    static override extension = { type: [ExtensionType.Batcher], name: id } as typeof DefaultBatcher.extension;
    constructor(options: ConstructorParameters<typeof DefaultBatcher>[0]) {
      super(options);
      (this as { name: string }).name = id;
    }
  }
  // The lift's own shader, by texture count, wherever Pixi's batcher would read or set its own.
  Object.defineProperty(LiftBatcher.prototype, 'shader', {
    configurable: true,
    get(this: LiftBatcher) { return shaderFor(this.maxTextures); },
    set() { /* kept: the lift's */ },
  });
  extensions.add(LiftBatcher);
  if (!runners.has(renderer)) {
    runners.add(renderer);
    renderer.runners.prerender.add({ prerender: settleLifts });
  }
}

/**
 * Lifts a fighter's body by `filter` (a room's `fighterFilter`), or stops lifting it (null). Cheap to call each frame:
 * what draws it is settled before each render (`settleLifts`).
 */
export function liftBody(body: Container, filter: Filter | null) {
  if (filter) { bodies.set(body, filter); if (!names.has(filter)) draw(body, filter, undefined); return; }
  if (bodies.delete(body)) draw(body, null, undefined);
}

/** Draws `body` through `filter` (or no filter), or through the batcher `name`. */
function draw(body: Container, filter: Filter | null, name: string | undefined) {
  if ((body.filters?.[0] ?? null) !== filter) body.filters = filter ? [filter] : null;
  for (const c of body.children as Lifted[]) {
    if (c._liftBatcher === name) continue;
    c._liftBatcher = name;
    // As setting a filter does: the body's render group collects it again, into the other batcher.
    markStructureChanged(c);
  }
}

/** Whether `body` and all over it draw untinted at full alpha, so its colours reach the batch shader as its texels. */
function plain(body: Container) {
  for (const c of body.children) if (c.alpha !== 1 || c.tint !== 0xffffff) return false;
  for (let n: Container | null = body; n; n = n.parent) if (n.alpha !== 1 || n.tint !== 0xffffff) return false;
  return true;
}

/** Before each render: each lifted body through its lift's batcher where that draws as the filter, else the filter. */
function settleLifts() {
  for (const [body, filter] of bodies) {
    if (body.destroyed) { bodies.delete(body); continue; }
    const name = names.get(filter);
    if (name && plain(body)) draw(body, null, name);
    else draw(body, filter, undefined);
  }
}
