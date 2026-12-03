import type { Point } from './effects';

/**
 * A closed loop through waypoints (a centripetal Catmull-Rom spline, which doesn't overshoot into cusps), walked at a
 * constant speed: `at(d)` is the point `d` along it, wrapping round.
 */
export class Tour {
  private readonly points: Point[] = [];
  private readonly lengths: number[] = [0];

  constructor(waypoints: Point[], samples = 64) {
    const n = waypoints.length, p = (i: number) => waypoints[((i % n) + n) % n];
    for (let i = 0; i < n; i++) {
      const [p0, p1, p2, p3] = [p(i - 1), p(i), p(i + 1), p(i + 2)];
      const knot = (a: Point, b: Point) => Math.sqrt(Math.max(1e-6, Math.hypot(b.x - a.x, b.y - a.y)));
      const t1 = knot(p0, p1), t2 = t1 + knot(p1, p2), t3 = t2 + knot(p2, p3);
      for (let s = 0; s < samples; s++) this.points.push(catmullRom(p0, p1, p2, p3, t1, t2, t3, t1 + ((t2 - t1) * s) / samples));
    }
    this.points.push(this.points[0]);
    for (let i = 1; i < this.points.length; i++) {
      const a = this.points[i - 1], b = this.points[i];
      this.lengths.push(this.lengths[i - 1] + Math.hypot(b.x - a.x, b.y - a.y));
    }
  }

  get length() { return this.lengths[this.lengths.length - 1]; }

  at(d: number): Point {
    const L = this.length;
    d = ((d % L) + L) % L;
    let lo = 0, hi = this.lengths.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (this.lengths[mid] <= d) lo = mid; else hi = mid;
    }
    const a = this.points[lo], b = this.points[hi], f = (d - this.lengths[lo]) / (this.lengths[hi] - this.lengths[lo] || 1);
    return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
  }
}

/** Barry and Goldman's pyramidal form, with knots 0, t1, t2, t3. */
function catmullRom(p0: Point, p1: Point, p2: Point, p3: Point, t1: number, t2: number, t3: number, t: number): Point {
  const mix = (a: Point, b: Point, ta: number, tb: number) => {
    const f = (t - ta) / (tb - ta);
    return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
  };
  const a1 = mix(p0, p1, 0, t1), a2 = mix(p1, p2, t1, t2), a3 = mix(p2, p3, t2, t3);
  const b1 = mix(a1, a2, 0, t2), b2 = mix(a2, a3, t1, t3);
  return mix(b1, b2, t1, t2);
}
