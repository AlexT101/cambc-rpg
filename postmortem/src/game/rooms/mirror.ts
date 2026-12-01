import { Container, Graphics } from 'pixi.js';
import { B } from '../foliage';
import { Banner, INK, ink, Strip } from '../minigame/hud';
import type { MinigameInfo } from '../minigame/types';
import { Tile, World } from '../world';
import type { RoomContext, RoomScene } from './index';
import { MIRROR_LEVEL } from './mirror-level';
import { isHole, mirrorStep, parseLevel, solve, won, type Pt } from './mirror-rules';

/**
 * The Mirror Hall (an MVP, placeholder art): Cassi walks, Issac takes the mirrored step across the seam, and each
 * wall stops only the body it is in front of. Both on their own pads at once wins; either in a hole and both fall,
 * and the arcade's game-over overlay follows. R starts again, Z takes a step back.
 */

/** The cabinet's card. */
export const info: MinigameInfo = {
  id: 'mirror',
  title: 'Mirror Hall',
  intro: [
    'You walk Cassi. Issac takes the mirrored step.',
    'A wall stops only the one in front of it. A hole drops both.',
    'Get both onto their own pads at once. Z undoes a step, R restarts.',
  ],
};

const L = parseLevel(MIRROR_LEVEL);
const PAR = solve(L)?.length ?? 0;
const CASSI = 0xc57cff, ISSAC = 0xffa64a;
/** Seconds the fall shows before the level starts again. */
const FALL_BEAT = 1.1;

export function mirrorWorld(): World {
  const w = new World(L.w, L.h);
  for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) {
    const c = L.rows[y][x];
    w.set(x, y, c === '#' ? Tile.Wall : c === 'O' ? Tile.Void : Tile.Ground);
  }
  w.start = { ...L.a };
  return w;
}

function paint(ground: Container) {
  const g = new Graphics();
  for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) {
    const c = L.rows[y][x], px = x * B, py = y * B;
    if (c === '#') {
      g.rect(px, py, B, B).fill(0x3a3448);
      g.rect(px, py, B, B * 0.3).fill(0x5a5270);
    } else if (c === 'O') {
      g.rect(px, py, B, B).fill(0x9a95a8);
      g.rect(px + 3, py + 3, B - 6, B - 6).fill(0x050308);
      g.rect(px + 3, py + 3, B - 6, 6).fill(0x1c1826);
    } else {
      g.rect(px, py, B, B).fill((x + y) % 2 ? 0xb9b4c6 : 0xaea9bc);
    }
  }
  const pad = (p: Pt, color: number) => {
    g.rect(p.x * B + 4, p.y * B + 4, B - 8, B - 8).fill({ color, alpha: 0.55 });
    g.rect(p.x * B + 4, p.y * B + 4, B - 8, B - 8).stroke({ color, width: 4 });
    g.rect(p.x * B + 16, p.y * B + 16, B - 32, B - 32).fill(color);
  };
  pad(L.padA, CASSI);
  pad(L.padB, ISSAC);
  // The mirror's seam, down the middle of the floor.
  const sx = (L.w / 2) * B;
  g.rect(sx - 3, B, 6, (L.h - 2) * B).fill({ color: 0x8ff0ff, alpha: 0.35 });
  g.rect(sx - 1, B, 2, (L.h - 2) * B).fill(0xe8ffff);
  ground.addChild(g);
}

export function buildMirror(ctx: RoomContext): RoomScene {
  paint(ctx.ground);
  const hud = new Strip(), banner = new Banner(), flash = new Graphics().rect(0, 0, L.w * B, L.h * B).fill(0xff2030);
  flash.alpha = 0;
  ctx.over.addChild(flash);

  let a = L.a, b = L.b, steps = 0, phase: 'play' | 'fell' | 'won' = 'play', at = 0, moving = false;
  const history: { a: Pt; b: Pt; steps: number }[] = [];

  const show = () => {
    hud.set([`STEPS ${steps}`]);
    if (phase === 'won') banner.set(`BOTH HOME IN ${steps} STEPS`, [`PAR ${PAR}`, ink('R TO PLAY AGAIN', INK.dim)]);
    else if (phase === 'fell') banner.set('FELL!', [], INK.red);
    else banner.set(null);
  };
  const bodies = (alphaA: number, alphaB: number) => {
    const t = ctx.twins();
    if (t) { t.a.alpha = alphaA; t.b.alpha = alphaB; }
  };
  /** The level from the start; Game stands the two on their tiles. */
  const restart = () => {
    a = L.a; b = L.b; steps = 0; phase = 'play'; moving = false;
    history.length = 0;
    flash.alpha = 0;
    bodies(1, 1);
    show();
  };
  const undo = () => {
    const h = history.pop();
    if (!h) return;
    ({ a, b, steps } = h);
    phase = 'play'; moving = false;
    flash.alpha = 0;
    bodies(1, 1);
    ctx.place(a, b);
    show();
  };

  return {
    entry: { x: L.a.x, y: L.a.y, facing: 1 },
    camera: {
      hold: { x0: (L.w / 2) * B, y0: (L.h / 2) * B, x1: (L.w / 2) * B, y1: (L.h / 2) * B },
      margin: B,
      bounds: { x0: -2 * B, y0: -2 * B, x1: (L.w + 2) * B, y1: (L.h + 2) * B },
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
          phase = 'fell'; at = ctx.time();
          ctx.shake(0.15);
        } else if (won(L, a, b)) { phase = 'won'; at = ctx.time(); ctx.arcade.win(1); }
        show();
      },
      key(k, repeat) {
        if (k === 'r') { if (!repeat) ctx.arcade.restart(); return true; }
        if (k === 'z') { undo(); return true; }
        return false;
      },
    },
    update() {
      const t = ctx.time() - at;
      if (phase === 'fell') {
        const k = Math.min(1, t / 0.5);
        flash.alpha = 0.35 * (1 - k);
        bodies(isHole(L, a) ? 1 - k : 1, isHole(L, b) ? 1 - k : 1);
        if (t > FALL_BEAT) { banner.set(null); ctx.arcade.fail('Fell!', `A hole after ${steps} ${steps === 1 ? 'step' : 'steps'}.`); }
      } else if (phase === 'won') {
        const t2 = ctx.twins();
        if (t2) { t2.a.tint = t2.b.tint = Math.sin(t * 8) > 0 ? 0xffffff : 0xfff2a0; }
      } else {
        const t2 = ctx.twins();
        if (t2) t2.a.tint = t2.b.tint = 0xffffff;
      }
    },
  };
}
