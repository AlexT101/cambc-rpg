import { UniformGroup } from 'pixi.js';
import { FOG_COMMON } from '../fog';
import type { FxFrame, FxHost, FxModule } from './index';
import { PX } from './pixel';

const fragment = `${FOG_COMMON}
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

void main(void) {
  vec2 world = (vScreen - uCam.xy) / uCam.z;
  vec2 cell = floor(world / uCam.w);
  vec2 centre = (cell + 0.5) * uCam.w;
  // Narrow the mask's soft edge toward the fog, so its faintest steps don't spread far over explored ground.
  float a = clamp((maskAt(centre) - uEdge.x) / (uEdge.y - uEdge.x), 0.0, 1.0);
  float d = bayer(cell) - 0.5;
  // Flat levels, dithered only in a narrow seam where one meets the next.
  float level = clamp(floor(a * uLevels + d * 0.6 + 0.5) / uLevels, 0.0, 1.0);
  if (level <= 0.0) { finalColor = vec4(0.0); return; }
  // The mist at the cell's centre, filtered from the device pixels round it as a texture of the fog would be.
  vec2 t = (centre * uCam.z + uCam.xy) * uRes - 0.5, i = floor(t), f = t - i;
  vec4 c = mix(mix(texel(i), texel(i + vec2(1.0, 0.0)), f.x), mix(texel(i + vec2(0.0, 1.0)), texel(i + 1.0), f.x), f.y);
  // The mist's light over the fog's base, posterised into flat steps.
  vec3 base = vec3(23.0, 27.0, 34.0) / 255.0 * c.a;
  vec3 lift = max(c.rgb - base, 0.0) * 255.0 / 7.0;
  c.rgb = base + floor(lift + d * 0.6 + 0.5) * 7.0 / 255.0;
  finalColor = c * level;
}`;

const nextPow2 = (v: number) => 2 ** Math.ceil(Math.log2(Math.max(1, v)));

/**
 * The fog of war cut on the art's pixel grid: its soft edge becomes a few flat steps of cover with a dithered seam
 * between them, and the mist inside it is sampled once per art pixel, so the whole fog reads as pixel art. It draws
 * in the fog's own pass, sampling the mist as a filter would from the fog drawn into a texture the size of the view.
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
  mesh.shader = host.fog.shader(fragment, 'fog-edge', { edgeUniforms: uniforms });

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
    },
  };
}
