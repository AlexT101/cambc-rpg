import { Filter, GlProgram } from 'pixi.js';
import type { FxFrame, FxHost, FxModule } from './index';
import { PX } from './pixel';

const vertex = `in vec2 aPosition;
out vec2 vTextureCoord;
out vec2 vScreen;
uniform vec4 uInputSize;
uniform vec4 uOutputFrame;
uniform vec4 uOutputTexture;
void main(void) {
  vec2 position = aPosition * uOutputFrame.zw + uOutputFrame.xy;
  vScreen = position;
  position.x = position.x * (2.0 / uOutputTexture.x) - 1.0;
  position.y = position.y * (2.0 * uOutputTexture.z / uOutputTexture.y) - uOutputTexture.z;
  gl_Position = vec4(position, 0.0, 1.0);
  vTextureCoord = aPosition * (uOutputFrame.zw * uInputSize.zw);
}`;

const fragment = `in vec2 vTextureCoord;
in vec2 vScreen;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform sampler2D uMask;
uniform vec4 uInputSize;
uniform vec4 uOutputFrame;
uniform vec4 uCam;
uniform vec4 uMaskRect;
uniform float uLevels;
uniform vec2 uEdge;

// The 4x4 ordered-dither matrix built from two 2x2 levels, b2 = 2 (x xor y) + y, without arrays (GLSL ES 1).
float bayer(vec2 p) {
  vec2 a = mod(p, 2.0), b = mod(floor(p / 2.0), 2.0);
  float hi = 2.0 * abs(a.x - a.y) + a.y, lo = 2.0 * abs(b.x - b.y) + b.y;
  return (4.0 * hi + lo + 0.5) / 16.0;
}

void main(void) {
  vec2 world = (vScreen - uCam.xy) / uCam.z;
  vec2 cell = floor(world / uCam.w);
  vec2 centre = (cell + 0.5) * uCam.w;
  // Narrow the mask's soft edge toward the fog, so its faintest steps don't spread far over explored ground.
  float a = clamp((texture(uMask, (centre - uMaskRect.xy) / uMaskRect.zw).a - uEdge.x) / (uEdge.y - uEdge.x), 0.0, 1.0);
  float d = bayer(cell) - 0.5;
  // Flat levels, dithered only in a narrow seam where one meets the next.
  float level = clamp(floor(a * uLevels + d * 0.6 + 0.5) / uLevels, 0.0, 1.0);
  vec2 uv = (centre * uCam.z + uCam.xy - uOutputFrame.xy) * uInputSize.zw;
  vec4 c = texture(uTexture, uv);
  // The mist's light over the fog's base, posterised into flat steps.
  vec3 base = vec3(23.0, 27.0, 34.0) / 255.0 * c.a;
  vec3 lift = max(c.rgb - base, 0.0) * 255.0 / 7.0;
  c.rgb = base + floor(lift + d * 0.6 + 0.5) * 7.0 / 255.0;
  finalColor = c * level;
}`;

/**
 * The fog of war cut on the art's pixel grid: its soft edge becomes a few flat steps of cover with a dithered seam
 * between them, and the mist inside it is sampled once per art pixel, so the whole fog reads as pixel art.
 */
export function fogEdge(host: FxHost): FxModule {
  const { content, mask, texture, rect } = host.fog.parts;
  const uniforms = {
    uCam: { value: new Float32Array(4), type: 'vec4<f32>' },
    uMaskRect: { value: new Float32Array([rect.x, rect.y, rect.w, rect.h]), type: 'vec4<f32>' },
    uLevels: { value: 4, type: 'f32' },
    uEdge: { value: new Float32Array([0.28, 0.87]), type: 'vec2<f32>' },
  };
  const filter = new Filter({
    glProgram: GlProgram.from({ vertex, fragment, name: 'fog-edge', preferredFragmentPrecision: 'highp' }),
    resources: { fogUniforms: uniforms, uMask: texture.source },
    resolution: 'inherit',
    antialias: 'off',
  });
  content.mask = null;
  mask.renderable = false;
  content.filters = [filter];

  return {
    update(f: FxFrame) {
      const u = filter.resources.fogUniforms.uniforms.uCam as Float32Array;
      u[0] = host.camera.position.x;
      u[1] = host.camera.position.y;
      u[2] = f.scale;
      u[3] = PX;
    },
  };
}
