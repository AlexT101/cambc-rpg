import { ColorMatrixFilter } from 'pixi.js';
import type { FxHost, FxModule } from './index';

/**
 * A late-afternoon grade over the world: a little more contrast and saturation within each palette, lights
 * nudged warm and shadows cool, as hand-painted pixel art tends to sit. Colour only: nothing moves off the grid.
 */
export function grade(host: FxHost): FxModule {
  const f = new ColorMatrixFilter();
  f.contrast(0.14, false);
  f.saturate(0.12, true);
  // Warm the reds a touch, cool the blues' floor: highlights go golden, shadows blue-grey.
  const m = f.matrix;
  const warm = [1.04, 0.02, 0, 0, 0.004, 0, 1.0, 0, 0, 0, 0, 0, 0.94, 0, 0.022, 0, 0, 0, 1, 0];
  const out = new Array(20).fill(0);
  for (let r = 0; r < 4; r++) for (let c = 0; c < 5; c++) {
    let v = c === 4 ? warm[r * 5 + 4] : 0;
    for (let k = 0; k < 4; k++) v += warm[r * 5 + k] * m[k * 5 + c];
    out[r * 5 + c] = v;
  }
  f.matrix = out as typeof f.matrix;
  f.resolution = 'inherit';
  host.camera.filters = [...(host.camera.filters ?? []), f];
  return { update() {} };
}
