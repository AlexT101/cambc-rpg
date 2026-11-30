import { ColorMatrixFilter, defaultFilterVert, Filter, GlProgram, Rectangle } from 'pixi.js';
import type { FxHost, FxModule } from './index';

const fragment = `in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform float uFull[20];
uniform float uFlat[20];

vec3 apply(float m[20], vec3 c) {
  return vec3(
    m[0] * c.r + m[1] * c.g + m[2] * c.b + m[4],
    m[5] * c.r + m[6] * c.g + m[7] * c.b + m[9],
    m[10] * c.r + m[11] * c.g + m[12] * c.b + m[14]);
}

void main(void) {
  vec4 s = texture(uTexture, vTextureCoord);
  if (s.a <= 0.0) { finalColor = s; return; }
  vec3 c = s.rgb / s.a;
  float chroma = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
  vec3 rgb = mix(apply(uFlat, c), apply(uFull, c), smoothstep(0.04, 0.16, chroma));
  finalColor = vec4(rgb * s.a, s.a);
}`;

/**
 * A late-afternoon grade over the world: a little more contrast and saturation within each palette, lights
 * nudged warm and shadows cool, as hand-painted pixel art tends to sit. Colour only: nothing moves off the grid.
 * Near-neutral pixels (snow, pale stone, greys) get the contrast alone: warming and saturating them turned snow pink.
 */
export function grade(host: FxHost): FxModule {
  const flat = new ColorMatrixFilter();
  flat.contrast(0.14, false);
  const full = new ColorMatrixFilter();
  full.contrast(0.14, false);
  full.saturate(0.12, true);
  // Warm the reds a touch, cool the blues' floor: highlights go golden, shadows blue-grey.
  const m = full.matrix;
  const warm = [1.04, 0.02, 0, 0, 0.004, 0, 1.0, 0, 0, 0, 0, 0, 0.94, 0, 0.022, 0, 0, 0, 1, 0];
  const out = new Float32Array(20);
  for (let r = 0; r < 4; r++) for (let c = 0; c < 5; c++) {
    let v = c === 4 ? warm[r * 5 + 4] : 0;
    for (let k = 0; k < 4; k++) v += warm[r * 5 + k] * m[k * 5 + c];
    out[r * 5 + c] = v;
  }
  const f = new Filter({
    glProgram: GlProgram.from({ vertex: defaultFilterVert, fragment, name: 'fx-grade' }),
    resources: {
      gradeUniforms: {
        uFull: { value: out, type: 'f32', size: 20 },
        uFlat: { value: new Float32Array(flat.matrix), type: 'f32', size: 20 },
      },
    },
    resolution: 'inherit',
  });
  host.camera.filters = [...(host.camera.filters ?? []), f];
  // The screen, in the camera's own space: without an area Pixi measures the bounds of the whole world under the
  // camera every frame to find what the filter covers.
  const area = new Rectangle();
  host.camera.filterArea = area;
  const fit = () => {
    const { camera, app } = host, s = camera.scale.x;
    area.x = -camera.position.x / s;
    area.y = -camera.position.y / s;
    area.width = app.screen.width / s;
    area.height = app.screen.height / s;
  };
  fit();
  // On resize too: Pixi renders the new size at once, before the next frame's update.
  return { update: fit, resize: fit };
}
