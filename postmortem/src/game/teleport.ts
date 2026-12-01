import { Container, Graphics } from 'pixi.js';
import type { Atlases } from './atlas';
import { Fx } from './effects';
import { B } from './foliage';
import { HEALTH_BAR } from './health';

/** The teleport menu's places, by section: each lands outdoors (Game.destination). */
export const TELEPORTS: { section: string; places: { id: string; name: string }[] }[] = [
  { section: 'Explore', places: [{ id: 'spawn', name: 'Spawn' }, { id: 'museum', name: 'Museum' }, { id: 'warroom', name: 'War Room' }, { id: 'lab', name: 'Laboratory' }, { id: 'arena', name: 'Combat Arena' }, { id: 'workshop', name: 'Workshop' }, { id: 'mechanic', name: 'Garage' }, { id: 'hedge', name: 'Hedge Garden' }] },
  { section: 'Boss Fights', places: [{ id: 'coliseum', name: 'Mite' }, { id: 'fish', name: 'Intercontinental Fish' }, { id: 'cave', name: 'BattleCats' }] },
];

/**
 * Seconds to beam out and to beam in. The visualiser's recall takes 0.7 s, half fading out where the champion stood
 * and half fading in where it lands; the beam takes a little longer for its column of light.
 */
export const BEAM_OUT = 0.36, BEAM_IN = 0.42;

const PX = B / 40;
/** The column in the player's team blue round a pale core: half-widths in art pixels at full, and alphas, outside in. */
const LAYERS = [
  { half: 11, alpha: 0.16, color: HEALTH_BAR.teamColor },
  { half: 7, alpha: 0.26, color: 0x7fc4ff },
  { half: 3, alpha: 0.6, color: 0xeaf6ff },
];
/** Its height over the feet in art pixels, fading in bands toward the top: each band's start (a fraction up) and alpha. */
const HEIGHT = 132;
const BANDS = [[0, 1], [0.46, 0.72], [0.64, 0.46], [0.8, 0.24], [0.92, 0.1]];
/** The visualiser's channel rings (its `readiness` sprite), squashed onto the ground plane as it draws them. */
const RING_TILT = Math.cos((26 * Math.PI) / 180);
/** Specks of light riding the column. */
const SPECKS = 7;

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const smooth = (t: number) => { t = clamp01(t); return t * t * (3 - 2 * t); };
const outCubic = (t: number) => 1 - (1 - clamp01(t)) ** 3;
const inQuad = (t: number) => clamp01(t) ** 2;

/** How a body beaming is drawn: raised, thinned and stretched upward, and faded. */
export interface BeamPose { lift: number; alpha: number; sx: number; sy: number }

/**
 * A champion beamed out or in: a column of light on its feet, a pool where it meets the ground, the visualiser's
 * channel rings and specks running up (out) or down (in) it. Shapes on the art grid, its timing eased.
 */
export class Beam {
  private column = new Graphics();
  private pool = new Graphics();
  private rings: Fx[];
  /** Seconds the beam has run, which drives its specks. */
  clock = 0;
  private specks = Array.from({ length: SPECKS }, (_, i) => ({ x: ((i * 5) % 7) - 3, phase: (i * 0.37) % 1, speed: 0.9 + ((i * 3) % 5) * 0.12 }));

  /** `feet`: where the body stands, in tiles with tile centres on whole numbers (the effects' points). */
  constructor(atlases: Atlases, layer: Container, under: Container, private feet: { x: number; y: number }, private dir: 'out' | 'in') {
    this.column.blendMode = this.pool.blendMode = 'add';
    layer.addChild(this.column);
    under.addChild(this.pool);
    const ring = atlases.sprite('effects', 'readiness', 0);
    this.rings = [0, 1].map(() => {
      const fx = new Fx(layer, ring, 1);
      fx.sprite.blendMode = 'add';
      fx.sprite.scale.y *= RING_TILT;
      fx.x = feet.x;
      fx.y = feet.y;
      return fx;
    });
  }

