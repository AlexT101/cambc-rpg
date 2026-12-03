import { despeckle } from '../pixelart';

/**
 * The Cambridge Battlecode lion, a lion passant guardant in black on white: the polygons of the competition's
 * favicon (https://2026a.battlecode.co.uk/public-assets/favicon-DhG320Di.svg, a 640 by 640 viewBox), in its order,
 * its group's translation left out and a sliver a tenth of a unit across dropped. Each is filled in turn; `hole`
 * ones are painted white over what is under them (the face, inside the mane). The organisers allow their assets in
 * postmortems.
 */
export const LION: { hole?: boolean; points: number[] }[] = [
  // The mane.
  { points: [415.54, 186.32, 415.54, 262.15, 398.32, 276.8, 391.87, 282.27, 382.38, 270.15, 382.53, 290.24, 367.87, 302.69, 359.03, 290.3, 359.3, 309.31, 331.96, 330.45, 304.61, 309.31, 304.88, 290.3, 296.02, 302.69, 281.39, 290.24, 281.54, 270.15, 272.02, 282.27, 265.57, 276.8, 248.37, 262.15, 248.37, 186.32, 283.42, 141.64, 316.08, 141.61, 331.96, 154.23, 347.84, 141.61, 380.5, 141.64, 415.54, 186.32] },
  // The face.
  { hole: true, points: [375.51, 229.34, 360.29, 243.34, 345.81, 280.89, 331.96, 288.57, 318.7, 279.79, 303.63, 243.34, 288.4, 229.34, 288.79, 198.09, 304.41, 178.23, 326.26, 178.23, 331.96, 189.4, 337.63, 178.23, 359.51, 178.23, 375.09, 197.19, 375.51, 229.34] },
  // The nose and mouth.
  { points: [331.43, 251.79, 324.73, 244.32, 316.52, 244.32, 316.52, 231.79, 322.49, 231.79, 322.49, 238.35, 327.39, 238.35, 331.43, 242.85, 335.43, 238.39, 341.42, 238.39, 341.42, 231.14, 347.39, 231.14, 347.39, 244.36, 338.1, 244.36, 331.43, 251.79] },
  // The body and near hind leg.
  { points: [197.34, 451.65, 296.06, 451.65, 396.13, 371.99, 435.96, 371.99, 496.02, 323.99, 603.61, 406.24, 563.61, 451.65, 650.81, 451.65, 694.85, 401.84, 520.9, 259.11, 440.7, 259.11, 425.13, 259.11, 425.03, 267.75, 197.34, 451.65] },
  // The far hind leg.
  { points: [454.08, 451.65, 513.87, 403.9, 505.7, 343.56, 589.08, 407.47, 550.18, 451.65, 454.08, 451.65] },
  // The raised forepaw.
  { points: [223.88, 219.57, 164.81, 219.57, 191.31, 287.49, 287.9, 365.96, 324.27, 336.51, 238.11, 266.32, 238.11, 256.15, 223.88, 219.57] },
  // The tail.
  { points: [687.57, 251.45, 654.04, 285.15, 567.87, 285.27, 535.65, 259.09, 645.3, 259.09, 653.27, 251.39, 645.3, 243.48, 489.47, 243.39, 455.95, 209.66, 489.47, 175.87, 579.29, 175.84, 586.67, 168.52, 680.67, 168.52, 647.89, 201.57, 647.77, 201.69, 498.19, 201.69, 490.25, 209.63, 498.19, 217.3, 654.04, 217.66, 687.57, 251.45] },
];

/**
 * The lion on the art grid, `w` pixels across, as tall as its proportions make it: 1 where at least half of a pixel
 * is lion (sampled on a 4 by 4 grid inside it), 0 where it is field; specks of either merged into what surrounds
 * them, as the features too small to draw (the nose, at a banner's size) are.
 */
/** Clusters smaller than this, pixels, are specks. */
const SPECK = 3;

export function lionMask(w: number): { w: number; h: number; m: Uint8Array } {
  const xs = LION.flatMap(p => p.points.filter((_, i) => i % 2 === 0)), ys = LION.flatMap(p => p.points.filter((_, i) => i % 2 === 1));
  const x0 = Math.min(...xs), y0 = Math.min(...ys), k = (Math.max(...xs) - x0) / w, h = Math.round((Math.max(...ys) - y0) / k);
  const inside = (pts: number[], x: number, y: number) => {
    let c = false;
    for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) {
      const xi = pts[i], yi = pts[i + 1], xj = pts[j], yj = pts[j + 1];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
    }
    return c;
  };
  const m = new Uint8Array(w * h);
  for (let py = 0; py < h; py++) for (let px = 0; px < w; px++) {
    let n = 0;
    for (let sy = 0; sy < 4; sy++) for (let sx = 0; sx < 4; sx++) {
      const x = x0 + (px + (sx + 0.5) / 4) * k, y = y0 + (py + (sy + 0.5) / 4) * k;
      let on = false;
      for (const p of LION) if (inside(p.points, x, y)) on = !p.hole;
      if (on) n++;
    }
    m[py * w + px] = n >= 8 ? 1 : 0;
  }
  const labels = Int32Array.from(m);
  despeckle(labels, w, h, SPECK);
  return { w, h, m: Uint8Array.from(labels) };
}
