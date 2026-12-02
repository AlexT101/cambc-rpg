import { Container, Mesh, MeshGeometry, RenderTexture, UniformGroup, type WebGLRenderer } from 'pixi.js';
import { FOG_COMMON } from '../fog';
import type { FxFrame, FxHost, FxModule } from './index';
import { PX } from './pixel';

/** The edge's shading of one art cell (`shade`), and `cellAt`, the cell a fog fragment falls in. */
const SHADE = `${FOG_COMMON}
uniform vec4 uCam;
uniform vec4 uFrame;
uniform vec4 uTexEnd;
uniform float uRes;
uniform float uLevels;
uniform vec2 uEdge;

// The 4x4 ordered-dither matrix built from two 2x2 levels, b2 = 2 (x xor y) + y, without arrays (GLSL ES 1).
float bayer(vec2 p) {
  vec2 a = mod(p, 2.0), b = mod(floor(p / 2.0), 2.0);
  float hi = 2.0 * abs(a.x - a.y) + a.y, lo = 2.0 * abs(b.x - b.y) + b.y;
  return (4.0 * hi + lo + 0.5) / 16.0;
}

// A device pixel of the fog as a texture of it the size of its frame on screen would hold it: clamped at the
// frame's near edges; past its far ones, the cleared rest of a pooled texture, or clamped where that ends.
vec4 texel(vec2 i) {
  i = min(max(i, uFrame.xy), uTexEnd.xy);
  if (i.x >= uFrame.z || i.y >= uFrame.w) return vec4(0.0);
  vec2 p = ((i + 0.5) / uRes - uCam.xy) / uCam.z;
  if (p.x < uRect.x || p.y < uRect.y || p.x >= uRect.z || p.y >= uRect.w) return vec4(0.0);
  return vec4(fogAt(p), 1.0);
}

vec2 cellAt(vec2 screen) { return floor(((screen - uCam.xy) / uCam.z) / uCam.w); }

vec4 shade(vec2 cell) {
  vec2 centre = (cell + 0.5) * uCam.w;
  // Narrow the mask's soft edge toward the fog, so its faintest steps don't spread far over explored ground.
  float a = clamp((maskAt(centre) - uEdge.x) / (uEdge.y - uEdge.x), 0.0, 1.0);
  float d = bayer(cell) - 0.5;
  // Flat levels, dithered only in a narrow seam where one meets the next.
  float level = clamp(floor(a * uLevels + d * 0.6 + 0.5) / uLevels, 0.0, 1.0);
  if (level <= 0.0) return vec4(0.0);
  // The mist at the cell's centre, filtered from the device pixels round it as a texture of the fog would be.
  vec2 t = (centre * uCam.z + uCam.xy) * uRes - 0.5, i = floor(t), f = t - i;
  vec4 c = mix(mix(texel(i), texel(i + vec2(1.0, 0.0)), f.x), mix(texel(i + vec2(0.0, 1.0)), texel(i + 1.0), f.x), f.y);
  // The mist's light over the fog's base, posterised into flat steps.
  vec3 base = vec3(23.0, 27.0, 34.0) / 255.0 * c.a;
  vec3 lift = max(c.rgb - base, 0.0) * 255.0 / 7.0;
  c.rgb = base + floor(lift + d * 0.6 + 0.5) * 7.0 / 255.0;
  return c * level;
}
`;

/** Each device pixel shaded for its cell, where float render targets are missing. */
const fragment = `${SHADE}
void main(void) { finalColor = shade(cellAt(vScreen)); }`;

/** The cells' pass: one texel a cell, `uCells.xy` the first's, each texel's cell its own floor in `vCell`. */
const cellVertex = `#version 300 es
in vec2 aPosition;
out vec2 vWorld;
out vec2 vScreen;
out vec2 vCell;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
uniform vec4 uCells;
void main(void) {
  vCell = aPosition + uCells.xy;
  vWorld = vScreen = vec2(0.0);
  gl_Position = vec4((uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
}`;
const cellFragment = `#version 300 es
${SHADE}
in vec2 vCell;
uniform vec4 uCells;
void main(void) { finalColor = shade(floor(vCell)); }`;

/** On screen, each device pixel takes its cell's texel, found as the per-pixel shader finds its cell. */
const blitFragment = `#version 300 es
${SHADE}
uniform vec4 uCells;
uniform highp sampler2D uCellTex;
void main(void) {
  ivec2 t = clamp(ivec2(cellAt(vScreen) - uCells.xy), ivec2(0), ivec2(uCells.zw) - 1);
  finalColor = texelFetch(uCellTex, t, 0);
}`;

/** The least size of a cell on screen, in device pixels a side, at which the cells' pass is used. */
const CELL_MIN = 2.5;

const nextPow2 = (v: number) => 2 ** Math.ceil(Math.log2(Math.max(1, v)));

/**
 * The fog of war cut on the art's pixel grid: its soft edge becomes a few flat steps of cover with a dithered seam
 * between them, and the mist inside it is sampled once per art pixel, so the whole fog reads as pixel art. It draws
 * in the fog's own pass, sampling the mist as a filter would from the fog drawn into a texture the size of the view.
 *
 * Its colour is a function of the art cell alone, so where float render targets allow (WebGL2), each cell in view is
 * shaded once into a float texture, a texel a cell, and the fog's pass gives each device pixel its cell's texel, the
 * cell found as the shader drawing every pixel finds it: the same pixels, without shading each of a cell's 10 to 40
 * (at the default zoom, at 1x to 2x density) apiece.
 */
