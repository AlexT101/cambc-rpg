/**
 * Light per source: its colour, the pool's radii in tiles, its strength and how it pulses. A `lighten` pool adds the
 * ground's own colours rather than one light's, brightening each in its hue, so dirt goes a lighter brown, not grey.
 */
export const SOURCES: Record<string, { color: number; rx: number; ry: number; alpha: number; pulse: number; lighten?: boolean }> = {
  // The altar's crystal is blue-violet, which only tints its light.
  altar: { color: 0xf0ecff, rx: 2.2, ry: 1.3, alpha: 1, pulse: 1.6, lighten: true },
  'gem-cluster': { color: 0xff4fcf, rx: 1.3, ry: 0.8, alpha: 0.44, pulse: 2.3 },
  'gold-cluster': { color: 0xffb830, rx: 1.1, ry: 0.7, alpha: 0.34, pulse: 1.9 },
};
