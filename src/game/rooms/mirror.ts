import { Graphics, Sprite } from 'pixi.js';
import { B } from '../foliage';
import { Banner, INK, ink, Strip } from '../../ui/minigame-hud';
import type { MinigameInfo } from '../minigame/types';
import { Tile, World } from '../world';
import type { RoomContext, RoomScene } from './index';
import { MIRROR_LEVELS } from './mirror-level';
import { isHole, mirrorStep, parseLevel, solve, won, type MirrorLevel, type Pt } from './mirror-rules';

/**
 * The Mirror Hall (placeholder art): Cassi walks, Issac takes the mirrored step across the seam, and each wall stops
 * only the body it is in front of, which bumps it (Game's `stepTwins`). Both on their own pads at once wins, with the
 * steps against par; either in a hole and both fall, and the arcade's game-over overlay follows. R starts again, Z
 * takes a step back. The levels are `mirror-level.ts`'s, each laid out at its start from `ctx.arcade.level()`.
 */

/** The cabinet's card (`blurb`) and the rules shown on coming in. */
export const info: MinigameInfo = {
  id: 'mirror',
  title: 'Mirror Hall',
  // The fall's rule is the game's own: if either of Cassi & Issac dies, both die (cambc-rules.yaml, cassi_and_issac).
  blurb: 'Walk Cassi and Issac to their pads, Issac copying every step in mirror image.',
  rules: [
    'Get both onto their pads at once.',
    'A wall stops only the one who walks into it, so the two can get out of step.',
    'Z takes back a step.',
  ],
  levels: MIRROR_LEVELS.length,
};

const LEVELS = MIRROR_LEVELS.map(parseLevel);
/** A level's fewest steps, by the solver's own search: found on its first win, not at load (it takes some 10-20 ms). */
const pars: number[] = [];
const parOf = (n: number) => (pars[n] ??= solve(LEVELS[n])?.length ?? 0);
/** The room holds the largest level; every level is laid from its top left. */
const W = Math.max(...LEVELS.map(l => l.w)), H = Math.max(...LEVELS.map(l => l.h));
/** Both pads' colour; the faint figure on each says whose it is. */
const PAD = 0x5ad6ff;
/** The figures' alpha on the pads. */
const GHOST = 0.6;
/** Seconds the fall shows before the game-over overlay. */
const FALL_BEAT = 1.1;
/** The fewest steps each level was won in, kept across visits (`save.ts`), read in as the room is first built. */
const best = new Map<number, number>();

/** A level's tiles into the room's world. */
function lay(w: World, l: MirrorLevel) {
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const c = x < l.w && y < l.h ? l.rows[y][x] : '#';
    w.set(x, y, c === '#' ? Tile.Wall : c === 'O' ? Tile.Void : Tile.Ground);
  }
  w.start = { ...l.a };
}

export function mirrorWorld(): World {
  const w = new World(W, H);
  lay(w, LEVELS[0]);
  return w;
}

/** A hole's tile: a rim round the dark. */
function hole(g: Graphics, x: number, y: number) {
  const px = x * B, py = y * B;
  g.rect(px, py, B, B).fill(0x9a95a8);
  g.rect(px + 3, py + 3, B - 6, B - 6).fill(0x050308);
  g.rect(px + 3, py + 3, B - 6, 6).fill(0x1c1826);
}

function paint(g: Graphics, l: MirrorLevel) {
  g.clear();
  for (let y = 0; y < l.h; y++) for (let x = 0; x < l.w; x++) {
    const c = l.rows[y][x], px = x * B, py = y * B;
    if (c === '#') {
      g.rect(px, py, B, B).fill(0x3a3448);
      g.rect(px, py, B, B * 0.3).fill(0x5a5270);
    } else if (c === 'O') {
      hole(g, x, y);
    } else {
      g.rect(px, py, B, B).fill((x + y) % 2 ? 0xb9b4c6 : 0xaea9bc);
    }
  }
  const pad = (p: Pt, color: number) => {
    g.rect(p.x * B + 4, p.y * B + 4, B - 8, B - 8).fill({ color, alpha: 0.3 });
    g.rect(p.x * B + 4, p.y * B + 4, B - 8, B - 8).stroke({ color, width: 4 });
  };
  pad(l.padA, PAD);
  pad(l.padB, PAD);
  // The mirror's seam, down the middle of the floor.
  const sx = (l.w / 2) * B;
  g.rect(sx - 3, B, 6, (l.h - 2) * B).fill({ color: 0x8ff0ff, alpha: 0.35 });
  g.rect(sx - 1, B, 2, (l.h - 2) * B).fill(0xe8ffff);
}