export function fogEdge(host: FxHost): FxModule {
  const { mesh, uniforms: fogUniforms } = host.fog.parts;
  const uniforms = new UniformGroup({
    uCam: { value: new Float32Array(4), type: 'vec4<f32>' },
    uFrame: { value: new Float32Array(4), type: 'vec4<f32>' },
    uTexEnd: { value: new Float32Array(4), type: 'vec4<f32>' },
    uRes: { value: 1, type: 'f32' },
    uLevels: { value: 4, type: 'f32' },
    uEdge: { value: new Float32Array([0.28, 0.87]), type: 'vec2<f32>' },
  });
  const renderer = host.app.renderer as WebGLRenderer, context = renderer.context;
  const perPixel = host.fog.shader(fragment, 'fog-edge', { edgeUniforms: uniforms });
  const cells = context?.webGLVersion === 2 && !!context.extensions.colorBufferFloat ? cellPass(host, uniforms) : null;
  mesh.shader = perPixel;

  return {
    update(f: FxFrame) {
      const u = uniforms.uniforms, cam = u.uCam as Float32Array, frame = u.uFrame as Float32Array, end = u.uTexEnd as Float32Array;
      const { x, y } = host.camera.position, s = f.scale, res = host.app.renderer.resolution, { width, height } = host.app.screen;
      cam[0] = x;
      cam[1] = y;
      cam[2] = s;
      cam[3] = PX;
      u.uRes = res;
      // The fog's bounds on screen, fitted to it and out to whole device pixels, as a filter's frame is.
      const r = fogUniforms.uniforms.uRect as Float32Array;
      frame[0] = Math.floor(Math.max(x + r[0] * s, 0) * res);
      frame[1] = Math.floor(Math.max(y + r[1] * s, 0) * res);
      frame[2] = Math.ceil(Math.min(x + r[2] * s, width) * res);
      frame[3] = Math.ceil(Math.min(y + r[3] * s, height) * res);
      // The pooled texture the frame would be drawn into: a power of two, or the screen where that is smaller.
      end[0] = frame[0] + Math.min(nextPow2(frame[2] - frame[0]), Math.ceil(width * res)) - 1;
      end[1] = frame[1] + Math.min(nextPow2(frame[3] - frame[1]), Math.ceil(height * res)) - 1;
      uniforms.update();
      // Cells only where a cell covers enough device pixels to pay for its pass (zoomed far out at 1x it doesn't).
      // Asked each frame: a context restored on another adapter may have lost float targets.
      const use = cells && context.extensions.colorBufferFloat && s * PX * res >= CELL_MIN ? cells : null;
      mesh.shader = use ? use.blit : perPixel;
      // The fog's content rect, in cells, a cell wider each way than any fragment of its quad can fall in.
      use?.draw(Math.floor(r[0] / PX) - 1, Math.floor(r[1] / PX) - 1, Math.floor(r[2] / PX) + 1, Math.floor(r[3] / PX) + 1);
    },
  };
}

/** The cells' texture and the pass shading it (the cells x0..x1, y0..y1, inclusive), and the fog's shader drawing it. */
function cellPass(host: FxHost, edgeUniforms: UniformGroup) {
  const cellUniforms = new UniformGroup({ uCells: { value: new Float32Array(4), type: 'vec4<f32>' } });
  // Floats, so each texel holds the very colour the shader would have blended.
  let target = RenderTexture.create({ width: 256, height: 256, format: 'rgba32float', scaleMode: 'nearest' });
  const geometry = new MeshGeometry({ positions: new Float32Array(8), uvs: new Float32Array(8), indices: new Uint32Array([0, 1, 2, 0, 2, 3]) });
  const pass = new Mesh({ geometry, shader: host.fog.shader(cellFragment, 'fog-edge-cells', { edgeUniforms, cellUniforms }, cellVertex) });
  // Written, not blended: what the last frame left there goes.
  pass.state.blendMode = 'none';
  pass.blendMode = 'none';
  const scene = new Container();
  scene.addChild(pass);
  const blit = host.fog.shader(blitFragment, 'fog-edge-blit', { edgeUniforms, cellUniforms, uCellTex: target.source });
  return {
    blit,
    draw(x0: number, y0: number, x1: number, y1: number) {
      const w = x1 - x0 + 1, h = y1 - y0 + 1, c = cellUniforms.uniforms.uCells as Float32Array;
      if (w > target.width || h > target.height) {
        // Grown to fit, never shrunk: the view at its widest zoom out, on the largest screen yet.
        const old = target;
        target = RenderTexture.create({ width: Math.max(old.width, nextPow2(w)), height: Math.max(old.height, nextPow2(h)), format: 'rgba32float', scaleMode: 'nearest' });
        blit.resources.uCellTex = target.source;
        old.destroy(true);
      }
      c[0] = x0; c[1] = y0; c[2] = w; c[3] = h;
      cellUniforms.update();
      const p = geometry.positions;
      if (p[2] !== w || p[5] !== h) {
        p[2] = p[4] = w;
        p[5] = p[7] = h;
        geometry.getBuffer('aPosition').update();
      }
      host.app.renderer.render({ container: scene, target, clear: false });
    },
  };
}