  /** Draws the beam `t` (0 to 1) of the way through, and returns the body's pose then. */
  update(t: number): BeamPose {
    const out = this.dir === 'out';
    // How wide the column is, and how far its foot is off the ground: lifting away going, coming down arriving.
    let open: number, lo: number, fade: number;
    if (out) {
      const up = inQuad((t - 0.72) / 0.28);
      open = outCubic(t / 0.35);
      lo = HEIGHT * up;
      fade = 1 - 0.35 * up;
    } else {
      fade = 1 - smooth((t - 0.55) / 0.45);
      open = (0.6 + 0.4 * outCubic(t / 0.2)) * fade;
      lo = HEIGHT * (1 - outCubic(t / 0.28));
    }
    this.drawColumn(open, lo, fade);
    this.drawPool(out ? open * (1 - clamp01((t - 0.6) / 0.3)) : open * clamp01((t - 0.15) / 0.15), fade);
    // The visualiser's channel ring curve, sped up: up off the feet going, down onto them arriving.
    this.rings.forEach((fx, k) => {
      const p = clamp01(t * 1.6 - k * 0.5), r = out ? p : 1 - p, n = r * 1.25;
      fx.yOffset = (45 * n - 15 * n * n) / 40;
      fx.opacity = p <= 0 || p >= 1 ? 0 : Math.min(1, r / 0.25, (1 - r) / 0.25) * 0.85;
      fx.draw();
    });
    // The body, after the visualiser's recall: rising as it fades out, dropping in as it fades in.
    if (out) {
      const k = smooth((t - 0.12) / 0.8);
      return { lift: 0.45 * B * k * k, alpha: 1 - k, sx: 1 - 0.65 * k, sy: 1 + 0.35 * k };
    }
    const k = smooth((t - 0.16) / 0.62);
    return { lift: 0.35 * B * (1 - k) ** 2, alpha: k, sx: 0.35 + 0.65 * k, sy: 1.35 - 0.35 * k };
  }

  /** The column, from `lo` art pixels over the feet up to its top. */
  private drawColumn(open: number, lo: number, fade: number) {
    const g = this.column;
    g.clear();
    // In front of the body standing on these feet, so the light washes over it.
    g.zIndex = (this.feet.y + 0.75) * B;
    if (open <= 0 || fade <= 0 || lo >= HEIGHT) return;
    const cx = Math.round(((this.feet.x + 0.5) * B) / PX), base = Math.round(((this.feet.y + 0.5) * B) / PX);
    lo = Math.round(lo);
    for (const layer of LAYERS) {
      const half = Math.round(layer.half * open);
      if (half <= 0) continue;
      for (let b = 0; b < BANDS.length; b++) {
        const from = Math.max(lo, Math.round(BANDS[b][0] * HEIGHT)), to = b + 1 < BANDS.length ? Math.round(BANDS[b + 1][0] * HEIGHT) : HEIGHT;
        if (to <= from) continue;
        g.rect((cx - half) * PX, (base - to) * PX, half * 2 * PX, (to - from) * PX).fill({ color: layer.color, alpha: layer.alpha * BANDS[b][1] * fade });
      }
    }
    // Specks of light running up the column going, down it arriving, inside its core.
    const core = Math.round(LAYERS[1].half * open), dir = this.dir === 'out' ? 1 : -1;
    for (const s of this.specks) {
      if (Math.abs(s.x) >= core) continue;
      const v = (((s.phase + dir * this.clock * s.speed) % 1) + 1) % 1, y = Math.round(lo + v * (HEIGHT - lo));
      g.rect((cx + s.x) * PX, (base - y - 2) * PX, PX, 2 * PX).fill({ color: 0xffffff, alpha: 0.7 * fade * Math.sin(Math.PI * v) });
    }
  }

  /** A pool of light round the feet: an ellipse on the ground plane, drawn row by row on the art grid. */
  private drawPool(open: number, fade: number) {
    const g = this.pool;
    g.clear();
    if (open <= 0 || fade <= 0) return;
    const cx = Math.round(((this.feet.x + 0.5) * B) / PX), cy = Math.round(((this.feet.y + 0.5) * B) / PX);
    for (const [r, alpha, color] of [[15, 0.2, HEALTH_BAR.teamColor], [8, 0.3, 0xbfe2ff]] as const) {
      const rx = Math.round(r * open), ry = Math.max(1, Math.round(rx * 0.42));
      if (rx <= 0) continue;
      for (let j = -ry; j < ry; j++) {
        const v = (j + 0.5) / ry, half = Math.round(rx * Math.sqrt(Math.max(0, 1 - v * v)));
        if (half > 0) g.rect((cx - half) * PX, (cy + j) * PX, half * 2 * PX, PX);
      }
      g.fill({ color, alpha: alpha * fade });
    }
  }

  destroy() {
    this.column.destroy();
    this.pool.destroy();
    for (const r of this.rings) r.sprite.destroy();
  }
}