export function buildMirror(ctx: RoomContext): RoomScene {
  if (!best.size) for (const [k, v] of Object.entries(ctx.saved.get<Record<string, unknown>>('best') ?? {})) if (typeof v === 'number' && v > 0) best.set(Number(k), v);
  const floor = new Graphics();
  // On each pad, a faint figure of the twin it is for, stood as Game stands a body on its tile (feet at 0.72 down).
  const ghost = (name: string) => {
    const f = ctx.atlases.sprite('characters', name, 0), s = new Sprite(f.texture);
    s.anchor.set(f.anchorX / f.width, f.anchorY / f.height);
    s.scale.set(B / 40);
    s.alpha = GHOST;
    return s;
  };
  const ghostA = ghost('cassi'), ghostB = ghost('issac');
  ctx.ground.addChild(floor, ghostA, ghostB);
  const hud = new Strip(), banner = new Banner(), flash = new Graphics().rect(0, 0, W * B, H * B).fill(0xff2030);
  flash.alpha = 0;
  // A body that falls is swallowed: its hole drawn again over it, coming in. Game keeps the bodies' own alpha (it
  // eases them back in while play is held under the game-over overlay), so the room covers them instead.
  const swallow = new Graphics();
  ctx.over.addChild(swallow, flash);

  let n = 0, L = LEVELS[0], a = L.a, b = L.b, steps = 0, phase: 'play' | 'fell' | 'won' = 'play', at = 0, moving = false;
  const history: { a: Pt; b: Pt; steps: number }[] = [];

  const show = () => {
    hud.set([`${ink(`LEVEL ${n + 1}`, INK.dim)}   STEPS ${steps}`]);
    if (phase === 'fell') banner.set('FELL!', [], INK.red);
    else banner.set(null);
  };
  /** The result on the win overlay: the steps against par, and the best when this wasn't it. */
  const result = () => {
    const par = parOf(n), prev = best.get(n);
    best.set(n, Math.min(prev ?? Infinity, steps));
    ctx.saved.set('best', Object.fromEntries(best));
    return [
      `Both on their pads in ${steps} steps`,
      steps <= par ? ink(`On par (${par})`, INK.gold) : ink(`${steps - par} over par (${par})`, INK.dim),
      ...(prev !== undefined && prev < steps ? [ink(`Best ${prev}`, INK.dim)] : []),
    ];
  };
  /** The arcade's level laid out and started; Game stands the two on their tiles. */
  const restart = () => {
    n = Math.min(LEVELS.length - 1, Math.max(0, ctx.arcade.level()));
    L = LEVELS[n];
    lay(ctx.world, L);
    paint(floor, L);
    ghostA.position.set((L.padA.x + 0.5) * B, (L.padA.y + 0.72) * B);
    ghostB.position.set((L.padB.x + 0.5) * B, (L.padB.y + 0.72) * B);
    a = L.a; b = L.b; steps = 0; phase = 'play'; moving = false;
    history.length = 0;
    flash.alpha = 0;
    swallow.clear();
    show();
  };
  const undo = () => {
    const h = history.pop();
    if (!h) return;
    ({ a, b, steps } = h);
    moving = false;
    ctx.place(a, b);
    show();
  };

  return {
    entry: { x: L.a.x, y: L.a.y, facing: 1 },
    camera: {
      hold: { x0: (W / 2) * B, y0: (H / 2) * B, x1: (W / 2) * B, y1: (H / 2) * B },
      margin: B,
      bounds: { x0: -2 * B, y0: -2 * B, x1: (W + 2) * B, y1: (H + 2) * B },
    },
    minigame: {
      champion: 'Cassi & Issac',
      combat: false,
      start() { restart(); hud.show(true); return { ...a, facing: 1, partner: b }; },
      stop() { hud.show(false); banner.set(null); },
      step(dx, dy) {
        if (phase !== 'play' || moving) return null;
        const n = mirrorStep(L, a, b, dx, dy);
        if (!n) return null;
        history.push({ a, b, steps });
        ({ a, b } = n);
        steps++;
        moving = true;
        show();
        return n;
      },
      landed() {
        moving = false;
        if (phase !== 'play') return;
        if (isHole(L, a) || isHole(L, b)) {
          phase = 'fell'; at = ctx.playTime();
          ctx.shake(0.15);
          for (const p of [a, b]) if (isHole(L, p)) hole(swallow, p.x, p.y);
          swallow.alpha = 0;
        } else if (won(L, a, b)) { phase = 'won'; at = ctx.playTime(); ctx.arcade.win(result()); }
        show();
      },
      key(k, repeat) {
        if (k === 'r') { if (!repeat) ctx.arcade.restart(); return true; }
        // A fall or a win stands: Z takes back only steps in play, and not one under way, which may be a fall.
        if (k === 'z') { if (phase === 'play' && !moving) undo(); return true; }
        return false;
      },
    },
    update() {
      // On the play clock, so a fall held under a menu still plays out before its overlay.
      const t = ctx.playTime() - at;
      if (phase === 'fell') {
        const k = Math.min(1, t / 0.5);
        flash.alpha = 0.35 * (1 - k);
        swallow.alpha = k * k * (3 - 2 * k);
        if (t > FALL_BEAT) { banner.set(null); ctx.arcade.fail('Fell!', `A hole after ${steps} ${steps === 1 ? 'step' : 'steps'}.`); }
      } else if (phase === 'won') {
        // Both glow gold, swelling and easing back.
        const t2 = ctx.twins(), k = 0.5 - 0.5 * Math.cos(t * 7);
        if (t2) t2.a.tint = t2.b.tint = 0xff0000 | (Math.round(255 - 13 * k) << 8) | Math.round(255 - 95 * k);
      } else {
        const t2 = ctx.twins();
        if (t2) t2.a.tint = t2.b.tint = 0xffffff;
      }
    },
  };
}
